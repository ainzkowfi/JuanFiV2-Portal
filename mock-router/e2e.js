#!/usr/bin/env node
"use strict";

// Browser end-to-end regression, with NO npm dependencies: it drives a
// headless Chromium-family browser (Edge or Chrome) over the DevTools
// protocol using Node's built-in WebSocket (Node 22+) and starts
// mock-router/server.js as the hotspot. Covers the flows that used to be
// verified by hand: boot reveal vs rates paint, the rates cache, the
// single-reload wrong-code path, member typing not being hijacked by the
// voucher auto-login, button press feedback, the diagnostics sheet and the
// unified history view.
//
//   node mock-router/e2e.js
//
// Set CHROME_PATH to use a specific browser binary.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SERVER = path.join(__dirname, "server.js");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "mock-e2e-"));
const PROFILE = path.join(TMP, "profile");
const PORT = 20000 + Math.floor(Math.random() * 20000);
const CDP_PORT = 20000 + Math.floor(Math.random() * 20000);
const HOST = "127.0.0.1";
const BASE = "http://" + HOST + ":" + PORT;

let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; failures.push(name + (detail ? " (" + detail + ")" : "")); console.log("  FAIL " + name + (detail ? " -- " + detail : "")); }
}
function eq(name, actual, expected) {
  check(name, actual === expected, "expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const cands = [process.env.CHROME_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  return cands.filter(Boolean).find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
}

/* ------------------------------------------------------------ CDP client */

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(new Error("CDP websocket failed: " + e.message));
      this.ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) { rej(new Error("CDP " + msg.error.message)); } else { res(msg.result); }
        } else if (msg.method) {
          this.handlers.slice().forEach((h) => { try { h(msg); } catch (e) {} });
        }
      };
    });
  }
  send(method, params, sessionId) {
    const id = ++this.nextId;
    const payload = { id, method, params: params || {} };
    if (sessionId) { payload.sessionId = sessionId; }
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); });
  }
  on(fn) { this.handlers.push(fn); return () => { this.handlers = this.handlers.filter((h) => h !== fn); }; }
  close() { try { this.ws.close(); } catch (e) {} }
}

class Page {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
  }
  send(method, params) { return this.cdp.send(method, params, this.sessionId); }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text;
      throw new Error("eval failed: " + d);
    }
    return r.result ? r.result.value : undefined;
  }
  // Polls an expression until truthy. Navigation destroys the execution
  // context mid-poll, so errors are retried, not fatal.
  async waitFor(expr, timeout) {
    const t0 = Date.now();
    const limit = timeout || 10000;
    while (Date.now() - t0 < limit) {
      try { if (await this.eval(expr)) { return true; } } catch (e) {}
      await sleep(150);
    }
    return false;
  }
  waitLoad(timeout) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(false); }, timeout || 15000);
      const off = this.cdp.on((msg) => {
        if (msg.method === "Page.loadEventFired" && msg.sessionId === this.sessionId) {
          clearTimeout(timer); off(); resolve(true);
        }
      });
    });
  }
  async goto(url) {
    const loaded = this.waitLoad();
    await this.send("Page.navigate", { url });
    await loaded;
    await this.waitFor("document.readyState === 'complete'", 15000);
  }
}

/* ----------------------------------------------------------- test driver */

