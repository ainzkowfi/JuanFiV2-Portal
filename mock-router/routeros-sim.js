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

// RouterOS next-run text back to milliseconds. "nov/30 01:16:07" carries no
// year, so the nearest plausible one is used, the same choice core.js makes
// (a code is never a year out). "2026-11-30 01:16:07" is taken as written.
function parseRosTime(text, nowMs) {
  const s = String(text == null ? "" : text).trim();
  const parts = s.split(/\s+/);
  if (parts.length < 2) { return null; }
  const t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(parts[1]);
  if (!t) { return null; }
  const hh = parseInt(t[1], 10);
  const mi = parseInt(t[2], 10);
  const se = t[3] ? parseInt(t[3], 10) : 0;
  let year = null;
  let month = -1;
  let day = 0;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parts[0]);
  if (m) {
    year = parseInt(m[1], 10);
    month = parseInt(m[2], 10) - 1;
    day = parseInt(m[3], 10);
  } else {
    m = /^([a-z]{3})\/(\d{1,2})(?:\/(\d{4}))?$/i.exec(parts[0]);
    if (!m) { return null; }
    month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) { return null; }
    day = parseInt(m[2], 10);
    if (m[3]) { year = parseInt(m[3], 10); }
  }
  if (month < 0 || day < 1 || day > 31) { return null; }
  const now = nowMs == null ? Date.now() : Number(nowMs);
  if (year == null) {
    const base = new Date(now).getFullYear();
    let best = null;
    for (let y = base - 1; y <= base + 1; y++) {
      const at = new Date(y, month, day, hh, mi, se).getTime();
      if (best == null || Math.abs(at - now) < Math.abs(best - now)) { best = at; }
    }
    return best;
  }
  return new Date(year, month, day, hh, mi, se).getTime();
}

