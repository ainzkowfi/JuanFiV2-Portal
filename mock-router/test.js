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

  // The EXTEND button logs out (which pauses) and logs back in with an
  // extension comment. The frozen time left must be kept and the bought time
  // added, not replaced by the bought time alone.
  const extendPaused = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 30, extCode: 1,
    hasScheduler: false, fileContents: "VC111111#paused#1200", nowMs: now
  });
  check("extension after the logout pause keeps the time left and adds the purchase",
    extendPaused.scheduler && extendPaused.scheduler.create &&
    extendPaused.scheduler.intervalMin === 50,
    JSON.stringify(extendPaused));
  eq("extension after pause writes the full new expiry",
    extendPaused.contents, "VC111111#" + sim.formatRosTime(now + 50 * 60000));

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

  const unlimited = sim.onLogin({
    user: "VC333333", limitUptimeMin: 0, usrTimeMin: 0, nowMs: now
  });
  eq("an unlimited account writes user#none", unlimited.contents, "VC333333#none");
  check("an unlimited account creates no scheduler", unlimited.scheduler === null);
  const unlimitedPause = sim.onLogout({
    cause: "user logout", user: "VC333333", hasScheduler: false,
    fileContents: "VC333333#none"
  });
  eq("pausing an unlimited account writes paused#none", unlimitedPause.contents,
    "VC333333#paused#none");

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

  // RouterOS reports a customer logout as cause "user request". The old
  // "user logout" spelling must keep working too.
  const pauseReq = sim.onLogout({
    cause: "user request", user: "VC111111", hasScheduler: false,
    fileContents: "VC111111#none"
  });
  eq("cause user request writes pause marker", pauseReq.contents, "VC111111#paused#none");
  const pauseOut = sim.onLogout({
    cause: "user logout", user: "VC111111", hasScheduler: true,
    schedulerStartedAtMs: now - 10 * 60000, schedulerIntervalMin: 60,
    fileContents: "VC111111#" + sim.formatRosTime(now + 50 * 60000), nowMs: now
  });
  eq("logout by the customer does not reschedule the scheduler", pauseOut.rescheduleSecs, null);
  eq("logout by the customer freezes the time left", pauseOut.contents,
    "VC111111#paused#3000");
  check("logout removes the validity scheduler", pauseOut.removeScheduler === true,
    JSON.stringify(pauseOut));
  check("logout writes the per-code pause index",
    pauseOut.index && pauseOut.index.name === "paused-VC111111.txt" && pauseOut.index.contents === pauseOut.contents,
    JSON.stringify(pauseOut.index));
  // Idle and keepalive timeouts log the phone out without a tap. The portal
  // must show the paused screen for them too, so the remaining time is kept.
  const idleOut = sim.onLogout({
    cause: "idle timeout", user: "VC111111", hasScheduler: true,
    schedulerStartedAtMs: now - 10 * 60000, schedulerIntervalMin: 60,
    fileContents: "VC111111#" + sim.formatRosTime(now + 50 * 60000), nowMs: now
  });
  eq("idle timeout freezes the time left", idleOut.contents,
    "VC111111#paused#3000");
  eq("idle timeout does not reschedule the scheduler", idleOut.rescheduleSecs, null);
  check("idle timeout removes the validity scheduler", idleOut.removeScheduler === true,
    JSON.stringify(idleOut));
  check("idle timeout writes the per-code pause index",
    idleOut.index && idleOut.index.name === "paused-VC111111.txt" && idleOut.index.contents === idleOut.contents,
    JSON.stringify(idleOut.index));
  const kaOut = sim.onLogout({
    cause: "keepalive timeout", user: "VC111111", hasScheduler: false,
    fileContents: "VC111111#none"
  });
  eq("keepalive timeout writes the pause marker", kaOut.contents, "VC111111#paused#none");
  check("keepalive timeout writes the per-code pause index",
    kaOut.index && kaOut.index.name === "paused-VC111111.txt" && kaOut.index.contents === kaOut.contents,
    JSON.stringify(kaOut.index));
  const otherOut = sim.onLogout({
    cause: "admin reset", user: "VC111111", hasScheduler: true,
    schedulerStartedAtMs: now, schedulerIntervalMin: 60,
    fileContents: "VC111111#none"
  });
  eq("an unrelated logout cause writes no pause marker", otherOut.contents, null);
  const memberOut = sim.onLogout({
    cause: "user logout", user: "member1", hasScheduler: false, fileContents: null
  });
  eq("a member logout writes no pause marker", memberOut.contents, null);
  eq("session timeout nudges the scheduler 5s out",
    sim.onLogout({ cause: "session timeout", hasScheduler: true }).rescheduleSecs, 5);
  eq("session timeout with no scheduler does nothing",
    sim.onLogout({ cause: "session timeout", hasScheduler: false }).rescheduleSecs, null);

  const pausedResume = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    hasScheduler: true, schedulerIntervalMin: 60,
    schedulerStartedAtMs: now - 10 * 60000,
    fileContents: "VC111111#paused#" + sim.formatRosTime(now + 50 * 60000), nowMs: now
  });
  eq("resuming a paused session puts the normal record back", pausedResume.contents,
    "VC111111#" + sim.formatRosTime(now + 50 * 60000));
  check("resuming a paused session leaves the scheduler alone",
    pausedResume.scheduler === null, pausedResume.reason);

  // Frozen marker (seconds left): the scheduler was removed on pause, so
  // resume rebuilds it for that exact time starting now.
  const pausedRebuild = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC111111#paused#1800", nowMs: now
  });
  check("a frozen paused session rebuilds the scheduler",
    pausedRebuild.scheduler && pausedRebuild.scheduler.create, pausedRebuild.reason);
  eq("the paused rebuild keeps the frozen time left",
    pausedRebuild.scheduler && pausedRebuild.scheduler.intervalMin, 30);
  eq("the paused rebuild rewrites the record as normal", pausedRebuild.contents,
    "VC111111#" + sim.formatRosTime(now + 30 * 60000));

  const pausedLegacyRebuild = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC111111#paused#" + sim.formatRosTime(now + 30 * 60000), nowMs: now
  });
  check("a legacy paused session whose scheduler was deleted still rebuilds it",
    pausedLegacyRebuild.scheduler && pausedLegacyRebuild.scheduler.create, pausedLegacyRebuild.reason);
  eq("the legacy rebuild keeps the recorded expiry",
    pausedLegacyRebuild.scheduler && pausedLegacyRebuild.scheduler.intervalMin, 30);

  // An old seconds-left marker must not override a running scheduler.
  const staleMarker = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0, fileExists: false,
    hasScheduler: true, schedulerIntervalMin: 20, schedulerStartedAtMs: now,
    otherFiles: [{ name: "aabbccddeeff.txt", contents: "VC111111#paused#3600" }],
    nowMs: now
  });
  check("a stale pause marker does not rebuild the running scheduler",
    !staleMarker.scheduler, staleMarker.reason);
  eq("a stale pause marker keeps the scheduler expiry",
    staleMarker.contents, "VC111111#" + sim.formatRosTime(now + 20 * 60000));

  // Same code paused on another AP: the per-code pause index is found, the
  // current MAC gets the normal record, and the stale files are removed.
  const multiApResume = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    fileExists: false,
    otherFiles: [
      { name: "aabbccddeeff.txt", contents: "VC111111#paused#3000" },
      { name: "paused-VC111111.txt", contents: "VC111111#paused#3000" }
    ],
    nowMs: now
  });
  eq("resuming a marker from another MAC writes the normal record",
    multiApResume.contents, "VC111111#" + sim.formatRosTime(now + 50 * 60000));
  eq("resuming a frozen marker from another MAC rebuilds the scheduler",
    multiApResume.scheduler && multiApResume.scheduler.intervalMin, 50);
  check("resuming a marker from another MAC removes the stale marker",
    (multiApResume.removeFiles || []).indexOf("aabbccddeeff.txt") >= 0,
    JSON.stringify(multiApResume.removeFiles));
  check("resuming removes the per-code pause index",
    (multiApResume.removeFiles || []).indexOf("paused-VC111111.txt") >= 0,
    JSON.stringify(multiApResume.removeFiles));
  const multiApRebuild = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0, fileExists: false,
    otherFiles: [{ name: "paused-VC111111.txt", contents: "VC111111#paused#1800" }],
    nowMs: now
  });
  check("a marker in the per-code index rebuilds a deleted scheduler",
    multiApRebuild.scheduler && multiApRebuild.scheduler.create, multiApRebuild.reason);
  eq("the index rebuild keeps the frozen time left",
    multiApRebuild.scheduler && multiApRebuild.scheduler.intervalMin, 30);
  const otherMacPaused = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0, fileExists: false,
    otherFiles: [{ name: "112233445566.txt", contents: "VC111111#paused#1800" }],
    nowMs: now
  });
  eq("another MAC's pause marker is not scanned on a normal login",
    otherMacPaused.contents, "VC111111#none");
  const otherCodeFile = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 0,
    hasScheduler: true, schedulerIntervalMin: 60, schedulerStartedAtMs: now,
    fileExists: false,
    otherFiles: [{ name: "deadbeef.txt", contents: "VC999999#none" }],
    nowMs: now
  });
  check("another code's file is never removed",
    !(otherCodeFile.removeFiles && otherCodeFile.removeFiles.length),
    JSON.stringify(otherCodeFile.removeFiles));
  const normalLoginOther = sim.onLogin({
    user: "VC111111", limitUptimeMin: 60, usrTimeMin: 30,
    fileExists: false,
    otherFiles: [{ name: "aabbccddeeff.txt", contents: "VC111111#" + sim.formatRosTime(now + 3000000) }],
    nowMs: now
  });
  check("a normal login does not scan or remove another MAC's file",
    !(normalLoginOther.removeFiles && normalLoginOther.removeFiles.length),
    JSON.stringify(normalLoginOther.removeFiles));

  const pausedNone = sim.onLogin({
    user: "VC222222", limitUptimeMin: 60, usrTimeMin: 0,
    fileContents: "VC222222#paused#none", nowMs: now
  });
  eq("resuming a no-expiry paused session writes none", pausedNone.contents, "VC222222#none");
  check("no-expiry paused resume creates no scheduler", pausedNone.scheduler === null);
  const pausedUnlimited = sim.onLogin({
    user: "VC333333", limitUptimeMin: 0, usrTimeMin: 0,
    fileContents: "VC333333#paused#none", nowMs: now
  });
  eq("resuming an unlimited paused session writes none",
    pausedUnlimited.contents, "VC333333#none");
  check("unlimited paused resume creates no scheduler",
    pausedUnlimited.scheduler === null);

  eq("comment uptime 1d", sim.parseUptime("1d"), 1440);
  eq("comment uptime none", sim.parseUptime("none"), 0);
  eq("comment extCode", sim.parseComment("30m#5#1#NETBRO").extCode, 1);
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

  // Logout is PAUSE: OnLogout rewrites the record as a pause marker and the
  // scheduler stays where it was, so the original valid-until still ends it.
  r = await request("POST", "/logout");
  eq("logout redirects to login", r.status, 302);
  r = await request("GET", "/status");
  check("logged-out status serves the login page",
    r.body.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0);
  const pausedFile = dataFile(mac);
  check("logout writes a frozen pause marker with the seconds left",
    /^VC123456#paused#\d+$/.test(pausedFile || ""), pausedFile);
  const pausedSecs = parseInt(String(pausedFile || "").split("#paused#")[1], 10);
  check("the pause marker keeps about 60 minutes",
    pausedSecs >= 3580 && pausedSecs <= 3600, String(pausedSecs));
  const pauseState = await state();
  check("logout removes the scheduler so the code cannot expire while paused",
    !pauseState.schedulers.VC123456, JSON.stringify(pauseState.schedulers));

  // RESUME: login puts the normal record back and rebuilds the scheduler for
  // the frozen time left, starting now.
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("resuming a paused session reaches status", r.headers.location, "/status");
  check("resume puts the normal record back",
    /^VC123456#[a-z]{3}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(dataFile(mac) || ""), dataFile(mac));
  const resumedState = await state();
  check("resume rebuilds the scheduler for the frozen time left",
    resumedState.schedulers.VC123456 &&
    resumedState.schedulers.VC123456.intervalMin >= 59 &&
    resumedState.schedulers.VC123456.intervalMin <= 60,
    JSON.stringify(resumedState.schedulers.VC123456));

  // Pause again: the time left is frozen again, not lost.
  await request("POST", "/logout");
  const pausedAgain = String(dataFile(mac) || "");
  check("a second pause writes a frozen marker", /^VC123456#paused#\d+$/.test(pausedAgain), pausedAgain);
  const pausedAgainSecs = parseInt(pausedAgain.split("#paused#")[1], 10);
  check("the second marker keeps the remaining time",
    pausedAgainSecs >= 3580 && pausedAgainSecs <= 3600, String(pausedAgainSecs));
  r = await request("POST", "/login", {
    form: { username: "VC123456", password: "" }
  });
  eq("resuming again reaches status", r.headers.location, "/status");

  // Accidental deletion while the session is active: the scheduler is still
  // there and the next login rebuilds the record without adding time.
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
  check("healing leaves the scheduler interval alone",
    healedState.schedulers.VC123456 &&
    healedState.schedulers.VC123456.intervalMin >= 59 &&
    healedState.schedulers.VC123456.intervalMin <= 60,
    JSON.stringify(healedState.schedulers.VC123456));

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

  // Multi-AP pause: pause on one MAC, then resume on another MAC. OnLogin
  // removes the first MAC's marker so the old AP does not show a stale pause.
  delete jar.jf_mac;
  await request("GET", "/login");
  const ap1Mac = jar.jf_mac;
  r = await request("GET", "/mock/voucher?minutes=60&usrTime=60");
  const apCode = r.body.split(" ")[0];
  await request("POST", "/login", { form: { username: apCode, password: "" } });
  const apFile1 = dataFile(ap1Mac);
  check("multi-ap code starts with a normal record",
    apFile1 && apFile1.indexOf(apCode + "#") === 0 && apFile1.indexOf("#paused#") < 0, apFile1);
  await request("POST", "/logout");
  const apPaused1 = dataFile(ap1Mac);
  check("multi-ap pause marks the first MAC",
    apPaused1 && apPaused1.indexOf(apCode + "#paused#") === 0, apPaused1);
  r = await request("GET", "/data/paused-" + apCode + ".txt");
  eq("multi-ap pause writes the per-code pause index", r.body,
    apCode + "#paused#" + apPaused1.split("#paused#").pop());
  delete jar.jf_mac;
  await request("GET", "/login");
  const ap2Mac = jar.jf_mac;
  check("the second AP has a different MAC", ap2Mac !== ap1Mac, ap1Mac + " vs " + ap2Mac);
  r = await request("POST", "/login", {
    form: { username: apCode, password: "" }
  });
  eq("resume on the second AP reaches status", r.headers.location, "/status");
  eq("resume on the second AP removes the first AP marker", dataFile(ap1Mac), null);
  const apFile2 = dataFile(ap2Mac);
  check("resume on the second AP writes a normal record",
    apFile2 && apFile2.indexOf(apCode + "#") === 0 && apFile2.indexOf("#paused#") < 0, apFile2);
  r = await request("GET", "/data/" + ap1Mac.split(":").join("") + ".txt");
  eq("the first AP data file is gone", r.body, "not found");
  r = await request("GET", "/data/paused-" + apCode + ".txt");
  eq("resume removes the per-code pause index", r.body, "not found");

  // Extend while online: the EXTEND button logs out (which pauses) then logs
  // in with an extension comment. The new expiry must be the time left plus
  // the bought time, not the bought time alone.
  delete jar.jf_mac;
  await request("GET", "/login");
  const extMac = jar.jf_mac;
  r = await request("GET", "/mock/voucher?minutes=60&usrTime=60");
  const extCode = r.body.split(" ")[0];
  await request("POST", "/login", { form: { username: extCode, password: "" } });
  await request("POST", "/logout");
  const beforeExtend = String(dataFile(extMac) || "");
  check("pause before an extension keeps the time left",
    beforeExtend.indexOf(extCode + "#paused#") === 0, beforeExtend);
  const extSecsBefore = parseInt(beforeExtend.split("#paused#")[1], 10);
  r = await request("POST", "/mock/comment?user=" + extCode + "&comment=" +
    encodeURIComponent("25m#5#1#MOCK"));
  eq("extension comment is set", r.status, 200);
  r = await request("POST", "/login", {
    form: { username: extCode, password: "" }
  });
  eq("extension login reaches status", r.headers.location, "/status");
  const afterExtend = await state();
  const extSch = afterExtend.schedulers[extCode];
  check("extension adds the bought time to the paused time left",
    extSch &&
    Math.abs(extSch.intervalMin - (extSecsBefore / 60 + 25)) < 0.05,
    JSON.stringify(extSch) + " before " + extSecsBefore + "s");
  check("extension writes a normal record with the new expiry",
    new RegExp("^" + extCode + "#[a-z]{3}/\\d{2} \\d{2}:\\d{2}:\\d{2}$").test(dataFile(extMac) || ""),
    dataFile(extMac));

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
