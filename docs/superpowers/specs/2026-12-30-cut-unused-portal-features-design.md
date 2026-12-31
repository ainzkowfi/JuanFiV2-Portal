# Cut unused portal features — design

Date: 2026-12-30
Approach chosen: **way 1 — strip the cut features in place and tidy the dead JS only**.
Scope: `hotspot/` and the hotspot scripts (`OnLogin.txt`, `OnLogout.txt`,
`juanfi-setup.rsc`, `CleanUsers.rsc`). `mock-router/server.js`,
`mock-router/routeros-sim.js`, `mock-router/test.js`, `mock-router/unit-test.js`
and `tools/deploy.js` keep working.

## Intent

The portal has grown many optional features and defensive code. Only a small
set is used on real sites. Cut the rest, and remove the code each cut leaves
behind, without rewriting the working flows.

Core features that must keep working:
- Insert coin (coin slot, top-up, voucher code, login).
- Voucher login.
- Pause, resume, and EXTEND.
- Wi-Fi rates and the rates cache.
- Member logins (form, cached member prefill, member pause).
- Sounds and vibration.
- Multi-vendo resolve, picker and per-vendo brand.
- `macAsVoucherCode`.
- Site-id scoping.
- Background login history (recording only, no UI).

## Goals

- Remove the features listed under **Cut** from the UI, the JS, the settings
  and the hotspot scripts.
- Delete dead functions, flags, listeners, CSS and HTML left behind.
- Keep all core flows and the RouterOS pause/resume/extension logic as they are.
- Keep `node mock-router/unit-test.js` and `node mock-router/test.js` green.

## Non-goals

- No rewrite of the file split (`pure.js`, `rates.js`, `store.js`, `net.js`,
  `ui.js`, `coin.js`, `core.js`).
- No jQuery removal, no new framework, no CSS redesign.
- No change to the data file format, the pause marker format, the scheduler
  rules or `OnLogin.txt` / `OnLogout.txt` logic.
- No change to `juanfi-setup.rsc` outside removing the trial login options.

## Anti-goals

- Losing pause state, frozen seconds, extension time or multi-vendo routing.
- Breaking a member login, a coin purchase, or a site-id scoped storage key.
- Leaving hidden hooks that still run timers or network requests in the
  background.

## Constraints

- Keep `touch-action: manipulation` on `html, body`.
- Keep the standing settings-file rules: unknown keys in `settings.json` must
  not break boot (`validateSettings` only checks keys it knows).
- No real router or phone in this VM. Portal JS changes are checked with
  `node --check`, the unit tests and the mock HTTP tests. Router scripts are
  only trimmed in `juanfi-setup.rsc`; the user retests on the router.

## Cut details

### 1. Pause cache
- Remove `pauseCacheKey`, `savePauseCache`, `getPauseCache`, `removePauseCache`
  from `store.js`. Drop the pause-cache entry from `pauseCodeCandidates`.
- Remove callers in `core.js` (detectState, resumeSession, paintPausedView
  path), `net.js` (`livePortalState`) and `ui.js` (`paintPausedView`,
  `paintPausedTimeLeft`).
- When the pause probe result is `unknown`, the portal no longer shows a
  cached paused screen. It falls through to the current no-cache behavior
  (login view), without the cache branch.
- Keep `pauseIndexClockExpired` and the per-code index probe: they are not
  the cache.
- `removePauseCache()` call in `removePausedFlag` area: remove the call.
- Optional cleanup: delete old `jfPauseMarker_*` storage keys on boot? Not
  needed; old keys are ignored once the code is gone. Leave them.

### 2. History view UI (keep background history)
- Remove from `portal.html`: `histBtn` button, `view-history` block,
  `rememberPwToggle` checkbox, the `list="voucherHistoryCodes"` attribute on
  `voucherInput`, and `<datalist id="voucherHistoryCodes">`.
- Remove from `store.js`: `showHistoryView`, `closeHistoryView`,
  `paintVoucherHistory`, `paintVoucherAutocomplete` (datalist writer),
  `useHistoryVoucher`, `useHistoryMember`, `setRememberMemberPw`,
  `rememberMemberPw`.
- Remove from `core.js`: history focus trap, `__histOpen` Escape branch,
  `paintVoucherHistory()` calls.