// "code#nov/30 01:16:07" / "code#none" -> { user, value }.
// "code#paused#nov/30 01:16:07" / "code#paused#none" -> paused marker.
function parseRecord(text) {
  if (text == null) { return null; }
  const s = String(text).trim();
  if (!s) { return null; }
  const p = /^(.+)#paused(?:#(.*))?$/.exec(s);
  if (p) {
    const until = p[2] == null || p[2] === "" ? "none" : p[2];
    return { user: p[1], value: "paused#" + until, paused: true, pausedUntil: until };
  }
  const i = s.lastIndexOf("#");
  return i < 0 ? { user: s, value: "" } : { user: s.slice(0, i), value: s.slice(i + 1) };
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
//   fileContents         text of data/<mac>.txt when it exists ("code#date")
//   fileExists           data/<mac>.txt already exists (when contents unknown)
//   otherFiles           [{ name, contents }] for data files of other MACs
//   nowMs                clock used for the next-run stamp
//
// output:
//   contents      text for data/<mac>.txt, or null when the scripts write none
//   scheduler     null, or { create, intervalMin }
//   removeFiles   names from otherFiles to delete when a paused code resumes
//   reason        short explanation, useful in test failure output
function onLogin(input) {
  input = input || {};
  const user = String(input.user == null ? "" : input.user);
  const limit = minutes(input.limitUptimeMin);
  const usrTime = minutes(input.usrTimeMin);
  const extCode = Number(input.extCode) || 0;
  const hasScheduler = !!input.hasScheduler;
  const record = input.fileContents !== undefined
    ? parseRecord(input.fileContents)
    : (input.fileExists ? { user: user, value: "" } : null);
  const fileExists = !!record;
  const now = Number(input.nowMs) || Date.now();
  // A scheduler keeps its start-date when extended, so next-run is measured
  // from when it started, not from this login.
  const start = Number(input.schedulerStartedAtMs) || now;

  // Files under data/ for other MACs. OnLogin.txt reads only the per-code
  // pause index (paused-<code>.txt) for another MAC's pause marker. It removes
  // the stale files once this login resumes a paused code.
  const otherFiles = (Array.isArray(input.otherFiles) ? input.otherFiles : []).map(function (f, i) {
    if (f && typeof f === "object") {
      return { name: String(f.name || ("other-" + i + ".txt")), contents: f.contents == null ? null : String(f.contents) };
    }
    return { name: "other-" + i + ".txt", contents: f == null ? null : String(f) };
  });
  let otherPaused = null;
  const indexName = "paused-" + user + ".txt";
  otherFiles.forEach(function (f) {
    if (f.name !== indexName) { return; }
    const r = parseRecord(f.contents);
    if (r && r.user === user && r.paused) { otherPaused = r; }
  });
  let paused = (record && record.user === user && record.paused) ? record : otherPaused;
  // a seconds-left marker next to a running scheduler is stale
  const stale = !!(paused && hasScheduler && /^\d+$/.test(paused.pausedUntil || ""));
  if (stale) { paused = null; }

  const out = { contents: null, scheduler: null, reason: "" };
  // OnLogin.txt removes old records for this code on other MACs only when a
  // paused code resumes. A normal purchase login leaves other files alone.
  const finish = function (resumed) {
    if (resumed && out.contents) {
      const rm = [];
      otherFiles.forEach(function (f) {
        const fr = parseRecord(f.contents);
        if (fr && fr.user === user) { rm.push(f.name); }
      });
      if (rm.length) { out.removeFiles = rm; }
    }
    return out;
  };

  // First branch: an expiry-bearing code, with or without an extension.
  // `limit` is used only as the >0 gate below; every interval comes from the
  // sale comment, never from limit-uptime. A paused record with no scheduler
  // is skipped: the EXTEND button logs out (pause) then logs in, so the
  // paused branch below must resume the frozen time and add the extension.
  if (limit > 0 && usrTime > 0 && (!hasScheduler || extCode === 1) && !(paused && !hasScheduler)) {
    let interval;
    if (hasScheduler) {
      // Extension: add the purchased minutes to the scheduler's remaining
      // interval. limit-uptime only gates this branch; it never raises the
      // interval, or a wiped code would get a countdown from it again.
      interval = minutes(input.schedulerIntervalMin) + usrTime;
      out.scheduler = { create: false, intervalMin: interval };
      out.reason = "extend existing scheduler";
    } else {
      // Fresh scheduler: exactly the purchased time. limit-uptime is not added
      // even when it is larger, so the expiry never matches the user's
      // remaining time.
      interval = usrTime;
      out.scheduler = { create: true, intervalMin: interval };
      out.reason = "create scheduler";
    }
    out.contents = user + "#" + formatRosTime(start + interval * 60000);
    return finish();
  }

  // Paused record: OnLogin.txt puts the normal record back.
  // Frozen marker (seconds left): OnLogout removed the scheduler, so rebuild
  // it for that time starting now. The time spent paused is not lost.
  // Legacy marker (absolute valid-until): keep the old behaviour.
  // A no-expiry marker goes back to "code#none" with no scheduler.
  if (paused) {
    const raw = paused.pausedUntil;
    if (raw && /^\d+$/.test(raw)) {
      const secs = Math.max(1, parseInt(raw, 10) || 0);
      // An extension purchase logs out and back in. OnLogout froze the time
      // left; add the bought extension time to it instead of replacing it.
      const addMin = (extCode === 1 && usrTime > 0) ? usrTime : 0;
      const totalSecs = secs + addMin * 60;
      out.scheduler = { create: true, intervalMin: totalSecs / 60 };
      out.contents = user + "#" + formatRosTime(now + totalSecs * 1000);
      out.reason = addMin > 0
        ? "resume paused session with extension"
        : "resume paused session (frozen time)";
      return finish(true);
    }
    if (hasScheduler) {
      const interval = minutes(input.schedulerIntervalMin);
      if (interval > 0) {
        out.contents = user + "#" + formatRosTime(start + interval * 60000);
        out.reason = "resume paused session";
        return finish(true);
      }
    }
    if (raw && raw !== "none") {
      const until = parseRosTime(raw, now);
      if (until != null) {
        out.scheduler = { create: true, intervalMin: Math.max(0, (until - now) / 60000) };
        out.contents = user + "#" + formatRosTime(until);
        out.reason = "resume paused session (rebuild scheduler)";
        return finish(true);
      }
    }
    out.contents = user + "#none";
    out.reason = "resume paused session (no expiry)";
    return finish(true);
  }

  // Heal: a live scheduler but no session file. OnLogin.txt rebuilds the
  // record from the scheduler's next-run without adding time, so a file
  // deleted by hand comes back on the next login instead of staying gone.
  if (hasScheduler && (!fileExists || stale)) {
    const interval = minutes(input.schedulerIntervalMin);
    if (interval > 0) {
      out.contents = user + "#" + formatRosTime(start + interval * 60000);
      out.reason = "heal missing session file";
      return finish();
    }
  }

  // Rebuild: the record outlived a manually deleted scheduler. OnLogin.txt
  // puts a one-shot scheduler back on the date the record names, so the code
  // still expires when it was sold to expire instead of never expiring. A file
  // naming another code is a neighbour's leftover and proves nothing.
  if (!hasScheduler && record && record.user === user && record.value !== "none") {
    const until = parseRosTime(record.value, now);
    if (until != null) {
      out.scheduler = { create: true, intervalMin: Math.max(0, (until - now) / 60000) };
      out.reason = "rebuild scheduler from session file";
      return finish();
    }
  }

  // Second branch: no scheduler and no record at all -- a Winbox made code, an
  // unlimited account (limit-uptime=0s), or a session whose scheduler and file
  // were both deleted and whose sale comment the first login already consumed.
  // OnLogin.txt records "none" and creates no scheduler, so nothing restarts a
  // countdown from limit-uptime and OnLogout has a file to mark on pause.
  if (!hasScheduler && !fileExists) {
    out.contents = user + "#none";
    out.reason = "no-expiry session file";
    return finish();
  }

  out.reason = "nothing written";
  return finish();
}

// ---- OnLogout.txt --------------------------------------------------------
//
// "session timeout" nudges the scheduler 5s out. "user request" (RouterOS's
// real cause when the customer clicks logout; older builds say "user logout")
// and the idle / keepalive timeouts freeze the time left: the scheduler is
// removed and the marker stores the seconds that were left. RESUME rebuilds
// the scheduler for that time starting now.
const PAUSE_CAUSES = [
  "user request", "user logout",
  "idle timeout", "keepalive timeout",
  "idle-timeout", "keepalive-timeout"
];

function onLogout(input) {
  input = input || {};
  const cause = String(input.cause == null ? "" : input.cause);
  if (PAUSE_CAUSES.indexOf(cause) !== -1) {
    const user = String(input.user == null ? "" : input.user);
    const record = parseRecord(input.fileContents);
    if (!user || !record || record.user !== user) {
      return { rescheduleSecs: null, contents: null, reason: "no record for this user" };
    }
    const nowMs = input.nowMs == null ? Date.now() : Number(input.nowMs);
    let until = "none";
    let frozen = false;
    if (input.hasScheduler) {
      let nextRunMs = null;
      if (input.schedulerNextRunMs != null) {
        nextRunMs = Number(input.schedulerNextRunMs);
      } else if (input.schedulerStartedAtMs != null && input.schedulerIntervalMin != null) {
        nextRunMs = Number(input.schedulerStartedAtMs) + minutes(input.schedulerIntervalMin) * 60000;
      }
      if (nextRunMs != null && isFinite(nextRunMs)) {
        // Frozen marker: whole seconds between now and the scheduler's next-run.
        until = String(Math.max(0, Math.round((nextRunMs - nowMs) / 1000)));
        frozen = true;
      } else if (record.paused) {
        until = record.pausedUntil || "none";
      } else {
        until = record.value || "none";
      }
    }
    const marker = user + "#paused#" + until;
    return {
      rescheduleSecs: null,
      // A frozen pause removes the validity scheduler so the code cannot
      // expire while it is paused. RESUME rebuilds it from the marker.
      removeScheduler: frozen,
      contents: marker,
      // OnLogout also writes data/paused-<code>.txt so the paused screen
      // shows on every access point, not only the first MAC's data file.
      index: { name: "paused-" + user + ".txt", contents: marker },
      reason: frozen ? "write frozen pause marker" : "write pause marker"
    };
  }
  if (cause !== "session timeout") {
    return { rescheduleSecs: null, contents: null, reason: "cause is not a session timeout" };
  }
  if (!input.hasScheduler) {
    return { rescheduleSecs: null, contents: null, reason: "no scheduler to nudge" };
  }
  return { rescheduleSecs: 5, contents: null, reason: "schedule next-run 5s out" };
}

module.exports = {
  formatRosTime,
  parseUptime,
  parseComment,
  parseRosTime,
  onLogin,
  onLogout
};
