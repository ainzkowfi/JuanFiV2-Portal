#!/usr/bin/env node
"use strict";

// End-to-end regression for the flows the recent fixes touched: login, the
// session file, voucher reuse, the coin flow, pause/resume's data contract,
// expiry and the OnLogin/OnLogout rules. It starts mock-router/server.js on a
// throwaway port and state directory, drives it over HTTP, and exits non-zero
// on the first failed check.
//
//   node mock-router/test.js
//
// Nothing here needs a browser, a router or an installed dependency.

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const sim = require("./routeros-sim");

const SERVER = path.join(__dirname, "server.js");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "mock-router-"));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const HOST = "127.0.0.1";

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log("  ok   " + name);
  } else {
    failed++;
    failures.push(name + (detail ? " (" + detail + ")" : ""));
    console.log("  FAIL " + name + (detail ? " -- " + detail : ""));
  }
}

function eq(name, actual, expected) {
  check(name, actual === expected, "expected " + JSON.stringify(expected) +
    ", got " + JSON.stringify(actual));
}

function md5(s) {
  return crypto.createHash("md5").update(s).digest("hex");
}

/* ------------------------------------------------------------- HTTP client */

const jar = {};

function request(method, pathname, opts) {
  opts = opts || {};
  return new Promise(function (resolve, reject) {
    const headers = Object.assign({}, opts.headers || {});
    const cookies = Object.keys(jar).map(function (k) {
      return k + "=" + encodeURIComponent(jar[k]);
    });
    if (cookies.length) { headers.Cookie = cookies.join("; "); }
    let body = "";
    if (opts.form) {
      body = new URLSearchParams(opts.form).toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (opts.json) {
      body = JSON.stringify(opts.json);
      headers["Content-Type"] = "application/json";
    }
    if (body) { headers["Content-Length"] = Buffer.byteLength(body); }
    const req = http.request({
      host: HOST, port: PORT, method: method, path: pathname, headers: headers
    }, function (res) {
      const set = res.headers["set-cookie"] || [];
      set.forEach(function (line) {
        const m = /^([^=]+)=([^;]*)/.exec(line);
        if (m && m[1] === "jf_mac") { jar.jf_mac = decodeURIComponent(m[2]); }
      });
      let buf = "";
      res.on("data", function (c) { buf += c; });
      res.on("end", function () {
        resolve({ status: res.statusCode, headers: res.headers, body: buf });
      });
    });
    req.on("error", reject);
    if (body) { req.write(body); }
    req.end();
  });
}

function state() {
  return request("GET", "/mock/state").then(function (r) {
    return JSON.parse(r.body);
  });
}

function dataFile(mac) {
  const name = String(mac).split(":").join("") + ".txt";
  try {
    return fs.readFileSync(path.join(TMP, "data", name), "utf8");
  } catch (e) {
    return null;
  }
}

function waitForServer(child) {
  return new Promise(function (resolve, reject) {
    let buf = "";
    const timer = setTimeout(function () {
      reject(new Error("server did not start: " + buf));
    }, 8000);
    child.stdout.on("data", function (c) {
      buf += c;
      if (buf.indexOf("mock hotspot on") >= 0) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on("data", function (c) { buf += c; });
    child.on("exit", function (code) {
      clearTimeout(timer);
      reject(new Error("server exited " + code + ": " + buf));
    });
  });
}

/* ------------------------------------------------------- simulator checks */

function simulatorChecks() {
  console.log("\nRouterOS session rules (OnLogin.txt / OnLogout.txt)");

  const now = Date.UTC(2026, 10, 30, 1, 0, 0);

  const fresh = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 60, nowMs: now
  });
  check("new code gets a scheduler", fresh.scheduler && fresh.scheduler.create,
    fresh.reason);
  check("new session file is user#next-run",
    /^VC111111#[a-z]{3}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(fresh.contents || ""),
    fresh.contents);

  const longer = sim.onLogin({
    user: "VC111111", limitUptimeMin: 1440, usrTimeMin: 60, nowMs: now
  });
  check("limit-uptime larger than the purchase is never added",
    longer.scheduler && longer.scheduler.create &&
    longer.scheduler.intervalMin === 60,
    JSON.stringify(longer.scheduler));
  eq("the expiry is the sale time, not limit-uptime",
    longer.contents, "VC111111#" + sim.formatRosTime(now + 60 * 60000));

  const extend = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 30, extCode: 1,
    hasScheduler: true, schedulerIntervalMin: 40, nowMs: now
  });
  check("extension adds to the remaining interval",
    extend.scheduler && !extend.scheduler.create &&
    extend.scheduler.intervalMin === 70,
    JSON.stringify(extend.scheduler));

  const noFloor = sim.onLogin({
    user: "VC111111", limitUptimeMin: 1440, usrTimeMin: 10, extCode: 1,
    hasScheduler: true, schedulerIntervalMin: 5, nowMs: now
  });
  eq("an extension is not raised to limit-uptime",
    noFloor.scheduler && noFloor.scheduler.intervalMin, 15);

  const noExt = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 30, extCode: 0,
    hasScheduler: true, schedulerIntervalMin: 40, fileExists: true, nowMs: now
  });
  check("non-extension login leaves a live scheduler alone",
    noExt.scheduler === null && noExt.contents === null, noExt.reason);

  const noExpiry = sim.onLogin({
    user: "VC222222", limitUptimeMin: 60, usrTimeMin: 0, nowMs: now
  });
  eq("Winbox code writes user#none", noExpiry.contents, "VC222222#none");
  check("Winbox code creates no scheduler", noExpiry.scheduler === null);

  const existing = sim.onLogin({
    user: "VC222222", limitUptimeMin: 60, usrTimeMin: 0,
    fileExists: true, nowMs: now
  });
  check("an existing session file is not overwritten", existing.contents === null);

  const healed = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 60,
    hasScheduler: true, schedulerIntervalMin: 40,
    schedulerStartedAtMs: now - 10 * 60000, fileExists: false, nowMs: now
  });
  eq("a deleted file is rebuilt from the scheduler next-run",
    healed.contents, "VC111111#" + sim.formatRosTime(now + 30 * 60000));
  check("healing does not create or change a scheduler", healed.scheduler === null,
    healed.reason);

  // The record outlives a manually deleted scheduler: the countdown comes back
  // from the date the record names, and the record itself is left alone.
  const until = now + 30 * 60000;
  const rebuilt = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC111111#" + sim.formatRosTime(until), nowMs: now
  });
  check("a deleted scheduler is rebuilt from the session file",
    rebuilt.scheduler && rebuilt.scheduler.create, rebuilt.reason);
  eq("the rebuild keeps the recorded expiry", rebuilt.scheduler.intervalMin, 30);
  eq("the rebuild does not rewrite the record", rebuilt.contents, null);

  const widow = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC999999#" + sim.formatRosTime(until), nowMs: now
  });
  check("a record for another code rebuilds no scheduler",
    widow.scheduler === null && widow.contents === null, widow.reason);

  const noneRecord = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC111111#none", nowMs: now
  });
  check("a none record rebuilds no scheduler", noneRecord.scheduler === null,
    noneRecord.reason);

  // Both deleted: the sale comment was consumed at the first login, so the login
  // must not start a fresh countdown from limit-uptime.
  const wiped = sim.onLogin({ user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0, nowMs: now });
  eq("a wiped code records an unlimited session", wiped.contents, "VC111111#none");
  check("a wiped code creates no scheduler", wiped.scheduler === null, wiped.reason);

  // Even a long limit-uptime left on the user must not become an expiry.
  const wipedBig = sim.onLogin({
    user: "VC111111", limitUptimeMin: 1440, usrTimeMin: 0, nowMs: now
  });
  eq("a wiped code with a long limit still gets no expiry",
    wipedBig.contents, "VC111111#none");
  check("a wiped code with a long limit creates no scheduler",
    wipedBig.scheduler === null, wipedBig.reason);

  eq("logout by the customer does not touch the scheduler",
    sim.onLogout({ cause: "user logout", hasScheduler: true }).rescheduleSecs, null);
  eq("session timeout nudges the scheduler 5s out",
    sim.onLogout({ cause: "session timeout", hasScheduler: true }).rescheduleSecs, 5);
  eq("session timeout with no scheduler does nothing",
    sim.onLogout({ cause: "session timeout", hasScheduler: false }).rescheduleSecs, null);

  eq("comment uptime 1d", sim.parseUptime("1d"), 1440);
  eq("comment uptime none", sim.parseUptime("none"), 0);
  eq("comment extCode", sim.parseComment("30m#5#1#NETBRO").extCode, 1);
}