- Remove `closeHistoryView()` calls in `coin.js` and `store.js`.
- Remove `window.__histOpen` check in `status.html` refresh timer.
- Keep: `recordHistoryEntry`, `queueHistoryEntry`, `flushPendingHistory`,
  `pushVoucherHistory`, `pushMemberHistory`, `getVoucherHistory`,
  `pruneVoucherList`/`pruneVoucherStore`, `readJsonList`, `histBlocked`,
  `site-id` gating, `getCachedMemberForm`/`cacheMemberForm`/
  `clearCachedMemberForm`, `prefillMemberFormFromName`,
  `prefillCachedMemberForm`, `resumeMemberFromPauseCode`.
- `pushMemberHistory` keeps storing `name` only (no password) since the
  remember-password option is cut. Existing saved passwords in old history
  entries are scrubbed on boot with the existing scrub logic (keep a small
  `scrubMemberPasswords` call in `pruneVoucherStore`/boot), then the
  remember-password functions are removed.
- Remove history CSS blocks from `portal.css`.

### 3. Free trial
- Remove from `portal.html`: `trialWrap` block (`trialBtn`).
- Remove from `core.js`: `showTrialLogin`, `trialNoExtend`, trial click
  binding, `paintState` trial text and `#extendBtn` hide for `T-` codes,
  the `T-` check in `coin.js` (`callTopupAPI` reuse path), `.trial-toggle`
  from the press-feedback selector.
- Remove from `login.html`: the `$(if trial == 'yes')` script block
  (`trialAllowed`, `trialUrl`).
- Remove from `net.js` (`applySettings`) and `pure.js` (`validateSettings`).
- Remove keys from `settings.json`, `settings.example.json`,
  `settings.schema.json`.
- `juanfi-setup.rsc`: remove `trial` from `login-by`, remove the
  `trial-uptime-limit` / `trial-uptime-reset` lines, and remove the leftover
  trial-user cleanup step. Keep `CleanUsers.rsc` as is (its `T-` guard is
  harmless) — or leave untouched per scope.
- `alogin.html` has no trial-specific code; leave it.
- Remove trial CSS from `portal.css`.

### 4. Convert voucher
- Remove from `portal.html`: `convertWrap` block (`convertToggle`,
  `convertBody`, `convertVoucherCode`, `convertBtn`).
- Remove from `core.js`: the four `convertVoucher.*` keys in `errorCodeMap`,
  `showConvertVoucher`.
- Remove from `net.js` (`applySettings`, activeElement list in live sync).
- Remove from `ui.js`: `toggleConvertBlock`, show/hide line in `applyFlags`,
  `.convertlink` from press-feedback selector.
- Remove from `coin.js`: `convertVoucherAction`, `convertVoucherActionNow`,
  `notifyConvertFail`, and any `convert*` entries in the coin error map use.
- Remove from `pure.js` and settings files.
- Remove convert CSS from `portal.css`.

### 5. Diagnostics
- Remove from `portal.html`: `view-diag` block and `portalVer` footer span
  (debug-only text).
- Remove from `ui.js`: `openDiag`, `closeDiag`, `diagLines`, `paintDiag`,
  `copyDiag`, and the `jfDbg` footer version line in `applyFlags`.
- Remove from `core.js`: `__diag`, `__diagTaps`, the triple-tap binding and
  Escape handler for diagnostics, all `__diag.*` writes.
- Remove `__diag` writes in `rates.js`, `coin.js`, `net.js`.
- `detectState` state override: keep `__allowStateOverride` in sessionStorage;
  drop the `dbg=1` query check.
- Remove diagnostics CSS from `portal.css`.

### 6. Heavy offline lock (keep a simple check)
- Remove from `net.js`: `routerOfflineNotice`, `routerMutationPause`,
  `routerLockControlsIn`, `routerUnlockControls`, `applyRouterOfflineUi`,
  `startRouterControlObserver`, `routerBlockInteraction`,
  `setRouterReachable`, `scheduleRouterProbe`, `routerProbeNow`,
  `startRouterWatch`, plus `ROUTER_PROBE_MS`, `ROUTER_PROBE_RETRY_MS`,
  `ROUTER_CONTROL_SEL`, `ROUTER_CLICKABLE_SEL`.
