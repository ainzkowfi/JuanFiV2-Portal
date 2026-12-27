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
const os = require("os");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PORTAL = path.join(ROOT, "hotspot");

function usage(code) {
  const out = code ? process.stderr : process.stdout;
  out.write([
    "usage: node tools/deploy.js <user@host> [remote-dir] [--stamp-only] [--dry-run]",
    "",
    "  remote-dir    hotspot html-directory on the router (default: hotspot)",
    "  --stamp-only  rewrite ?v= tokens locally, do not upload",
    "  --dry-run     show the scp command, do not run it",
    ""
  ].join("\n"));
  process.exit(code);
}

const args = process.argv.slice(2);
let target = "";
let remoteDir = "hotspot";
let stampOnly = false;
let dryRun = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--stamp-only") { stampOnly = true; }
  else if (a === "--dry-run") { dryRun = true; }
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
  ["settings.json", "settings.local.json", "settings.example.json"].forEach(function (n) {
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

// Minify the files that go to the router. RouterOS does not compress files,
// so smaller JS and CSS mean shorter downloads. The repo keeps the readable
// source; only the copy in the temp upload folder is minified.
function minifyJs(src) {
  const lines = src.split(/\r?\n/);
  const kept = [];
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!inBlock) {
      if (t === "" || t.indexOf("//") === 0) { continue; }
    }
    kept.push(t);
    const open = t.indexOf("/*");
    if (!inBlock && open >= 0 && t.indexOf("*/", open + 2) < 0) { inBlock = true; }
    else if (inBlock && t.indexOf("*/") >= 0) { inBlock = false; }
  }
  // Remove a line break only when the line before ends in ; { ( [ or ,.
  // No automatic semicolon insertion happens after these characters, so the
  // meaning stays the same. Every other line break is kept.
  let out = "";
  for (let j = 0; j < kept.length; j++) {
    if (j === 0) { out = kept[j]; continue; }
    const last = out[out.length - 1];
    if (last === ";" || last === "{" || last === "(" || last === "[" || last === ",") { out += kept[j]; }
    else { out += "\n" + kept[j]; }
  }
  return out + "\n";
}

function minifyCss(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  let quote = null;
  while (i < n) {
    const c = src[i];
    if (quote) {
      out += c;
      if (c === "\\") { out += (src[i + 1] || ""); i += 2; continue; }
      if (c === quote) { quote = null; }
      i++; continue;
    }
    if (c === "\"" || c === "'") { quote = c; out += c; i++; continue; }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (/\s/.test(c)) {
      while (i < n && /\s/.test(src[i])) { i++; }
      const prev = out[out.length - 1] || "";
      const next = src[i] || "";
      // Drop whitespace next to { } ; , only. Spaces around + - and after :
      // stay, because calc() and selectors need them.
      if (prev === "" || /[{};,]/.test(prev) || /[{};,]/.test(next)) { continue; }
      out += " ";
      continue;
    }
    out += c;
    i++;
  }
  return out.trim() + "\n";
}

function copyTree(src, dst) {
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    fs.readdirSync(src).forEach(function (n) { copyTree(path.join(src, n), path.join(dst, n)); });
  } else {
    fs.copyFileSync(src, dst);
  }
}

// Local-only files never go to the router: session data, the gitignored
// override, and the documentation copies of the settings shape.
const SKIP_UPLOAD = ["data", "settings.local.json", "settings.example.json", "settings.schema.json"];

function buildUploadDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jf-portal-"));
  fs.readdirSync(PORTAL).forEach(function (n) {
    if (SKIP_UPLOAD.indexOf(n) >= 0) { return; }
    copyTree(path.join(PORTAL, n), path.join(dir, n));
  });
  let jsBefore = 0, jsAfter = 0, cssBefore = 0, cssAfter = 0;
  walk(dir, ".js").forEach(function (f) {
    if (path.basename(f) === "jquery.min.js") { return; }
    const src = fs.readFileSync(f, "utf8");
    const min = minifyJs(src);
    jsBefore += src.length;
    fs.writeFileSync(f, min);
    // A syntax check guards the simple minifier. Keep the source if it fails.
    const chk = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (chk.status === 0) { jsAfter += min.length; }
    else {
      fs.writeFileSync(f, src);
      jsAfter += src.length;
      console.warn("minify skipped (syntax check failed): " + path.basename(f));
    }
  });
  walk(dir, ".css").forEach(function (f) {
    const src = fs.readFileSync(f, "utf8");
    const min = minifyCss(src);
    cssBefore += src.length;
    cssAfter += min.length;
    fs.writeFileSync(f, min);
  });
  console.log("minified for upload: js " + jsBefore + " -> " + jsAfter + " bytes, css " + cssBefore + " -> " + cssAfter + " bytes");
  return dir;
}

// RouterOS' SSH server has no SFTP subsystem, so modern OpenSSH needs -O to
// use the legacy scp protocol. Older clients reject the flag; retry without it.
function upload(legacy, dir) {
  const files = fs.readdirSync(dir);
  const argv = (legacy ? ["-O"] : []).concat(["-r"], files, [target + ":" + remoteDir + "/"]);
  console.log("scp " + argv.join(" "));
  return spawnSync("scp", argv, { cwd: dir, stdio: "inherit" });
}

gates();
stamp();

if (stampOnly) {
  process.exit(0);
}

if (!fs.existsSync(path.join(ROOT, "hotspot", "portal.html"))) {
  console.error("hotspot/portal.html is missing; nothing to upload");
  process.exit(1);
}

const buildDir = buildUploadDir();
let exitCode = 0;
try {
  if (dryRun) {
    console.log("would run: scp -O -r " + fs.readdirSync(buildDir).join(" ") + " " + target + ":" + remoteDir + "/");
  } else {
    let r = upload(true, buildDir);
    if (r.error && r.error.code === "ENOENT") {
      console.error("scp was not found. Install an OpenSSH client and retry.");
      exitCode = 1;
    } else {
      if (r.status !== 0 && /unknown option|invalid option/i.test(String(r.stderr || ""))) {
        r = upload(false, buildDir);
      }
      if (r.status !== 0) {
        console.error("upload failed (exit " + r.status + ")");
        exitCode = r.status || 1;
      } else {
        console.log("\nuploaded hotspot/ to " + target + ":" + remoteDir + "/");
        console.log("commit the new ?v= tokens so the repo matches the router.");
      }
    }
  }
} finally {
  try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch (e) {}
}
process.exit(exitCode);
