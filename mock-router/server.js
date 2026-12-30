#!/usr/bin/env node
"use strict";

// Local stand-in for a MikroTik hotspot (and the JuanFi vendo that sits next
// to it), so hotspot/ can be exercised in a normal browser: login, logout,
// pause, RESUME, the status countdown, the vendo coin flow and the
// /data/<mac>.txt session files. Nothing here talks to a real router.
//
//   node mock-router/server.js        ->  http://127.0.0.1:8080/
//   node mock-router/server.js        ->  http://127.0.0.1:8080/mock  (controls)
//
// What it fakes:
//   /login, /portal/done   hotspot login (http-chap when the page offered it)
//   /logout, /portal/logout
//   /status                status page when logged in, login page when not
//   /data/<mac>.txt        "$user#$validUntil" on login, "$user#paused#$validUntil"
//                          on pause, removed on expiry
//   /data/site-id.txt      the site id from state.json
//   /settings.json         hotspot/settings.json with the vendo IP pointed here
//   /getRates /topUp /checkCoin /useVoucher /convertVoucher /cancelTopUp
//   /mock                  buttons: insert a coin, mint a code, reset
//
// Nothing is deployed by this file and it must never be uploaded to a router.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const routeros = require("./routeros-sim");

const REPO = path.resolve(__dirname, "..");
const PORTAL = path.join(REPO, "hotspot");
// MOCK_DIR keeps tests off the developer's own state.json and data/ folder.
const MOCK_DIR = process.env.MOCK_DIR ? path.resolve(process.env.MOCK_DIR) : __dirname;
const DATA_DIR = path.join(MOCK_DIR, "data");
const STATE_FILE = path.join(MOCK_DIR, "state.json");
try { fs.mkdirSync(MOCK_DIR, { recursive: true }); } catch (e) {}

const PORT = parseInt(process.env.PORT || "8080", 10);
const HOST = process.env.HOST || "127.0.0.1";
// Any code typed at the login page is created on the spot, so pause/resume can
// be tested without minting vouchers first. Set MOCK_AUTO_USER=0 to make them
// behave like a real hotspot and refuse unknown codes.
const AUTO_USER = process.env.MOCK_AUTO_USER !== "0";
const DEFAULT_MINUTES = parseInt(process.env.MOCK_MINUTES || "60", 10);
// Point the vendo endpoints (and settings.json's vendoIp) at this server.
const VENDO_SELF = process.env.MOCK_VENDO !== "0";

function defaultState() {
  return {
    siteId: "MOCK" + String(Math.floor(Math.random() * 9000) + 1000),
    hotspot: {
      profile: "hsprof1",
      address: "10.0.0.1",
      interface: "bridge-hotspot",
      clientIp: "10.0.0.101"
    },
    refreshTimeoutSecs: 0,
    rates: [
      { name: "P1", price: 1, time: 4, expiry: 1440 },
      { name: "P5", price: 5, time: 25, expiry: 1440 },
      { name: "P10", price: 10, time: 60, expiry: 1440 },
      { name: "P20", price: 20, time: 140, expiry: 2880 }
    ],
    // code -> minutes of validity. AUTO_USER creates these on first login.
    // The comment ("1d#5#0#NETBRO") is what OnLogin.txt reads for the purchased
    // time and the extension flag; only a live comment may start or extend a
    // countdown, and the first login consumes it.
    users: {
      "VC123456": { minutes: 60, comment: "60m#5#0#MOCK" },
      "VC654321": { minutes: 240, comment: "240m#20#0#MOCK" }
    },
    // code -> { intervalMin, startedAt }: the validity scheduler OnLogin.txt
    // creates. Persisted so a mock restart does not forget a live expiry.
    schedulers: {},
    slot: null
  };
}

let state;
try {
  state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
} catch (e) {
  state = defaultState();
}
if (!state.schedulers) { state.schedulers = {}; }
if (!state.users) { state.users = {}; }

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {}
}

// mac -> { user, startedAt, expiresAt }   (in memory: a reboot logs everyone out)
const sessions = new Map();
// mac -> { id, challenge }                (the CHAP pair the page was given)
const chaps = new Map();

/* ---------------------------------------------------------------- helpers */

