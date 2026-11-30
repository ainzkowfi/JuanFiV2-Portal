"use strict";

// A dependency-free model of the parts of OnLogin.txt and OnLogout.txt that
// decide what happens to a voucher. It does not run RouterOS and it does not
// talk to the mock server: it takes the facts the router would have and
// returns the session file contents and scheduler change the real scripts
// would produce.
//
// Why this exists: the mock can serve pages, but the riskiest logic in the
// project lives in the two pasted event scripts -- expiry vs no-expiry codes,
// the extension branch, and the "reuse the voucher" rule. Keeping those rules
// in one testable place lets mock-router/test.js check the portal against the
// same contract the router will enforce.
//
// Keep this in step with OnLogin.txt / OnLogout.txt. If the scripts change,
// change this file and the tests fail until the portal is ready for it.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec"];

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

// RouterOS next-run style, e.g. "nov/29 23:41:07". core.js parseValidity()
// accepts this form.
function formatRosTime(ms) {
  const d = new Date(ms);
  return MONTHS[d.getMonth()] + "/" + pad(d.getDate()) + " " +
    pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}

// RouterOS uptime text ("1d", "2h", "30m", "45s", "01:30:00") to minutes.
// The voucher comment carries its uptime in this form, and OnLogin.txt reads
// it with :totime.
function parseUptime(value) {
  const s = String(value == null ? "" : value).trim().toLowerCase();
  if (!s || s === "none" || s === "0") { return 0; }
  let m = /^(\d+(?:\.\d+)?)d$/.exec(s);
  if (m) { return parseFloat(m[1]) * 1440; }
  m = /^(\d+(?:\.\d+)?)h$/.exec(s);
  if (m) { return parseFloat(m[1]) * 60; }
  m = /^(\d+(?:\.\d+)?)m$/.exec(s);
  if (m) { return parseFloat(m[1]); }
  m = /^(\d+(?:\.\d+)?)s$/.exec(s);
  if (m) { return parseFloat(m[1]) / 60; }
  m = /^(\d+):(\d+):(\d+)$/.exec(s);
  if (m) { return parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + parseInt(m[3], 10) / 60; }
  m = /^(\d+(?:\.\d+)?)$/.exec(s);
  if (m) { return parseFloat(m[1]); }
  return 0;
}

function minutes(value) {
  const n = parseFloat(value);
  return isFinite(n) && n > 0 ? n : 0;
}

// Split the JuanFi user comment ("1d#5#0#VENDONAME") the way OnLogin.txt
// does with :toarray. Missing or malformed comments are treated as absent so
// the caller can fall back to the profile's own values.
function parseComment(comment) {
  if (comment == null || comment === "") { return null; }
  const parts = String(comment).split("#");
  if (!parts.length) { return null; }
  return {
    usrTimeMin: parseUptime(parts[0]),
    saleAmount: parseFloat(parts[1]) || 0,
    extCode: parseInt(parts[2], 10) || 0,
    vendoName: parts[3] || ""
  };
}

// ---- OnLogin.txt ---------------------------------------------------------
//
// input:
//   user                 voucher/code or member username
//   limitUptimeMin       the hotspot user's limit-uptime in minutes
//   usrTimeMin           iUsrTime from the comment, in minutes (0 when absent)
//   extCode              1 when the vendo marked this as an extension purchase
//   hasScheduler         a validity scheduler already exists for this user
//   schedulerIntervalMin that scheduler's current interval, in minutes
//   schedulerStartedAtMs when it started (next-run = start + interval)
//   fileExists           data/<mac>.txt already exists
//   nowMs                clock used for the next-run stamp
//
// output:
//   contents      text for data/<mac>.txt, or null when the scripts write none
//   scheduler     null, or { create, intervalMin }
//   reason        short explanation, useful in test failure output
function onLogin(input) {
  input = input || {};
  const user = String(input.user == null ? "" : input.user);
  const limit = minutes(input.limitUptimeMin);
  const usrTime = minutes(input.usrTimeMin);
  const extCode = Number(input.extCode) || 0;
  const hasScheduler = !!input.hasScheduler;
  const fileExists = !!input.fileExists;
  const now = Number(input.nowMs) || Date.now();
  // A scheduler keeps its start-date when extended, so next-run is measured
  // from when it started, not from this login.
  const start = Number(input.schedulerStartedAtMs) || now;

  const out = { contents: null, scheduler: null, reason: "" };

  // First branch: an expiry-bearing code, with or without an extension.
  if (limit > 0 && usrTime > 0 && (!hasScheduler || extCode === 1)) {
    let interval;
    if (hasScheduler) {
      // Extension: add the purchased minutes to the scheduler's remaining
      // interval, never dropping below the profile's limit-uptime.
      interval = minutes(input.schedulerIntervalMin) + usrTime;
      if (limit > interval) { interval = limit; }
      out.scheduler = { create: false, intervalMin: interval };
      out.reason = "extend existing scheduler";
    } else {
      // Fresh scheduler. The script adds the limit on top when it is larger
      // than the purchased time, so the stamp matches its next-run.
      interval = usrTime;
      if (limit > usrTime) { interval = limit + usrTime; }
      out.scheduler = { create: true, intervalMin: interval };
      out.reason = "create scheduler";
    }
    out.contents = user + "#" + formatRosTime(start + interval * 60000);
    return out;
  }

  // Heal: a live scheduler but no session file. OnLogin.txt rebuilds the
  // record from the scheduler's next-run without adding time, so a file
  // deleted by hand comes back on the next login instead of staying gone.
  if (hasScheduler && !fileExists) {
    const interval = minutes(input.schedulerIntervalMin);
    if (interval > 0) {
      out.contents = user + "#" + formatRosTime(start + interval * 60000);
      out.reason = "heal missing session file";
      return out;
    }
  }

  // Second branch: a code with no scheduler and no usable comment (a Winbox
  // made code). OnLogin.txt records "none" so the portal knows not to treat
  // it as resumable, and leaves an existing file alone.
  if (limit > 0 && !hasScheduler && !fileExists) {
    out.contents = user + "#none";
    out.reason = "no-expiry session file";
    return out;
  }

  out.reason = "nothing written";
  return out;
}

// ---- OnLogout.txt --------------------------------------------------------
//
// Only "session timeout" touches the scheduler. A customer pressing LOGOUT
// must not reschedule anything: the code stays usable and the file stays put
// so RESUME can read it.
function onLogout(input) {
  input = input || {};
  const cause = String(input.cause == null ? "" : input.cause);
  if (cause !== "session timeout") {
    return { rescheduleSecs: null, reason: "cause is not a session timeout" };
  }
  if (!input.hasScheduler) {
    return { rescheduleSecs: null, reason: "no scheduler to nudge" };
  }
  return { rescheduleSecs: 5, reason: "schedule next-run 5s out" };
}

module.exports = {
  formatRosTime,
  parseUptime,
  parseComment,
  onLogin,
  onLogout
};
