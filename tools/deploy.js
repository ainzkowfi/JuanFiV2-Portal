#!/usr/bin/env node
"use strict";

// Stamp the portal's ?v= cache tokens and upload hotspot/ to a router.
//
//   node tools/deploy.js admin@192.168.88.1
//   node tools/deploy.js admin@192.168.88.1 flash/hotspot
//   node tools/deploy.js admin@192.168.88.1 --stamp-only
//   node tools/deploy.js admin@192.168.88.1 --dry-run
//
// Why it exists: the version tokens were hand-edited in several files, and a
// missed one left a router announcing ?v=238 from boot.js while login.html
// still asked for ?v=174 -- the browser then keeps an old boot.js that fetches
// an old portal.html. Here every token is the first 8 hex characters of the
// referenced file's SHA-1, so it changes exactly when that file does and two
// files can never drift apart.
//
// Stamping rewrites tracked files. That is intentional: commit the new tokens
// after a deploy so the repo matches what the router is serving. --stamp-only
// does that without touching the network.
//
// Plain Node, no dependencies, no npm install.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PORTAL = path.join(ROOT, "hotspot");

function usage(code) {
  const out = code ? process.stderr : process.stdout;
  out.write([
    "usage: node tools/deploy.js <user@host> [remote-dir] [--stamp-only] [--dry-run]",
    "",
    "  remote-dir       hotspot html-directory on the router (default: hotspot)",
    "  --stamp-only     rewrite ?v= tokens locally, do not upload",
    "  --dry-run        show the scp command, do not run it",
    "  --with-settings  also upload settings.json (by default the router copy is kept)",
    ""
  ].join("\n"));
  process.exit(code);
}

const args = process.argv.slice(2);
let target = "";
let remoteDir = "hotspot";
let stampOnly = false;
let dryRun = false;
let withSettings = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--stamp-only") { stampOnly = true; }
  else if (a === "--dry-run") { dryRun = true; }
  else if (a === "--with-settings") { withSettings = true; }
  else if (a === "-h" || a === "--help") { usage(0); }
  else if (!target) { target = a; }
  else { remoteDir = a; }
}
if (!target && !stampOnly) { usage(1); }

function hash(file) {
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
}

function walk(dir, ext, out) {
  out = out || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { walk(p, ext, out); }
    else if (p.endsWith(ext)) { out.push(p); }
  });
  return out;
}

// Rewrite every "something?v=old" whose target exists. href/src are resolved
// from the page (all shells live in hotspot/); boot.js's fetch() strings are
// resolved from the document too, which is the same root.
const REF = /(["'])([A-Za-z0-9_./-]+)\?v=[\w.\-]+(["'])/g;

function stampOne(file) {
  const before = fs.readFileSync(file, "utf8");
  let changed = false;
  const after = before.replace(REF, function (m, q1, ref, q2) {
    if (/^[a-z]+:/i.test(ref)) { return m; }
    const abs = path.join(PORTAL, ref);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) { return m; }
    changed = true;
    return q1 + ref + "?v=" + hash(abs) + q2;
  });
  if (changed && after !== before) {
    fs.writeFileSync(file, after);
    return true;
  }
  return false;
}

function stamp() {
  const html = walk(PORTAL, ".html");
  const js = walk(PORTAL, ".js").filter(function (f) { return f.indexOf("jquery") < 0; });

  // Pass 1: pages stamp their own assets. Pass 2: boot.js stamps the
  // portal.html token, which depends on pass 1. Pass 3: pages re-stamp the
  // boot.js token, which changed in pass 2.
  html.forEach(stampOne);
  js.forEach(function (f) { if (path.basename(f) === "boot.js") { stampOne(f); } });
  html.forEach(stampOne);

  console.log("stamped ?v= tokens from file hashes");
}

// Gates: refuse to stamp/upload a broken file set. A syntax error in one of the
// portal scripts or an unparseable settings file used to ship silently and
// only surface as a dead portal on the router.
function gates() {
  const js = walk(PORTAL, ".js").filter(function (f) { return f.indexOf("jquery") < 0; });
  let bad = false;
  js.forEach(function (f) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (r.status !== 0) {
      bad = true;
      console.error("syntax error: " + path.relative(ROOT, f) + "\n" + String(r.stderr || ""));
    }
  });
  ["settings.json", "settings.example.json"].forEach(function (n) {
    const p = path.join(PORTAL, n);
    if (!fs.existsSync(p)) { return; }
    try {
      JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
    } catch (e) {
      bad = true;
      console.error("invalid JSON: hotspot/" + n + " -- " + e.message);
    }
  });
  if (bad) {
    console.error("deploy aborted: fix the files above first");
    process.exit(1);
  }
}

gates();
stamp();

if (stampOnly) {
  process.exit(0);
}
if (dryRun) {
  console.log("would run: scp -O -r " +
    fs.readdirSync(PORTAL).join(" ") + " " + target + ":" + remoteDir + "/");
  process.exit(0);
}

// RouterOS' SSH server has no SFTP subsystem, so modern OpenSSH needs -O to
// use the legacy scp protocol. Older clients reject the flag; retry without it.
function upload(legacy) {
  // Local-only files never go to the router: session data, a legacy
  // settings.local.json (the portal no longer reads it), and the
  // documentation copies of the settings shape. settings.json is also
  // skipped by default so a deploy does not overwrite the router's copy;
  // pass --with-settings to upload it on purpose.
  const skip = ["data", "settings.local.json", "settings.example.json", "settings.schema.json"];
  if (!withSettings) { skip.push("settings.json"); }
  const files = fs.readdirSync(PORTAL).filter(function (n) {
    return skip.indexOf(n) < 0;
  });
  const argv = (legacy ? ["-O"] : []).concat(["-r"], files, [target + ":" + remoteDir + "/"]);
  console.log("scp " + argv.join(" "));
  const r = spawnSync("scp", argv, {
    cwd: PORTAL, stdio: ["inherit", "inherit", "pipe"], encoding: "utf8"
  });
  if (r.stderr) { process.stderr.write(r.stderr); }
  return r;
}

if (!fs.existsSync(path.join(ROOT, "hotspot", "portal.html"))) {
  console.error("hotspot/portal.html is missing; nothing to upload");
  process.exit(1);
}

let r = upload(true);
if (r.error && r.error.code === "ENOENT") {
  console.error("scp was not found. Install an OpenSSH client and retry.");
  process.exit(1);
}
if (r.status !== 0 && /unknown option|invalid option/i.test(String(r.stderr || ""))) {
  r = upload(false);
}
if (r.status !== 0) {
  console.error("upload failed (exit " + r.status + ")");
  process.exit(r.status || 1);
}

console.log("\nuploaded hotspot/ to " + target + ":" + remoteDir + "/");
console.log("commit the new ?v= tokens so the repo matches the router.");