/* ------------------------------------------------------- portal core checks */

// core.js is browser code, but its parsing/formatting/storage helpers run
// without a page. Load it in a vm with small DOM stubs and check the helpers a
// silent regression would break: validity parsing (drives resume and the
// expiry line), formatting, escaping, and voucher-history scoping/cleanup.
// The coin and pause flows need a real DOM and are not covered here.
function coreChecks() {
  console.log("\nPortal core helpers (hotspot/assets/js/core.js)");
  const vm = require("vm");
  const store = {};
  const sandbox = {
    window: { addEventListener: function () {} },
    document: {
      cookie: "",
      activeElement: null,
      addEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      createElement: function () {
        return {
          style: {}, setAttribute: function () {}, appendChild: function () {},
          addEventListener: function () {}, select: function () {}
        };
      },
      body: {
        appendChild: function () {},
        classList: { add: function () {}, remove: function () {} }
      }
    },
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; },
      key: function (i) { return Object.keys(store)[i]; },
      get length() { return Object.keys(store).length; }
    },
    navigator: {},
    location: { search: "" },
    setTimeout: setTimeout,
    console: console
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "..", "hotspot", "assets", "js", "core.js"), "utf8"),
    ctx, { filename: "core.js" }
  );
  // The real site id arrives over HTTP at boot; set it here so history is not
  // blocked by the shared "ERROR SITE ID" scope.
  ctx.siteIdSuffix = "TESTSITE";

  const now = Date.now();
  const nextRun = sim.formatRosTime(now + 60 * 60000);
  const parsed = ctx.parseValidity(nextRun);
  check("parseValidity reads a RouterOS next-run",
    parsed != null && isFinite(parsed.getTime()) &&
    Math.abs(parsed.getTime() - (now + 60 * 60000)) < 120000,
    nextRun + " -> " + String(parsed));
  const ros7 = ctx.parseValidity("2026-11-30 01:16:07");
  check("parseValidity reads a full ROS7 date",
    ros7 != null && isFinite(ros7.getTime()) && ros7.getFullYear() === 2026, String(ros7));
  check("parseValidity refuses garbage and none",
    ctx.parseValidity("none") === null && ctx.parseValidity("") === null);

  eq("secondsToDhms keeps the remainder", ctx.secondsToDhms(90), "1 min");
  eq("humanDuration carries the remainder", ctx.humanDuration(90), "1 hour 30 mins");
  check("boxesDhms always renders four boxes",
    (ctx.boxesDhms(3661).match(/class="tbox"/g) || []).length === 4);
  eq("escHtml escapes markup", ctx.escHtml("<img src=x>"), "&lt;img src=x&gt;");
  eq("rateDisplay shows the currency", ctx.rateDisplay("P5", "5"), "\u20b15");

  const facts = ctx.parseStatusFacts('<span id="curV">VC123456</span>');
  eq("parseStatusFacts reads the voucher", facts.voucher, "VC123456");

  ctx.pushVoucherHistory("VC111111");
  ctx.pushVoucherHistory("VC222222");
  ctx.pushVoucherHistory("VC111111");
  const hist = ctx.getVoucherHistory();
  check("history is newest-first and deduplicated",
    hist.length === 2 && hist[0].v === "VC111111", JSON.stringify(hist));
  for (let i = 0; i < 35; i++) { ctx.pushVoucherHistory("VCX" + i); }
  eq("history is capped at 30", ctx.getVoucherHistory().length, 30);

  store.otherApp = "keep";
  ctx.wipePortalStorage();
  check("wipe clears portal keys and keeps foreign ones",
    !Object.keys(store).some(function (k) { return k.indexOf("voucherHistory") === 0; }) &&
    store.otherApp === "keep", JSON.stringify(store));
}