async function main() {
  if (typeof WebSocket === "undefined") {
    throw new Error("Node 22+ is required (built-in WebSocket)");
  }
  const browserPath = findBrowser();
  if (!browserPath) {
    throw new Error("no Chromium-family browser found; set CHROME_PATH");
  }

  // Mock hotspot
  const server = spawn(process.execPath, [SERVER], {
    cwd: path.dirname(__dirname),
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST, MOCK_DIR: TMP, MOCK_AUTO_USER: "1" }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("mock server did not start")), 8000);
    server.stdout.on("data", (c) => { if (String(c).indexOf("mock hotspot on") >= 0) { clearTimeout(timer); resolve(); } });
    server.on("exit", (code) => reject(new Error("mock server exited " + code)));
  });

  // Headless browser
  const browser = spawn(browserPath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--mute-audio", "--remote-debugging-port=" + CDP_PORT,
    "--user-data-dir=" + PROFILE, "about:blank"
  ], { stdio: ["ignore", "ignore", "pipe"] });

  try {
    let version = null;
    for (let i = 0; i < 60 && !version; i++) {
      try { version = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json/version")).json(); } catch (e) { await sleep(250); }
    }
    if (!version) { throw new Error("browser DevTools endpoint did not come up"); }

    const cdp = new CDP(version.webSocketDebuggerUrl);
    await cdp.connect();
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(cdp, sessionId);
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await page.send("Fetch.enable", {
      patterns: [
        { urlPattern: "*/getRates*" },
        { urlPattern: "*/login*" },
        { urlPattern: "*/portal/done*" }
      ]
    });

    // Control knobs read by the Fetch.requestPaused handler below.
    const ctl = { delayRatesMs: 0, ratesCalls: 0, loginPosts: 0, forceLoginError: false };
    cdp.on((msg) => {
      if (msg.method !== "Fetch.requestPaused" || msg.sessionId !== sessionId) { return; }
      const p = msg.params;
      const url = p.request.url;
      const method = p.request.method;
      const cont = () => page.send("Fetch.continueRequest", { requestId: p.requestId }).catch(() => {});
      if (url.indexOf("/getRates") >= 0) {
        ctl.ratesCalls++;
        if (ctl.delayRatesMs > 0) { setTimeout(cont, ctl.delayRatesMs); } else { cont(); }
        return;
      }
      if (method === "POST" && /\/login|\/portal\/done/.test(url)) {
        ctl.loginPosts++;
        if (ctl.forceLoginError) {
          page.send("Fetch.fulfillRequest", {
            requestId: p.requestId,
            responseCode: 302,
            responseHeaders: [{ name: "Location", value: "/login?error=invalid+username+or+password" }],
            body: ""
          }).catch(() => {});
          return;
        }
      }
      cont();
    });

    const appReady = "document.getElementById('app') && document.getElementById('app').style.display === 'block'";

    console.log("\nBoot, rates and the coin page");

    // A. boot paints rates, and the removed step counter stays gone.
    await page.goto(BASE + "/login");
    check("app reveals after boot", await page.waitFor(appReady, 12000));
    await page.waitFor("(document.getElementById('ratesBody').textContent||'').indexOf('₱') >= 0", 12000);
    check("rates table painted", await page.eval("(document.getElementById('ratesBody').textContent||'').indexOf('₱') >= 0"));
    eq("boot text carries no step counter", await page.eval("(document.getElementById('bootText').textContent||'')"), "");

    // B. Press feedback on a button (delegated pointerdown -> .pressed).
    eq("pointerdown marks the button pressed", await page.eval("(function(){var b=document.getElementById('connectBtn'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); var r=b.classList.contains('pressed'); document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); return r;})()"), true);
    eq("pointerup clears the pressed state", await page.eval("document.getElementById('connectBtn').classList.contains('pressed')"), false);

    // C. Boot reveal waits for the rates paint (no cache, slow vendo).
    await page.eval("localStorage.clear(); sessionStorage.clear(); true");
    ctl.delayRatesMs = 2500;
    const ctlStart = ctl.ratesCalls;
    await page.goto(BASE + "/login?bootsync=1");
    const samples = [];
    for (let i = 0; i < 50; i++) {
      try {
        samples.push(await page.eval("({app:document.getElementById('app').style.display, rates:(document.getElementById('ratesBody').textContent||'').trim().slice(0,20)})"));
      } catch (e) {}
      if (samples.length && samples[samples.length - 1].app === "block") { break; }
      await sleep(100);
    }
    const firstVisible = samples.find((s) => s.app === "block");
    check("the loader does not reveal over the rates placeholder",
      !!firstVisible && firstVisible.rates.indexOf("Loading Wi-Fi") < 0,
      firstVisible ? firstVisible.rates : "never revealed");
    eq("one rates fetch per boot", ctl.ratesCalls - ctlStart, 1);

    // D. Rates cache: a reload paints the cached table before the fetch lands.
    ctl.delayRatesMs = 2500;
    const cacheStart = ctl.ratesCalls;
    await page.goto(BASE + "/login?cache=1");
    await page.waitFor(appReady, 12000);
    check("cached rates are on screen right after reveal",
      await page.eval("(document.getElementById('ratesBody').textContent||'').indexOf('₱') >= 0"));
    await sleep(3200);
    eq("reload still revalidated once", ctl.ratesCalls - cacheStart >= 1, true);

    // E. Wrong code: exactly one login POST and one reload, no retry toast.
    ctl.delayRatesMs = 0;
    ctl.forceLoginError = true;
    ctl.loginPosts = 0;
    await page.eval("(function(){var v=document.getElementById('voucherInput'); v.value='VCWRONG1'; v.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('connectBtn').click(); return true;})()");
    const seenToasts = new Set();
    for (let i = 0; i < 60; i++) {
      try {
        const t = await page.eval("(document.querySelector('#voucher-toasts')||{}).textContent || ''");
        if (t) { seenToasts.add(t); }
        if (t.indexOf("Invalid voucher") >= 0) { break; }
      } catch (e) {}
      await sleep(150);
    }
    eq("a wrong code posts the login form once", ctl.loginPosts, 1);
    check("the invalid toast is shown", Array.from(seenToasts).some((t) => t.indexOf("Invalid voucher") >= 0),
      Array.from(seenToasts).join(" / "));
    check("the removed retry toast never appears", !Array.from(seenToasts).some((t) => t.indexOf("Checking your code") >= 0));
    ctl.forceLoginError = false;

    // F. Member typing cancels the voucher auto-login.
    await page.goto(BASE + "/login?member=1");
    await page.waitFor(appReady, 12000);
    ctl.loginPosts = 0;
    await page.eval("(function(){var v=document.getElementById('voucherInput'); v.value='VC123456'; v.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('connectBtn').click(); return true;})()");
    check("voucher login reaches the status page",
      await page.waitFor("location.pathname === '/status'", 12000));
    // The history entry is pushed by render() on the status page, which runs
    // after the URL changes. Logging out before it lands made the later
    // history checks flaky.
    await page.waitFor(appReady, 12000);
    await page.waitFor("Object.keys(localStorage).some(function(k){return k.indexOf('voucherHistory')===0})", 8000);
    await page.eval("fetch('/logout',{method:'POST'}).then(function(){return true})");
    await page.goto(BASE + "/login?member=2");
    await page.waitFor(appReady, 12000);
    await page.eval("(function(){ document.getElementById('memberSectionBodyHead').click(); var u=document.getElementById('memberUsername'), p=document.getElementById('memberPassword'); u.focus(); u.value='juanmember'; u.dispatchEvent(new Event('input',{bubbles:true})); p.focus(); p.value='secret123'; p.dispatchEvent(new Event('input',{bubbles:true})); return true; })()");
    await sleep(4000);
    eq("typing in the member form is not hijacked by voucher auto-login",
      await page.eval("location.pathname"), "/login");
    eq("no session was opened under the member", await page.eval("fetch('/mock/session').then(function(r){return r.json()}).then(function(j){return j.user})"), null);

    // G. Diagnostics sheet via the footer triple-tap.
    await page.eval("(function(){var f=document.getElementById('footCopy'); f.click(); f.click(); f.click(); return true;})()");
    eq("triple-tap opens the diagnostics sheet", await page.eval("document.getElementById('view-diag').style.display"), "block");
    const diag = await page.eval("document.getElementById('diagBody').textContent");
    check("diagnostics list rates and UA", diag.indexOf("Rates:") >= 0 && diag.indexOf("UA:") >= 0, diag.slice(0, 80));
    await page.eval("closeDiag(); true");
    eq("diagnostics closes", await page.eval("document.getElementById('view-diag').style.display"), "none");

    // H. History: one clean list, tapping a code fills the box and logs in.
    await page.eval("showHistoryView(); true");
    eq("history view opens", await page.eval("document.getElementById('view-history').style.display"), "block");
    eq("the old bank overlay is gone", await page.eval("!!document.getElementById('view-bank')"), false);
    check("a history row is listed", await page.waitFor("document.querySelectorAll('#vhistFull .vhist-row').length > 0", 5000));
    eq("history rows have no save button", await page.eval("document.querySelectorAll('#vhistFull .vhist-save').length"), 0);
    ctl.loginPosts = 0;
    await page.eval("(function(){var r=document.querySelector('#vhistFull .vhist-row'); r.click(); return true;})()");
    check("tapping a history code logs in", await page.waitFor("location.pathname === '/status'", 12000));

    // I. Audit regressions: unknown-probe member pause, mismatched prefill,
    //    stale pause state, disabled member section and the pending probe.
    // Reset the mock first so the previous logout's pause marker does not
    // boot the page straight into the paused view.
    await page.eval("fetch('/mock/reset',{method:'POST'}).then(function(){return true})");
    await page.goto(BASE + "/login?audit=1");
    await page.waitFor(appReady, 12000);

    const unknownPause = await page.eval(`(function(){
      sessionStorage.setItem("__jfMemberLogin", "juanmember");
      sessionStorage.setItem("__jfMemberPw", "secret123");
      sessionStorage.setItem("__jfPauseCode", "juanmember");
      sessionStorage.setItem("__jfPauseHold", "1");
      setPausedFlag();
      setPausedCode("juanmember");
      window.__pauseProbeUnknown = true;
      var u = document.getElementById("memberUsername");
      var p = document.getElementById("memberPassword");
      u.value = "";
      p.value = "";
      resumeSession();
      return {
        user: u.value,
        pw: p.value,
        body: document.getElementById("memberSectionBody").style.display,
        head: document.getElementById("memberSectionBodyHead").getAttribute("aria-expanded"),
        paused: localStorage.getItem(scopedKey("isPaused")),
        pauseCode: sessionStorage.getItem("__jfPauseCode"),
        pauseHold: sessionStorage.getItem("__jfPauseHold")
      };
    })()`);
    eq("unknown pause probe prefills the paused member",
      unknownPause.user + "/" + unknownPause.pw, "juanmember/secret123");
    eq("unknown pause probe opens the member form", unknownPause.body, "block");
    eq("unknown pause probe clears the pause state",
      [unknownPause.paused, unknownPause.pauseCode, unknownPause.pauseHold].join("|"), "||");

    const mismatch = await page.eval(`(function(){
      window.__pauseProbeUnknown = false;
      try { localStorage.removeItem(scopedKey("voucherHistory")); } catch (e) {}
      sessionStorage.setItem("__jfMemberLogin", "alice");
      sessionStorage.setItem("__jfMemberPw", "alicepw");
      prefillMemberFormFromName("bob");
      return {
        user: document.getElementById("memberUsername").value,
        pw: document.getElementById("memberPassword").value
      };
    })()`);
    eq("member prefill never uses another account's password",
      mismatch.user + "/" + mismatch.pw, "bob/");

    const clearPause = await page.eval(`(function(){
      setPausedFlag();
      setPausedCode("juanmember");
      sessionStorage.setItem("__jfPauseCode", "juanmember");
      sessionStorage.setItem("__jfPauseHold", "1");
      document.getElementById("memberUsername").value = "juanmember";
      document.getElementById("memberPassword").value = "secret123";
      var orig = window.sendRouterLogin;
      window.sendRouterLogin = function () { return false; };
      try { doLoginMember(); } finally { window.sendRouterLogin = orig; }
      return {
        paused: localStorage.getItem(scopedKey("isPaused")),
        pauseCode: sessionStorage.getItem("__jfPauseCode"),
        pauseHold: sessionStorage.getItem("__jfPauseHold")
      };
    })()`);
    eq("manual member login clears stale pause state",
      [clearPause.paused, clearPause.pauseCode, clearPause.pauseHold].join("|"), "||");

    const hiddenMember = await page.eval(`(function(){
      window.__routerOnline = true;
      showMemberSection = false;
      var input = document.getElementById("voucherInput");
      input.value = "juanmember";
      var seen = "";
      var orig = window.sendRouterLogin;
      window.sendRouterLogin = function (u) { seen = u; return false; };
      try { doLogin(); } finally {
        window.sendRouterLogin = orig;
        showMemberSection = true;
      }
      return { seen: seen };
    })()`);
    eq("a member-looking code submits as a voucher when member login is disabled",
      hiddenMember.seen, "juanmember");

    const memberRoute = await page.eval(`(function(){
      window.__routerOnline = true;
      sessionStorage.setItem("__jfMemberLogin", "juanmember");
      sessionStorage.setItem("__jfMemberPw", "secret123");
      document.getElementById("voucherInput").value = "juanmember";
      var called = false;
      var orig = window.sendRouterLogin;
      window.sendRouterLogin = function () { called = true; return false; };
      try { doLogin(); } finally { window.sendRouterLogin = orig; }
      return {
        called: called,
        user: document.getElementById("memberUsername").value,
        pw: document.getElementById("memberPassword").value,
        body: document.getElementById("memberSectionBody").style.display
      };
    })()`);
    eq("member-looking voucher input routes to the member form without submitting",
      String(memberRoute.called), "false");
    eq("member route prefills the matching saved password",
      memberRoute.user + "/" + memberRoute.pw, "juanmember/secret123");
    eq("member route opens the member form", memberRoute.body, "block");

    const probeState = await page.eval(`(async function(){
      var app = document.getElementById("app");
      var b = document.createElement("button");
      b.type = "button";
      b.id = "auditProbeBtn";
      b.textContent = "probe";
      app.appendChild(b);
      await new Promise(function (r) { setTimeout(r, 50); });
      var lockedWhileUnknown = b.disabled || b.hasAttribute("data-router-offline-locked");
      var hits = 0;
      b.addEventListener("click", function () { hits++; });
      window.__routerOnline = null;
      var evNull = new MouseEvent("click", { bubbles: true, cancelable: true });
      b.dispatchEvent(evNull);
      var hitsNull = hits;
      window.__routerOnline = false;
      var evOffline = new MouseEvent("click", { bubbles: true, cancelable: true });
      b.dispatchEvent(evOffline);
      var hitsOffline = hits;
      window.__routerOnline = true;
      b.remove();
      return {
        lockedWhileUnknown: lockedWhileUnknown,
        nullPrevented: evNull.defaultPrevented,
        nullHits: hitsNull,
        offlinePrevented: evOffline.defaultPrevented,
        offlineHits: hitsOffline
      };
    })()`);
    eq("controls stay usable while the first router probe is pending", probeState.lockedWhileUnknown, false);
    eq("clicks pass through while the router state is unknown",
      [probeState.nullPrevented, probeState.nullHits].join("|"), "false|1");
    eq("proven-offline clicks are still blocked",
      [probeState.offlinePrevented, probeState.offlineHits].join("|"), "true|1");

    // J. The last successful member login is cached in the browser so the
    //    member form prefills on later login pages, after a pause and in a
    //    new tab, without requiring the history password checkbox.
    await page.eval(`(function(){
      try {
        Object.keys(localStorage).forEach(function (k) {
          if (k.indexOf("memberForm") === 0) { localStorage.removeItem(k); }
        });
      } catch (e) {}
      try { sessionStorage.removeItem("__jfMemberLogin"); sessionStorage.removeItem("__jfMemberPw"); } catch (e) {}
      window.__routerOnline = true;
      window.chapId = "";
      showMemberSection = true;
      document.getElementById("memberUsername").value = "membercache";
      document.getElementById("memberPassword").value = "cachepw123";
      return true;
    })()`);
    ctl.loginPosts = 0;
    await page.eval("(function(){ document.querySelector('.memlogin').click(); return true; })()");
    check("member form login reaches the status page",
      await page.waitFor("location.pathname === '/status'", 12000));
    await page.waitFor(appReady, 12000);
    await page.waitFor("typeof getCachedMemberForm === 'function' && getCachedMemberForm()", 8000);
    const cachedForm = await page.eval(`(function(){
      var c = getCachedMemberForm();
      var raw = localStorage.getItem(scopedKey("memberForm"));
      var hist = getVoucherHistory().filter(function (e) { return e.member && e.v === "membercache"; })[0] || null;
      return {
        creds: c ? (c.u + "/" + c.p) : "",
        raw: !!raw,
        histPw: hist ? hist.pw : "missing",
        remember: rememberMemberPw()
      };
    })()`);
    eq("member login caches the last successful credentials", cachedForm.creds, "membercache/cachepw123");
    eq("the cached form is stored in localStorage", cachedForm.raw, true);
    eq("cached form does not need the history password checkbox",
      [String(cachedForm.remember), cachedForm.histPw].join("|"), "false|");

    await page.eval("fetch('/mock/logout').then(function(){return true})");
    await page.eval("(function(){ try { sessionStorage.clear(); } catch (e) {} return true; })()");
    await page.goto(BASE + "/login?cacheform=1");
    await page.waitFor(appReady, 12000);
    const cachedPrefill = await page.eval(`(function(){
      return {
        u: document.getElementById("memberUsername").value,
        p: document.getElementById("memberPassword").value
      };
    })()`);
    eq("a new tab prefills the member form from the cached login",
      cachedPrefill.u + "/" + cachedPrefill.p, "membercache/cachepw123");

    // A member paused before the tab was closed resumes from the local pause
    // marker and the cached form, still without auto-submitting.
    await page.eval(`(function(){
      try { sessionStorage.clear(); } catch (e) {}
      setPausedFlag();
      setPausedCode("membercache");
      document.getElementById("memberUsername").value = "";
      document.getElementById("memberPassword").value = "";
      return true;
    })()`);
    await page.goto(BASE + "/login?pausedcache=1");
    await page.waitFor(appReady, 12000);
    await page.waitFor("document.getElementById('memberSectionBody').style.display === 'block'", 8000);
    const pausedCache = await page.eval(`(function(){
      return {
        u: document.getElementById("memberUsername").value,
        p: document.getElementById("memberPassword").value,
        body: document.getElementById("memberSectionBody").style.display,
        paused: localStorage.getItem(scopedKey("isPaused")),
        path: location.pathname
      };
    })()`);
    eq("a paused member in a new tab is prefilled from the cached form",
      [pausedCache.u, pausedCache.p, pausedCache.body, pausedCache.paused, pausedCache.path].join("|"),
      "membercache|cachepw123|block||/login");

    cdp.close();
  } finally {
    try { browser.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) {
    console.log("\nFailures:");
    failures.forEach((f) => console.log("  - " + f));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("\nERROR " + (e && e.stack ? e.stack : e));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e2) {}
  process.exit(1);
});
