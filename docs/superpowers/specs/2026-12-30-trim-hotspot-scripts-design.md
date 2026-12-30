# Trim hotspot scripts — design

Date: 2026-12-30
Approach chosen: **safe trim** on `OnLogin.txt`, `OnLogout.txt`, `juanfi-setup.rsc`
and `CleanUsers.rsc`. No rewrite of the pause, extension, frozen marker or date
logic.

## Intent

Cut repeated code and dead weight from the RouterOS scripts without losing
the working pause, resume, extension and heal behavior.

## Goals

- One shared helper in `OnLogin.txt` for "make sure the data folder and this
  file exist", instead of four copied wait loops.
- Remove the full `data/` stale-record scan from every normal login. Do that
  cleanup only on a pause resume (when old AP records for the code exist).
- Remove the `T-` trial guard from `CleanUsers.rsc`.
- Shorten the site-id scheduler source in `juanfi-setup.rsc` by dropping the
  profile loop fallback.
- Keep `mock-router/routeros-sim.js` and `mock-router/test.js` in step.

## Non-goals

- No change to `OnLogout.txt` behavior or date math.
- No change to frozen pause markers (`code#paused#<seconds>`), extension time,
  heal-from-scheduler, rebuild-from-record, or the `session timeout` nudge.
- No change to the legacy absolute-date pause marker support in `OnLogin.txt`.
- No change to the portal files or `tools/deploy.js`.

## Decisions

- `OnLogin.txt`:
  - Add local function `jfMakeFile` (argument: file path). It creates the
    `data` folder if missing (`.keep` + wait), then creates the file if
    missing (`/file print` + wait). All four copy blocks call it.
  - Move the stale-record cleanup scan into the paused-resume branch, before
    removing `paused-<code>.txt`. The normal login branch no longer scans
    `data/`.
  - Pause lookup order: `paused-<code>.txt`, then this MAC's file. The
    fallback scan of `data/` is removed: a legacy marker on another MAC is not
    scanned, and the index file covers cross-AP resume.
  - Read this MAC's data file once and reuse the text for the ownership check,
    the same-MAC pause check and the rewrite checks.
- `CleanUsers.rsc`: drop the `T-` name guard only.
- `juanfi-setup.rsc`: remove the `:foreach p in=[/ip hotspot profile find]`
  loop in the site-id keeper script. It still checks `hsprof1` html-directory,
  then `flash/hotspot` and `hotspot`.
- Simulator: `removeFiles` for stale records/index is emitted only on the
  paused-resume paths, matching the script. Non-paused login returns none.
  Add a check that normal login does not remove another MAC's file.

## Constraints

- RouterOS v6 (hAP lite) syntax. No real router in this VM, so the user
  retests on the router.
- `node mock-router/unit-test.js` and `node mock-router/test.js` must pass.

## Reviewer focus

- Extension after pause still adds bought time to frozen seconds.
- Resume on another AP removes the old MAC record and the index file.
- Normal purchase login writes no change to other MAC files.
- CleanUsers still protects paused/valid codes, active users and schedulers.