/* --------------------------------------------------------------- scenarios */

async function scenarios() {
  console.log("\nPortal and session flows");

  let r = await request("GET", "/login");
  eq("login page is served", r.status, 200);
  check("login page carries the marker core.js keys on",
    r.body.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0);

  const chapId = (/window\.chapId = "([^"]*)"/.exec(r.body) || [])[1] || "";
  const challenge = (/window\.chapChallenge = "([^"]*)"/.exec(r.body) || [])[1] || "";
  const mac = jar.jf_mac;
  check("the mock minted a 6-octet MAC", /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac || ""), mac);

  const password = md5(chapId + "VC123456" + challenge);
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: password }
  });
  eq("CHAP login redirects to status", r.status, 302);
  eq("login lands on /status", r.headers.location, "/status");
  const firstFile = dataFile(mac);
  check("session file records the code",
    /^VC123456#[a-z]{3}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(firstFile || ""), firstFile);

  r = await request("GET", "/status");
  eq("status page is served", r.status, 200);
  const left = parseInt((/data-session-time="(\d+)"/.exec(r.body) || [])[1], 10);
  check("status shows about 60 minutes left", left >= 3595 && left <= 3600, String(left));
  check("status names the voucher", r.body.indexOf("VC123456") >= 0);

  r = await request("GET", "/mock/session");
  const sess = JSON.parse(r.body);
  eq("mock/session exposes the same file", sess.file, firstFile);
  check("the first session created a scheduler", !!sess.scheduler, r.body);

  // Logout keeps the file: that is what RESUME reads, and the code stays
  // usable because the scheduler removes nothing here.
  r = await request("POST", "/logout");
  eq("logout redirects to login", r.status, 302);
  r = await request("GET", "/status");
  check("logged-out status serves the login page",
    r.body.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0);
  eq("logout keeps the session file", dataFile(mac), firstFile);

  // Accidental deletion: the scheduler is still there and the next login
  // rebuilds the record without adding time or growing the user list.
  await request("POST", "/mock/deletefile");
  eq("delete removes the file", dataFile(mac), null);
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("login after deletion still reaches status", r.headers.location, "/status");
  const healedFile = dataFile(mac);
  check("the deleted file comes back with the code and a date",
    /^VC123456#[a-z]{3}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(healedFile || ""), healedFile);
  const healedState = await state();
  eq("healing leaves the scheduler interval alone",
    healedState.schedulers.VC123456.intervalMin, 60);

  // Reuse: logging in again with the same code must not mint another user.
  const usersBefore = Object.keys((await state()).users).length;
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("PAP login also reaches status", r.headers.location, "/status");
  const usersAfter = Object.keys((await state()).users).length;
  eq("reusing a code does not add a user", usersAfter, usersBefore);

  // New login wins: the same code from a second device takes the voucher over
  // instead of both running. OnLogin.txt drops the older session.
  const firstDevice = jar.jf_mac;
  delete jar.jf_mac;
  await request("GET", "/login");
  const secondDevice = jar.jf_mac;
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("a second device can log in with the same code", r.headers.location, "/status");
  const afterTakeover = await state();
  check("new login wins: only the newest session remains",
    afterTakeover.sessions.length === 1 && afterTakeover.sessions[0].mac === secondDevice,
    JSON.stringify(afterTakeover.sessions));
  jar.jf_mac = firstDevice;
  r = await request("GET", "/status");
  check("the old device is logged out after the take-over",
    r.body.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0);

  // Both records gone at once. The sale comment was consumed at the first
  // login, so the next login must not restart a countdown from limit-uptime:
  // it writes an unlimited record and creates no scheduler.
  await request("POST", "/mock/deletescheduler?user=VC123456");
  await request("POST", "/mock/deletefile");
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("login with both records gone reaches status", r.headers.location, "/status");
  eq("both records gone writes an unlimited record", dataFile(mac), "VC123456#none");
  const wipedState = await state();
  check("both records gone creates no scheduler", !wipedState.schedulers.VC123456,
    JSON.stringify(wipedState.schedulers));
  r = await request("GET", "/mock/session");
  const wipedSess = JSON.parse(r.body);
  eq("both records gone leaves the session unlimited, not limit-uptime",
    wipedSess.leftSecs, null);

  // Coin flow: open the slot, drop a coin, confirm, credit an existing code.
  r = await request("POST", "/topUp", { json: { voucher: "" } });
  const topup = JSON.parse(r.body);
  eq("topUp opens a slot", topup.status, "true");
  const code = topup.voucher;

  await request("POST", "/mock/insertcoin?value=5");
  r = await request("POST", "/checkCoin", { json: {} });
  const coin = JSON.parse(r.body);
  eq("coin registered", coin.status, "true");
  eq("a 5 peso coin adds 25 minutes", coin.validity, "25");
  eq("coin time is reported in seconds", coin.timeAdded, "1500");

  r = await request("POST", "/useVoucher", { json: {} });
  eq("useVoucher succeeds", JSON.parse(r.body).status, "true");
  const afterUse = await state();
  eq("purchase credited the minted code", String(afterUse.users[code].minutes), "25");

  // Reusing a code must extend it, not create a second entry.
  const beforeReuse = Object.keys((await state()).users).length;
  await request("POST", "/topUp", { json: { voucher: code } });
  await request("POST", "/mock/insertcoin?value=5");
  await request("POST", "/useVoucher", { json: {} });
  const reused = await state();
  eq("topping up an existing code does not grow the user list",
    Object.keys(reused.users).length, beforeReuse);
  eq("topping up an existing code adds time",
    String(reused.users[code].minutes), "50");

  // Convert: the source code is folded in and removed.
  r = await request("GET", "/mock/voucher?minutes=10");
  const source = r.body.split(" ")[0];
  r = await request("GET", "/mock/voucher?minutes=10");
  const target = r.body.split(" ")[0];
  r = await request("POST", "/convertVoucher", {
    json: { voucher: target, convertVoucher: source }
  });
  eq("convertVoucher succeeds", JSON.parse(r.body).status, "true");
  const converted = await state();
  eq("converted code carries both balances",
    String(converted.users[target].minutes), "20");
  check("the folded-in code is gone", !converted.users[source]);

  // A Winbox-style code: limit-uptime but no comment, no scheduler yet.
  // A fresh browser is required because OnLogin.txt leaves an existing
  // data/<mac>.txt alone, exactly as the router would for a phone that is
  // still holding a session file from the previous code.
  delete jar.jf_mac;
  await request("GET", "/login");
  const winboxMac = jar.jf_mac;
  r = await request("GET", "/mock/voucher?minutes=60&usrTime=0");
  const winbox = r.body.split(" ")[0];
  await request("POST", "/login", { form: { username: winbox, password: "" } });
  eq("Winbox code writes a none session file", dataFile(winboxMac), winbox + "#none");

  // Expiry: router-side timeout must drop the session and the file.
  await request("POST", "/login", { form: { username: "VC123456", password: "" } });
  check("session file exists before expiry", !!dataFile(winboxMac));
  r = await request("POST", "/mock/expire");
  eq("expire request succeeds", r.status, 200);
  r = await request("GET", "/status");
  check("expired client sees the login page",
    r.body.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0);
  eq("expired session file is removed", dataFile(winboxMac), null);

  // The record survives a manually deleted scheduler: the next login puts the
  // countdown back on the moment the record already named.
  delete jar.jf_mac;
  await request("GET", "/login");
  const rebuildMac = jar.jf_mac;
  r = await request("GET", "/mock/voucher?minutes=60&usrTime=60");
  const rebuildCode = r.body.split(" ")[0];
  r = await request("POST", "/login", {
    form: { username: rebuildCode, password: "" }
  });
  eq("the rebuild code reaches status", r.headers.location, "/status");
  const rebuildFile = dataFile(rebuildMac);
  const beforeRebuild = await state();
  check("the rebuild code has a scheduler to lose",
    !!beforeRebuild.schedulers[rebuildCode], JSON.stringify(beforeRebuild.schedulers));
  await request("POST", "/logout");
  await request("POST", "/mock/deletescheduler?user=" + rebuildCode);
  check("the scheduler is gone", !(await state()).schedulers[rebuildCode]);
  r = await request("POST", "/login", {
    form: { username: rebuildCode, password: "" }
  });
  eq("login after losing the scheduler reaches status", r.headers.location, "/status");
  const rebuiltNow = (await state()).schedulers[rebuildCode];
  check("the scheduler is rebuilt from the record", !!rebuiltNow,
    JSON.stringify((await state()).schedulers));
  const recordedUntil = sim.parseRosTime(String(rebuildFile).split("#").pop());
  const drift = rebuiltNow
    ? Math.abs(rebuiltNow.startedAt + rebuiltNow.intervalMin * 60000 - recordedUntil)
    : -1;
  check("the rebuilt scheduler expires when the record said",
    drift >= 0 && drift < 3000, "drift " + drift + "ms");
  eq("rebuilding does not rewrite the record", dataFile(rebuildMac), rebuildFile);

  // Settings and site id are what the portal reads at boot.
  r = await request("GET", "/settings.json");
  const settings = JSON.parse(r.body);
  check("settings.json exists", !!settings && !!settings.multiVendoAddresses);
  check("vendo IP points at this server",
    settings.multiVendoAddresses[0].vendoIp === HOST + ":" + PORT,
    settings.multiVendoAddresses[0].vendoIp);
  const st = await state();
  r = await request("GET", "/data/site-id.txt");
  eq("site id file is served", r.body, st.siteId);
}

/* -------------------------------------------------------------------- main */

(async function () {
  simulatorChecks();
  coreChecks();

  const child = spawn(process.execPath, [SERVER], {
    cwd: path.dirname(__dirname),
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      HOST: HOST,
      MOCK_DIR: TMP,
      MOCK_AUTO_USER: "1"
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await waitForServer(child);
    await scenarios();
  } catch (e) {
    failed++;
    failures.push(e && e.stack ? e.stack : String(e));
    console.error("\n  ERROR " + (e && e.message ? e.message : e));
  } finally {
    child.kill();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) {
    console.log("\nFailures:");
    failures.forEach(function (f) { console.log("  - " + f); });
    process.exit(1);
  }
})();
