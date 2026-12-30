# Cut unused portal features — implementation plan

> **For agentic workers:** Implement task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove unused portal features and the dead code they leave, while keeping core flows.

**Architecture:** Strip in place inside `hotspot/` and the hotspot scripts. Keep the file split and all core logic.

**Tech Stack:** Plain JS + jQuery, HTML/CSS, RouterOS scripts.

**Spec:** `docs/superpowers/specs/2026-12-30-cut-unused-portal-features-design.md`

## Global Constraints
- Keep `touch-action: manipulation` on `html, body`.
- Keep unknown keys in `settings.json` harmless (`validateSettings` checks known keys only).
- Keep `OnLogin.rsc` and `OnLogout.rsc` unchanged.
- `mock-router/server.js`, `mock-router/routeros-sim.js`, `mock-router/test.js`, `mock-router/unit-test.js` stay green and are not changed.

## Review Focus
- A phone with a pause marker still opens the paused view and resumes/extend correctly without the pause cache.
- A member login still prefills the member form on the login page and after pause.
- A guarded action (login, insert coin, resume, pause) is blocked only after a failed site-id check, never blocked forever.
- `settings.json` that still has old keys (`showTrialLogin`, `showConvertVoucher`) still boots.
- No removed HTML id or function name is referenced by inline `onclick` or JS.

---

### Task 1: Remove markup and settings for trial, convert, history UI, diagnostics
- [ ] Edit `hotspot/portal.html`: remove `histBtn`, datalist, `view-history`, `view-diag`, `trialWrap`, `convertWrap`, `portalVer`.
- [ ] Edit `hotspot/login.html`: remove the trial script block.
- [ ] Edit `hotspot/status.html`: remove `__histOpen` check.
- [ ] Edit `hotspot/assets/js/pure.js`: drop `showTrialLogin`, `trialNoExtend`, `showConvertVoucher` checks.
- [ ] Edit `hotspot/settings.json`, `settings.example.json`, `settings.schema.json`: drop the three keys.
- [ ] Edit `juanfi-setup.rsc`: remove trial from `login-by`, trial uptime lines, trial user cleanup step (renumber step labels so later steps follow).

### Task 2: Trim JS features
- [ ] `ui.js`: remove diag functions and calls; remove convert toggle and show/hide; remove trial show/bind and `T-` extend hide; remove `paintVoucherHistory` call; remove pause cache fallbacks in paused view.
- [ ] `store.js`: remove pause cache functions and callers; remove history view + autocomplete + history tap + remember-password functions; keep background history and member form cache; scrub history passwords on prune.
- [ ] `core.js`: remove convert error keys, trial/convert vars, offline watch call, diagnostics hooks, history focus trap; remove pause cache calls; simplify unknown pause probe; remove dbg query override.
- [ ] `coin.js`: remove convert actions/error, trial `T-` reuse check, `closeHistoryView` calls, diag write.
- [ ] `rates.js`: remove diag writes.
- [ ] `net.js`: remove trial/convert settings, diagnostics/convert references, pause cache branches, live-sync timers, heavy offline layer; keep simple reachability flag set by site-id load/guard and one wake refresh.

### Task 3: CSS and docs and e2e
- [ ] `hotspot/assets/css/portal.css`: remove rules for removed UI and offline banner.
- [ ] `mock-router/e2e.js`: trim checks for removed diagnostics, history view, offline locking.
- [ ] `readme.md`: trim removed feature text.
- [ ] Stamp cache tokens: `node tools/deploy.js admin@x --stamp-only` or the stamp function. 

### Task 4: Checks
- [ ] `node --check` each hotspot script.
- [ ] `node mock-router/unit-test.js` and `node mock-router/test.js` pass.
- [ ] Grep for removed ids/functions in `hotspot/`.
- [ ] Commit and push branch `test/trim-portal-features`.