- Remove the offline banner and locked-control CSS from `portal.css`.
- Keep `routerSiteGuard` (site-id fetch before an action) and the existing
  `routerIsOffline()` / `routerIsBlocked()` call sites. Reduce those two
  functions to a small, timer-free check: before a guarded action,
  `routerSiteGuard` already confirms the router answers with this site's id;
  set a simple in-memory reachable flag from that result and use it only to
  block an action when the last check failed. No background polling, no
  MutationObserver, no click blocking, no banner.
- `portal.html` `doLogin`/`doLoginMember` keep their `routerIsOffline()`
  guard. `core.js` resume/pause and `coin.js` actions keep their guards.
- Remove the `beforeunload` / click-block behavior tied to offline; keep
  `beforeunload` for the coin-slot live flag only.
- `status.html` refresh hook stays.

### 7. Extra live-sync timers (keep a simple refresh on wake)
- Remove from `net.js`: `scheduleLiveSync`, the 12s chain, the 30s
  `__portalSlowTimer`, the 4s initial schedule, and the visibility/focus/
  pageshow/online listener block in `startLiveSync`.
- Keep `liveSyncCheck`, `livePortalState`, `probePauseState`,
  `probeCodePauseMarker`, `pauseProbeRetryWanted`, `liveSyncBlocked`.
- Keep one wake hook only: on `visibilitychange` (when visible), `focus`,
  `pageshow` and `online`, call `liveSyncCheck(true)` once (no delayed
  duplicate call).
- Remove the pause-cache branches inside `livePortalState` and
  `probePauseState`'s unknown branch falls through as in item 1.
- `startLiveSync()` keeps installing just the wake hooks; `bootRest` call
  stays.
- Remove `window.__liveSyncStarted`/`__liveSyncTimer`/`__portalSlowTimer`
  references that are no longer needed; keep `__liveSyncBusy` and
  `__liveSyncReloading` for `liveSyncBlocked`.

## Kept code

- `pure.js` helpers (minus removed setting checks): validation, durations,
  rates parsing, validity parsing, portal HTML detection, seconds formatting.
- `rates.js` cache and loader untouched.
- `store.js`: storage helpers, site-id scoping, active voucher, pause markers,
  member cache, background history, `parsePauseMarker`.
- `net.js`: `vendoUrl`, `routerSiteGuard`, `loadSettings`, `applySettings`,
  `reportSettingsError`, pause probes (minus cache), simple reachability check,
  wake refresh.
- `ui.js`: rendering, countdown, paused view (minus cache), flags/multi-vendo,
  branding, social footer, site/interface tags, toast, sounds/vibration.
- `coin.js`: insert coin, top-up, check coin, use voucher, save/done, cancel,
  forfeit, auto-login after voucher/coin.
- `core.js`: boot, detect state, resumeSession, pause/resume/extend, status
  validity checks, history constants (minus UI).
- Router scripts: `OnLogin.txt`, `OnLogout.txt`, `CleanUsers.rsc` unchanged.

## Settings files

Remove `showTrialLogin`, `trialNoExtend`, `showConvertVoucher` from
`hotspot/settings.json`, `hotspot/settings.example.json`,
`hotspot/settings.schema.json` and `validateSettings`. Old deployed
`settings.json` files that still have them are accepted because unknown keys
are ignored.

## Tests and docs

- `mock-router/unit-test.js` and `mock-router/test.js` must pass unchanged.
- `mock-router/e2e.js` checks the diagnostics sheet and the history view. Those
  checks will fail after the cut. My call: trim only those e2e checks (and the
  history tap-to-login check) so the suite matches the portal; leave the mock
  server, simulator and other suites alone.
- `readme.md`: remove or shorten the sections for the cut features (history
  view, diagnostics, trial, convert voucher, heavy offline lock). Small text
  edits only.
- Bump `?v=` cache tokens with `node tools/deploy.js --stamp-only` after the
  edits.

## Open points for the builder

- Check every `routerIsOffline()` / `routerIsBlocked()` call site after the
  offline layer is reduced, so no action is blocked forever when no probe ran.
- Check every `#histBtn`, `#view-history`, `#view-diag`, `#convertWrap`,
  `#trialWrap`, `#voucherHistoryCodes` reference is gone from JS/HTML/CSS.
- Check `portal.html` inline handlers (`onclick=`) no longer name removed
  functions (`showHistoryView`, `closeDiag`, `toggleConvertBlock`,
  `convertVoucherAction`).
- Check the member pause flow still works without the history view:
  `resumeMemberFromPauseCode`, cached member form, `memberPausePending`.
