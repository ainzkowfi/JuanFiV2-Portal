#!/usr/bin/env node
"use strict";

// Unit tests for the pure helpers in hotspot/assets/js/pure.js: settings
// validation, rates parsing/canonicalization, RouterOS time parsing and the
// duration formatting. They load the real file into a bare VM context (no
// browser, no jQuery, no DOM) which is also what keeps pure.js honest --
// anything touching window/document/localStorage would throw here.
//
// Every assertion is evaluated INSIDE the VM context and compared through
// JSON, because the sandbox has its own Array/Date constructors: values
// created here would fail `instanceof` checks made over there (and the
// reverse), which is a realm artifact, not a bug in the helper.
//
//   node mock-router/unit-test.js

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const PURE = path.join(__dirname, "..", "hotspot", "assets", "js", "pure.js");
const sandbox = { currencySym: "₱" };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(PURE, "utf8"), sandbox, { filename: PURE });

let passed = 0;
let failed = 0;
const failures = [];

function run(expr) {
  return vm.runInContext(expr, sandbox);
}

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

// Compares the JSON of the expression (evaluated in the sandbox) with the
// expected value (a plain Node value).
function eqExpr(name, expr, expected) {
  const actual = run("JSON.stringify(" + expr + ")");
  const want = JSON.stringify(expected);
  check(name, actual === want, "expected " + want + ", got " + actual);
}

function checkExpr(name, expr) {
  const actual = run("!!(" + expr + ")");
  check(name, actual === true, "got " + actual);
}

console.log("\nPure helpers (hotspot/assets/js/pure.js)");

// validateSettings
eqExpr("a good settings object has no problems",
  "validateSettings({ isMultiVendo: true, multiVendoOption: 1, multiVendoAddresses: [{ vendoIp: '10.0.0.1', hotspotAddress: '10.0.0.2' }] })", []);
eqExpr("non-object is rejected",
  "validateSettings(null)", ["settings.json must be a JSON object"]);
eqExpr("an array is not an object",
  "validateSettings([])", ["settings.json must be a JSON object"]);
checkExpr("wrong-typed boolean is reported",
  "validateSettings({ isMultiVendo: 'true' }).indexOf('isMultiVendo must be true or false') >= 0");
checkExpr("bad multiVendoOption is reported",
  "validateSettings({ multiVendoOption: 3 }).indexOf('multiVendoOption must be 0, 1 or 2') >= 0");
checkExpr("empty vendoIp is reported",
  "validateSettings({ multiVendoAddresses: [{ hotspotAddress: '1.2.3.4' }] }).indexOf('multiVendoAddresses[0].vendoIp is required') >= 0");
checkExpr("hotspotAddress required in option 1",
  "validateSettings({ multiVendoOption: 1, multiVendoAddresses: [{ vendoIp: '1.2.3.4' }] }).indexOf('multiVendoAddresses[0].hotspotAddress is required when multiVendoOption is 1') >= 0");
checkExpr("interfaceName required in option 2",
  "validateSettings({ multiVendoOption: 2, multiVendoAddresses: [{ vendoIp: '1.2.3.4' }] }).indexOf('multiVendoAddresses[0].interfaceName is required when multiVendoOption is 2') >= 0");
checkExpr("isMultiVendo with no vendos is reported",
  "validateSettings({ isMultiVendo: true }).indexOf('isMultiVendo is true but multiVendoAddresses is empty') >= 0");
checkExpr("empty currency is reported",
  "validateSettings({ currency: '' }).indexOf('currency must not be empty') >= 0");

// parseRatesBody / ratesCanonical
eqExpr("pipes, newlines and semicolons all split rows",
  "parseRatesBody('P1#1#4#1440|P5#5#25#1440\\r\\nP10#10#60#1440;').length", 3);
eqExpr("fields are kept whole", "parseRatesBody('P1#1#4#1440|P5#5#25#1440')[1]", ["P5", "5", "25", "1440"]);
eqExpr("short/garbage rows are dropped",
  "parseRatesBody('bad|#1#2#3|P1#1#2#3')", [["P1", "1", "2", "3"]]);
eqExpr("empty body parses to nothing", "parseRatesBody(null)", []);
eqExpr("canonical form trims cells",
  "ratesCanonical([[' P1 ', '1', '4', '1440'], ['P5', '5', '25', '1440']])", "P1#1#4#1440|P5#5#25#1440");
eqExpr("reordered whitespace does not change the canonical form",
  "ratesCanonical(parseRatesBody('P1#1#4#1440|P5#5#25#1440')) === ratesCanonical(parseRatesBody(' P1 # 1 # 4 # 1440 | P5#5#25#1440 '))", true);

