# Trim hotspot scripts — implementation plan

> **For agentic workers:** Implement task by task.

**Goal:** Safe trim of RouterOS scripts without changing core behavior.

**Spec:** `docs/superpowers/specs/2026-12-30-trim-hotspot-scripts-design.md`

## Constraints
- `OnLogout.txt` stays as is.
- Keep `node mock-router/unit-test.js` and `node mock-router/test.js` green.

## Tasks
- [ ] `OnLogin.txt`: add `jfMakeFile` helper, replace 4 file-creation blocks, move stale cleanup scan into paused branch, remove scan from normal login.
- [ ] `CleanUsers.rsc`: remove `T-` guard.
- [ ] `juanfi-setup.rsc`: remove the profile loop in the site-id script.
- [ ] `mock-router/routeros-sim.js`: emit `removeFiles` only on resume paths.
- [ ] `mock-router/test.js`: add/adjust checks for no cleanup on normal login.
- [ ] `readme.md`: CleanUsers bullet drops `T-`.
- [ ] Run `node --check` on mock JS, unit test, mock test. Commit and push.