function md5(s) {
  return crypto.createHash("md5").update(s).digest("hex");
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || "";
  raw.split(";").forEach(function (part) {
    const i = part.indexOf("=");
    if (i < 0) { return; }
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function setCookie(res, value) {
  (res._cookies = res._cookies || []).push(value);
}

function finish(res, status, body, headers) {
  headers = Object.assign({ "Content-Type": "text/html; charset=utf-8" }, headers || {});
  if (res._cookies && res._cookies.length) { headers["Set-Cookie"] = res._cookies; }
  if (Buffer.isBuffer(body)) { headers["Content-Length"] = body.length; }
  res.writeHead(status, headers);
  res.end(body);
}

function json(res, obj) {
  finish(res, 200, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8" });
}

function text(res, body, status) {
  finish(res, status || 200, body, { "Content-Type": "text/plain; charset=utf-8" });
}

function redirect(res, to) {
  finish(res, 302, "", { Location: to });
}

// One stable fake phone per browser profile, the way the router sees one MAC.
function clientMac(req, res) {
  const c = parseCookies(req);
  let mac = c.jf_mac;
  if (!mac || !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) {
    const b = crypto.randomBytes(4).toString("hex").toUpperCase().match(/../g);
    mac = "AA:BB:" + b.join(":");
    setCookie(res, "jf_mac=" + encodeURIComponent(mac) + "; Path=/; Max-Age=86400");
  }
  return mac;
}

// null means an unlimited session: there is no countdown to report.
function leftSecs(expiresAt) {
  return isFinite(expiresAt) ? Math.round((expiresAt - Date.now()) / 1000) : null;
}

function macNoColon(mac) {
  return String(mac).split(":").join("");
}

function readBody(req) {
  return new Promise(function (resolve) {
    let buf = "";
    req.on("data", function (c) { buf += c; if (buf.length > 1e6) { req.destroy(); } });
    req.on("end", function () {
      const out = {};
      try {
        const ct = String(req.headers["content-type"] || "");
        if (ct.indexOf("application/json") >= 0) {
          Object.assign(out, JSON.parse(buf || "{}"));
        } else {
          new URLSearchParams(buf).forEach(function (v, k) { out[k] = v; });
        }
      } catch (e) {}
      resolve(out);
    });
  });
}

/* ------------------------------------------------------- RouterOS templates */

// The shell pages use RouterOS' $(var) / $(if var) template syntax. Only the
// subset these files use is implemented; any placeholder it does not know is
// left alone, which the page's own code treats as "router sent nothing".
function renderTemplate(tpl, vars) {
  const has = function (n) { return Object.prototype.hasOwnProperty.call(vars, n) && vars[n]; };
  tpl = tpl.replace(/\$\(if ([a-z0-9_-]+)(?:\s*==\s*'[^']*')?\)([\s\S]*?)\$\(else\)([\s\S]*?)\$\(endif\)/gi,
    function (m, name, yes, no) { return has(name) ? yes : no; });
  tpl = tpl.replace(/\$\(if ([a-z0-9_-]+)(?:\s*==\s*'[^']*')?\)([\s\S]*?)\$\(endif\)/gi,
    function (m, name, yes) { return has(name) ? yes : ""; });
  tpl = tpl.replace(/\$\(([a-z0-9_-]+)\)/gi, function (m, name) {
    return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m;
  });
  return tpl;
}

function readPortalFile(name) {
  return fs.readFileSync(path.join(PORTAL, name), "utf8");
}

function hostOf(req) {
  return req.headers.host || (HOST + ":" + PORT);
}

function chapFor(mac) {
  let c = chaps.get(mac);
  if (!c) {
    c = {
      id: crypto.randomBytes(8).toString("hex"),
      challenge: crypto.randomBytes(16).toString("hex")
    };
    chaps.set(mac, c);
  }
  return c;
}

function baseVars(req, mac) {
  const host = hostOf(req);
  const c = chapFor(mac);
  return {
    mac: mac,
    "mac-esc": encodeURIComponent(mac),
    ip: state.hotspot.clientIp,
    "server-address": state.hotspot.address,
    "interface-name": state.hotspot.interface,
    "link-login-only": "http://" + host + "/login",
    "link-logout": "http://" + host + "/logout",
    "link-orig": "",
    "link-orig-esc": "",
    "chap-id": c.id,
    "chap-challenge": c.challenge,
    trial: "no"
  };
}

function loginPage(req, mac, error) {
  const vars = baseVars(req, mac);
  if (error) {
    vars.error = error;
    vars["error-esc"] = encodeURIComponent(error);
    vars["error-orig"] = error;
    vars["error-orig-esc"] = encodeURIComponent(error);
  }
  return renderTemplate(readPortalFile("login.html"), vars);
}

function statusPage(req, mac, session) {
  const vars = baseVars(req, mac);
  vars["username-esc"] = encodeURIComponent(session.user);
  // Unlimited sessions send no countdown: leaving the placeholder makes the
  // page treat it as "router sent nothing", as an unlimited hotspot does.
  if (isFinite(session.expiresAt)) {
    vars["session-time-left-secs"] = String(Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000)));
  }
  vars["bytes-in-nice"] = "1.2 MiB";
  vars["bytes-out-nice"] = "8.4 MiB";
  if (state.refreshTimeoutSecs > 0) {
    vars["refresh-timeout"] = "yes";
    vars["refresh-timeout-secs"] = String(state.refreshTimeoutSecs);
  }
  return renderTemplate(readPortalFile("status.html"), vars);
}

/* --------------------------------------------------------------- sessions */

function liveSession(mac) {
  const s = sessions.get(mac);
  if (!s) { return null; }
  if (Date.now() >= s.expiresAt) {
    expireSession(mac, s);
    return null;
  }
  return s;
}

// What the router does when limit-uptime runs out: OnLogout.txt reschedules
// the validity scheduler 5s out and its on-event removes the session file.
// The mock skips the 5s wait and removes the file at once.
function expireSession(mac, s) {
  sessions.delete(mac);
  const sch = s && state.schedulers[s.user];
  if (sch) {
    const r = routeros.onLogout({ cause: "session timeout", hasScheduler: true });
    if (r.rescheduleSecs != null) { sch.intervalMin = r.rescheduleSecs / 60; }
    saveState();
  }
  removeDataFile(mac);
}

function dataFile(mac) {
  return path.join(DATA_DIR, macNoColon(mac) + ".txt");
}

function ensureDataDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

// Write the exact text OnLogin.txt would have written, not a reconstruction.
function writeDataFile(mac, contents) {
  ensureDataDir();
  try { fs.writeFileSync(dataFile(mac), contents); } catch (e) {}
}

function writeDataFileByName(name, contents) {
  ensureDataDir();
  try { fs.writeFileSync(path.join(DATA_DIR, name), contents); } catch (e) {}
}

function readDataFile(mac) {
  try { return fs.readFileSync(dataFile(mac), "utf8"); } catch (e) { return null; }
}

function removeDataFile(mac) {
  try { fs.unlinkSync(dataFile(mac)); } catch (e) {}
}

function listDataFiles() {
  try {
    return fs.readdirSync(DATA_DIR).filter(function (f) { return /\.txt$/.test(f); }).map(function (f) {
      var contents = null;
      try { contents = fs.readFileSync(path.join(DATA_DIR, f), "utf8"); } catch (e) {}
      return { name: f, contents: contents };
    });
  } catch (e) { return []; }
}

function mintCode() {
  for (let i = 0; i < 50; i++) {
    const c = "VC" + String(Math.floor(Math.random() * 900000) + 100000);
    if (!state.users[c]) { return c; }
  }
  return "VC" + Date.now();
}

function ensureUser(code, minutes) {
  if (!state.users[code]) {
    state.users[code] = { minutes: minutes || 0 };
    saveState();
  }
  return state.users[code];
}

/* ---------------------------------------------------------------- routing */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml"
};

function serveStatic(res, rel) {
  const file = path.join(PORTAL, path.normalize(rel).replace(/^([/\\])+/, ""));
  if (file !== PORTAL && !file.startsWith(PORTAL + path.sep)) { return false; }
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    return false;
  }
  finish(res, 200, buf, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
  return true;
}

function settingsJson(req) {
  const raw = readPortalFile("settings.json");
  if (!VENDO_SELF) { return raw; }
  try {
    const j = JSON.parse(raw);
    const vh = hostOf(req);
    (j.multiVendoAddresses || []).forEach(function (v) { v.vendoIp = vh; });
    if (j.vendorIpAddress) { j.vendorIpAddress = vh; }
    return JSON.stringify(j, null, 2);
  } catch (e) {
    return raw;
  }
}

function mockPage() {
  return [
    "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Mock router</title>",
    "<style>body{font:14px system-ui;margin:24px;max-width:640px}button{margin:2px 6px 6px 0;padding:6px 10px}",
    "pre{background:#f3f3f3;padding:10px;overflow:auto;max-height:50vh}</style></head><body>",
    "<h1>Mock hotspot</h1>",
    "<p><a href='/login'>/login</a> (logged out) &middot; <a href='/status'>/status</a> &middot; ",
    "<a href='/portal.html'>portal.html</a> standalone</p>",
    "<h3>Coins into the open slot</h3>",
    "<button onclick=\"go('/mock/insertcoin?value=1')\">insert 1</button>",
    "<button onclick=\"go('/mock/insertcoin?value=5')\">insert 5</button>",
    "<button onclick=\"go('/mock/insertcoin?value=10')\">insert 10</button>",
    "<h3>Codes</h3>",
    "<button onclick=\"go('/mock/voucher?minutes=60')\">new 60 min code</button>",
    "<button onclick=\"go('/mock/voucher?minutes=1440')\">new 1 day code</button>",
    "<h3>Session</h3>",
    "<button onclick=\"go('/mock/logout')\">end my session</button>",
    "<button onclick=\"go('/mock/deletefile')\">delete my session file</button>",
    "<button onclick=\"go('/mock/deletescheduler')\">delete my scheduler</button>",
    "<button onclick=\"go('/mock/reset')\">reset mock state</button>",
    "<button onclick=\"load()\">refresh state</button>",
    "<pre id='out'>loading…</pre>",
    "<script>",
    "function go(u){fetch(u,{method:'POST'}).then(load)}",
    "function load(){fetch('/mock/state').then(function(r){return r.text()}).then(function(t){document.getElementById('out').textContent=t})}",
    "load();",
    "</script></body></html>"
  ].join("");
}

const server = http.createServer(function (req, res) {
  const u = new URL(req.url, "http://" + hostOf(req));
  const p = u.pathname;
  const mac = clientMac(req, res);
  const method = req.method || "GET";

  /* ---- mock controls ---- */
  if (p === "/mock") { return finish(res, 200, mockPage()); }
  if (p === "/mock/state") {
    const s = liveSession(mac);
    return text(res, JSON.stringify({
      mac: mac,
      siteId: state.siteId,
      users: state.users,
      schedulers: state.schedulers,
      sessionFile: readDataFile(mac),
      slot: state.slot,
      session: s ? { user: s.user, leftSecs: leftSecs(s.expiresAt) } : null,
      sessions: Array.from(sessions.entries()).map(function (e) {
        return { mac: e[0], user: e[1].user, leftSecs: leftSecs(e[1].expiresAt) };
      })
    }, null, 2), 200);
  }
  if (p === "/mock/insertcoin") {
    const value = parseInt(u.searchParams.get("value") || "1", 10);
    const rate = state.rates.filter(function (r) { return r.price === value; })[0] || state.rates[0];
    if (!state.slot) { state.slot = { voucher: "", mac: mac, openedAt: Date.now(), total: 0, minutes: 0 }; }
    state.slot.total += rate.price;
    state.slot.minutes += rate.time;
    saveState();
    return text(res, "slot total " + state.slot.total + ", minutes " + state.slot.minutes);
  }
  if (p === "/mock/voucher") {
    const minutes = parseInt(u.searchParams.get("minutes") || "60", 10);
    const code = mintCode();
    const rec = ensureUser(code, minutes);
    // usrTime models the purchased part of the code; ext=1 marks an extension
    // exactly as the vendo's user comment would. Without either, the code
    // behaves like a plain vendo voucher (all of its time is purchased).
    if (u.searchParams.has("usrTime") || u.searchParams.has("ext")) {
      const usr = parseInt(u.searchParams.get("usrTime") || "0", 10) || 0;
      const ext = u.searchParams.get("ext") === "1" ? 1 : 0;
      rec.comment = usr + "m#0#" + ext + "#MOCK";
      saveState();
    }
    return text(res, code + " (" + minutes + " min)");
  }
  if (p === "/mock/comment") {
    // Model the vendo writing a sale comment on an existing code, such as the
    // extension comment it writes before the portal logs out to re-login.
    const who = u.searchParams.get("user") || "";
    const comment = u.searchParams.get("comment") || "";
    if (!who || !state.users[who]) { return text(res, "no user " + who, 404); }
    state.users[who].comment = comment;
    saveState();
    return text(res, "comment set " + who + " = " + comment);
  }
  if (p === "/mock/deletefile") {
    // Simulate deleting data/<mac>.txt by hand. The scheduler stays, which is
    // exactly the state the heal branch in OnLogin.txt is there for.
    removeDataFile(mac);
    return text(res, "deleted " + macNoColon(mac) + ".txt");
  }
  if (p === "/mock/deletescheduler") {
    // Simulate deleting a validity scheduler by hand. The session file stays,
    // which is exactly the state the rebuild branch in OnLogin.txt is for.
    const who = u.searchParams.get("user") ||
      (sessions.get(mac) ? sessions.get(mac).user : "");
    const gone = !!(who && state.schedulers[who]);
    if (gone) { delete state.schedulers[who]; saveState(); }
    return text(res, (gone ? "deleted scheduler " : "no scheduler for ") + (who || mac));
  }
  if (p === "/mock/session") {
    const s = liveSession(mac);
    return text(res, JSON.stringify({
      mac: mac,
      user: s ? s.user : null,
      leftSecs: s ? leftSecs(s.expiresAt) : 0,
      scheduler: s && state.schedulers[s.user] ? state.schedulers[s.user] : null,
      file: readDataFile(mac)
    }, null, 2), 200);
  }
  if (p === "/mock/expire") {
    // Simulate the router's limit-uptime timeout without waiting an hour.
    const s = sessions.get(mac);
    if (s) { s.expiresAt = Date.now() - 1; liveSession(mac); }
    return text(res, s ? "expired" : "no session");
  }
  if (p === "/mock/logout") {
    sessions.delete(mac);
    removeDataFile(mac);
    return text(res, "logged out " + mac);
  }
  if (p === "/mock/reset") {
    sessions.clear();
    chaps.clear();
    state = defaultState();
    saveState();
    try { fs.readdirSync(DATA_DIR).forEach(function (f) { fs.unlinkSync(path.join(DATA_DIR, f)); }); } catch (e) {}
    return text(res, "reset");
  }

  /* ---- vendo (what the ESP normally answers) ---- */
  if (p === "/getRates") {
    return text(res, state.rates.map(function (r) {
      return r.name + "#" + r.price + "#" + r.time + "#" + r.expiry;
    }).join("|"));
  }
  if (p === "/topUp" && method === "POST") {
    return readBody(req).then(function (body) {
      if (state.slot && state.slot.mac !== mac) {
        return json(res, { status: "false", errorCode: "coinslot.busy" });
      }
      const code = String(body.voucher || "").trim() || mintCode();
      ensureUser(code, 0);
      state.slot = { voucher: code, mac: mac, openedAt: Date.now(), total: 0, minutes: 0 };
      saveState();
      return json(res, { status: "true", voucher: code });
    });
  }
  if (p === "/checkCoin" && method === "POST") {
    return readBody(req).then(function () {
      const slot = state.slot;
      if (!slot || slot.mac !== mac) {
        return json(res, { status: "false", errorCode: "coinslot.busy" });
      }
      const validity = String(slot.minutes);
      if (slot.total > 0) {
        return json(res, {
          status: "true",
          newCoin: String(slot.total),
          totalCoin: String(slot.total),
          timeAdded: String(slot.minutes * 60),
          validity: validity
        });
      }
      return json(res, {
        status: "false",
        errorCode: "coin.not.inserted",
        remainTime: String(Math.max(0, 60000 - (Date.now() - slot.openedAt))),
        waitTime: "60000",
        totalCoin: "0",
        timeAdded: "0",
        validity: validity
      });
    });
  }
  if (p === "/useVoucher" && method === "POST") {
    return readBody(req).then(function () {
      const slot = state.slot;
      if (!slot || slot.mac !== mac) {
        return json(res, { status: "false", errorCode: "coinslot.busy" });
      }
      const u2 = ensureUser(slot.voucher, 0);
      u2.minutes = (parseInt(u2.minutes, 10) || 0) + slot.minutes;
      state.slot = null;
      saveState();
      return json(res, { status: "true", validity: String(slot.minutes) });
    });
  }
  if (p === "/convertVoucher" && method === "POST") {
    return readBody(req).then(function (body) {
      const target = String(body.voucher || "").trim();
      const other = String(body.convertVoucher || "").trim();
      if (!target || !other || !state.users[other]) {
        return json(res, { status: "false", errorCode: "convertVoucher.refused" });
      }
      state.users[target] = state.users[target] || { minutes: 0 };
      state.users[target].minutes = (parseInt(state.users[target].minutes, 10) || 0) +
        (parseInt(state.users[other].minutes, 10) || 0);
      delete state.users[other];
      saveState();
      return json(res, { status: "true" });
    });
  }
  if (p === "/cancelTopUp" && method === "POST") {
    return readBody(req).then(function () {
      if (state.slot && state.slot.mac === mac) { state.slot = null; saveState(); }
      return json(res, { status: "true" });
    });
  }

  /* ---- hotspot pages ---- */
  if (p === "/" ) { return redirect(res, "/login"); }

  if ((p === "/login" || p === "/portal/done" || p === "/portal") && method === "POST") {
    return readBody(req).then(function (body) {
      const code = String(body.username || "").trim();
      const password = String(body.password || "");
      const ch = chaps.get(mac);
      let okPassword = false;
      if (ch && /^[0-9a-f]{32}$/i.test(password)) {
        // The portal hashes an empty password for vouchers (the vendo creates
        // them that way) and the member password otherwise. Accept both the
        // empty password and the code itself, which is what the tests send.
        const pw = password.toLowerCase();
        okPassword = pw === md5(ch.id + "" + ch.challenge) || pw === md5(ch.id + code + ch.challenge);
      } else if (password === "") {
        okPassword = true; // voucher PAP: empty password
      } else {
        okPassword = true; // member login: the mock accepts any password
      }
      const known = !!state.users[code];
      if (!code || !okPassword || (!known && !AUTO_USER)) {
        const msg = "invalid username or password";
        return redirect(res, "/login?error=" + encodeURIComponent(msg));
      }
      const rec = ensureUser(code, DEFAULT_MINUTES);
      // A code typed on the login page models one the vendo just sold: it
      // carries a purchase comment until this login consumes it.
      if (!known && AUTO_USER && !rec.comment) {
        rec.comment = DEFAULT_MINUTES + "m#0#0#MOCK";
      }
      const parsed = parseInt(rec.minutes, 10);
      const limitMin = isFinite(parsed) ? parsed : DEFAULT_MINUTES;
      const comment = routeros.parseComment(rec.comment);
      // OnLogin.txt blanks the comment before it branches, so a sale is never
      // counted twice and a wiped code cannot restart from limit-uptime.
      if (rec.comment) { rec.comment = ""; saveState(); }
      const hasScheduler = !!state.schedulers[code];
      // Run the same branch OnLogin.txt would: the file contents, whether a
      // scheduler is created, and how much time the code is credited with.
      const currentFile = macNoColon(mac) + ".txt";
      const sim = routeros.onLogin({
        user: code,
        limitUptimeMin: limitMin,
        usrTimeMin: comment ? comment.usrTimeMin : 0,
        extCode: comment ? comment.extCode : 0,
        hasScheduler: hasScheduler,
        schedulerIntervalMin: hasScheduler ? state.schedulers[code].intervalMin : 0,
        schedulerStartedAtMs: hasScheduler ? state.schedulers[code].startedAt : 0,
        fileContents: readDataFile(mac),
        otherFiles: listDataFiles().filter(function (f) { return f.name !== currentFile; }),
        nowMs: Date.now()
      });
      if (sim.scheduler) {
        // An extension keeps the original start-date, as OnLogin.txt does.
        state.schedulers[code] = {
          intervalMin: sim.scheduler.intervalMin,
          startedAt: sim.scheduler.create
            ? Date.now()
            : state.schedulers[code].startedAt
        };
        saveState();
      }
      if (sim.contents) { writeDataFile(mac, sim.contents); }
      if (sim.removeFiles && sim.removeFiles.length) {
        sim.removeFiles.forEach(function (f) {
          try { fs.unlinkSync(path.join(DATA_DIR, f)); } catch (e) {}
        });
      }
      // The expiry is only ever the scheduler's next-run. With no scheduler
      // the session is unlimited: limit-uptime is a gate, never a countdown,
      // so a wiped code cannot get a fresh expiry from the time left on it.
      const sch = state.schedulers[code];
      const expiresAt = sch
        ? sch.startedAt + sch.intervalMin * 60000
        : Infinity;
      sessions.set(mac, { user: code, startedAt: Date.now(), expiresAt: expiresAt });
      // New login wins (OnLogin.txt): the same code on another device drops
      // the older session instead of leaving two running. shared-users=2 in
      // juanfi-setup.rsc is what lets this login happen on a real router.
      for (const [otherMac, other] of sessions) {
        if (otherMac !== mac && other.user === code) { sessions.delete(otherMac); }
      }
      return redirect(res, "/status");
    });
  }

  if ((p === "/logout" || p === "/portal/logout") && (method === "GET" || method === "POST")) {
    const s = sessions.get(mac);
    // A user logout is PAUSE: OnLogout freezes the time left in the marker
    // ("code#paused#<seconds>") and removes the scheduler so the code cannot
    // expire while paused. Member logins have no record under the account
    // name, so the sim writes nothing there.
    if (s) {
      const sch = state.schedulers[s.user];
      const out = routeros.onLogout({
        cause: "user request",
        user: s.user,
        hasScheduler: !!sch,
        schedulerStartedAtMs: sch ? sch.startedAt : undefined,
        schedulerIntervalMin: sch ? sch.intervalMin : undefined,
        fileContents: readDataFile(mac),
        nowMs: Date.now()
      });
      if (out.contents) { writeDataFile(mac, out.contents); }
      if (out.index) { writeDataFileByName(out.index.name, out.index.contents); }
      if (out.removeScheduler && sch) {
        delete state.schedulers[s.user];
        saveState();
      }
    }
    sessions.delete(mac);
    return redirect(res, "/login");
  }

  if (p === "/login") {
    if (liveSession(mac)) { return redirect(res, "/status"); }
    const err = u.searchParams.get("error") || u.searchParams.get("err") || "";
    return finish(res, 200, loginPage(req, mac, err));
  }

  if (p === "/status") {
    const s = liveSession(mac);
    if (!s) { return finish(res, 200, loginPage(req, mac, "")); }
    return finish(res, 200, statusPage(req, mac, s));
  }

  /* ---- files the portal fetches ---- */
  if (p === "/settings.json") {
    return finish(res, 200, settingsJson(req), { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  }
  if (p === "/data/site-id.txt") {
    return text(res, state.siteId, 200);
  }
  if (p.indexOf("/data/") === 0) {
    const file = path.join(DATA_DIR, path.basename(p));
    try {
      return text(res, fs.readFileSync(file, "utf8"), 200);
    } catch (e) {
      return text(res, "not found", 404);
    }
  }

  if (p === "/portal.html" || p === "/api.json" || p === "/errors.txt" || p === "/favicon.ico" ||
      p.indexOf("/assets/") === 0) {
    if (serveStatic(res, p)) { return; }
  }

  if (serveStatic(res, p)) { return; }
  return text(res, "mock-router: no route for " + p, 404);
});

server.listen(PORT, HOST, function () {
  console.log("mock hotspot on http://" + HOST + ":" + PORT + "/  (controls: /mock)");
  console.log("serving " + PORTAL + " as the hotspot html-directory");
  console.log("site id: " + state.siteId + "   auto-create codes: " + (AUTO_USER ? "on" : "off"));
});