// humanDuration
eqExpr("hours carry their minutes", "humanDuration(90)", "1 hour 30 mins");
eqExpr("days carry their hours", "humanDuration(1500)", "1 day 1 hour");
eqExpr("zero minutes", "humanDuration(0)", "-");
eqExpr("one minute is singular", "humanDuration(1)", "1 min");

// secondsToDhms
eqExpr("seconds under a minute", "secondsToDhms(30)", "less than a minute");
eqExpr("minutes", "secondsToDhms(125)", "2 mins");
eqExpr("hours and minutes", "secondsToDhms(3660)", "1 hour and 1 min");
eqExpr("days", "secondsToDhms(172800)", "2 days");
eqExpr("garbage", "secondsToDhms('x')", "-");

// escHtml
eqExpr("html is escaped", "escHtml('<b a=\"1\">&')", "&lt;b a=&quot;1&quot;&gt;&amp;");
eqExpr("null becomes empty", "escHtml(null)", "");

// rateDisplay
eqExpr("a price in the name is formatted", "rateDisplay('P5 promo', '5')", "₱5");
eqExpr("the price hint rescues a nameless price", "rateDisplay('2-hour promo', '5')", "₱2");
eqExpr("no digits and no hint keeps the text", "rateDisplay('hourly', '')", "hourly");

// parseValidity
checkExpr("ROS7 date parses",
  "(function(){var d=parseValidity('2026-11-30 01:16:07'); return d && d.getFullYear()===2026 && d.getMonth()===10 && d.getDate()===30;})()");
checkExpr("ROS6 date parses to a date",
  "(function(){var d=parseValidity('nov/30 01:16:07'); return d && d.getTime && isFinite(d.getTime());})()");
checkExpr("ROS6 picks the nearest year",
  "(function(){var d=parseValidity('nov/30 01:16:07'); return d && Math.abs(d.getFullYear() - new Date().getFullYear()) <= 1;})()");
checkExpr("bare time is today at that time",
  "(function(){var d=parseValidity('13:45'); return d && d.getHours()===13 && d.getMinutes()===45;})()");
eqExpr("invalid hour is rejected", "parseValidity('25:00')", null);
eqExpr("empty is null", "parseValidity('')", null);
eqExpr("garbage is null", "parseValidity('not a date')", null);

// expiryShortText: at most two words for the status Expiry row
eqExpr("expiry today is a short clock time",
  "(function(){var n=new Date(2026,11,30,12,0,0); var t=new Date(2026,11,30,22,45,0); return expiryShortText(t,n);})()", "10:45 PM");
eqExpr("expiry at midnight is 12 AM",
  "(function(){var n=new Date(2026,11,30,0,0,0); var t=new Date(2026,11,30,0,5,0); return expiryShortText(t,n);})()", "12:05 AM");
eqExpr("expiry on another day shows the date",
  "(function(){var n=new Date(2026,11,30,12,0,0); var t=new Date(2026,11,31,22,45,0); return expiryShortText(t,n);})()", "Dec 31");
eqExpr("past expiry is Expired",
  "(function(){var n=new Date(2026,11,30,12,0,0); var t=new Date(2026,11,30,11,59,0); return expiryShortText(t,n);})()", "Expired");
eqExpr("invalid expiry is a dash", "expiryShortText('not a date', new Date())", "-");

// isRouterPortalHtml
checkExpr("login shell marker counts as the router portal",
  "isRouterPortalHtml('<html>IAMNOTLOGINSTRINGPLEASEDONTREMOVE</html>')");
checkExpr("status shell with both markers counts as the router portal",
  "isRouterPortalHtml('<title>Voucher Hotspot - Status</title><span id=\"curV\">VC1</span>')");
checkExpr("portal.html markup counts as the router portal",
  "isRouterPortalHtml('<div id=\"view-paused\"></div><script src=\"assets/js/core.js?v=1\"></script>')");
checkExpr("a random HTTP 200 page is not the router portal",
  "!isRouterPortalHtml('<html><title>Private Wi-Fi</title><body>Login</body></html>')");
checkExpr("the status title alone is not enough",
  "!isRouterPortalHtml('<title>Voucher Hotspot - Status</title>')");
checkExpr("null is not the router portal", "!isRouterPortalHtml(null)");

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed) {
  console.log("\nFailures:");
  failures.forEach(function (f) { console.log("  - " + f); });
  process.exit(1);
}
