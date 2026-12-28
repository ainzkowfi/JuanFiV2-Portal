# Plan: lower RouterOS script CPU cost

## Goal

Cut the CPU and flash cost of the RouterOS scripts on the router (hAP lite, RouterOS v6).

Scope:
- `OnLogin.txt`
- `OnLogout.txt`
- `juanfi-setup.rsc` (site-id scheduler)
- `CleanUsers.rsc` (manual, low priority)

Status: plan only. No script is changed yet.

## What costs CPU

On a hAP lite, script CPU is mostly spent on:
- `/file find` and `/file get ... contents` — linear scan of files and flash reads.
- `/system scheduler find name=...` — linear scan of all schedulers.
- Polling loops (`:delay 1s` inside `:while`).

The cost grows with the number of data files and vouchers. It repeats on every login and logout.

## Findings

### 1. OnLogin scans the whole data folder on every login
- `OnLogin.txt:85` reads every file under `data/` to find `code#paused#`.
- `OnLogin.txt:204` reads every file again to find stale records for the same code. It runs on the normal login path (`$jfCurOk`, `OnLogin.txt:194`).
- Result: two full folder scans and many file reads per login.

### 2. Scheduler lookup repeats 7 times per login
- `OnLogin.txt:23, 60, 102, 125, 135, 152, 179` each call `/system scheduler find name=$user`.
- The result from line 23 (`$iUserReg`) is not reused.

### 3. OnLogout scans the whole data folder on every pause/logout/timeout
- `OnLogout.txt:23` loops over `data/` and reads every file (`:29`) to find one starting with `$user#`.
- Idle and keepalive timeouts also trigger this.
- RouterOS on-logout provides `$"mac-address"`, so the script can target `data/<mac>.txt` directly.

### 4. Fixed 1s delay and long polling on file creation
- `OnLogin.txt:69` waits 1s unconditionally after `/file print`, then polls up to 10x1s (`:70`).
- `OnLogin.txt:68` calls `/file print` even when the file already exists.
- `OnLogout.txt:47` polls up to 10x1s for `paused-<code>.txt`.
- `OnLogin.txt:58, 64, 100, 140, 144, 146, 183, 187, 188` and `OnLogout.txt:47` use 1s steps.

### 5. Site-id scheduler runs every 5 minutes and does discovery first
- `juanfi-setup.rsc:232` runs `juanfi-site-id` every 5m. The script first loops all hotspot profiles and runs `/file find <dir>/portal.html` per profile (`juanfi-setup.rsc:198`), then checks the file. It does this even when the file exists.
- `juanfi-setup.rsc:231` adds a "boot" scheduler, while line 232 already has `start-time=startup`. The script runs twice at boot.

### 6. Unneeded flash writes
- OnLogin rewrites the data file even when the text is unchanged.
- OnLogout rewrites the paused file and the index file even when they are already correct.
- OnLogin paused resume resets the scheduler `on-event` every time (`OnLogin.txt:128`).

### 7. Logging on every event
- `OnLogin.txt:72` logs one `info` line per new/extension login.
- OnLogout logs 2-3 `info` lines per pause.
- On a disk-logging router, each line is a flash write.

### 8. CleanUsers.rsc (manual only)
- Scans all files once and does active/scheduler/find checks per candidate user.
- Not scheduled, so it adds no steady CPU. Low priority.

## Planned changes (ranked by expected win)

1. **Use the `paused-<code>.txt` index directly in OnLogin.**
   - OnLogout already writes `data/paused-<user>.txt`.
   - Check that one file and read only it.
   - Remove the `OnLogin.txt:85` full scan.
   - Keep a fallback scan only when the index file is missing.

2. **Gate the stale-record cleanup on an actual pause resume.**
   - Wrap the `OnLogin.txt:204` loop in `:if ($jfPaused) do={ ... }`.
   - Removes the second full scan from every normal login.

3. **In OnLogout, target the MAC file directly.**
   - Build `macNoColon` from `$"mac-address"` (same loop as OnLogin).
   - Rewrite `data/<mac>.txt` directly.
   - Keep the old scan as a fallback when that file does not start with `$user#`.

4. **Reuse one scheduler lookup.**
   - Store `/system scheduler find name=$user` once in a local.
   - Reuse `$iUserReg`.
   - Re-find only after an add or rebuild.

5. **Shorten the wait loops.**
   - Use `:delay 100ms` or `200ms` and break when the file appears.
   - Replace the fixed 1s delay at `OnLogin.txt:69` with a short poll.
   - Check the file exists before `/file print` at `OnLogin.txt:68`.

6. **Write only when the value changes.**
   - Compare current contents before `/file set`.
   - Same for `paused-<user>.txt` and the scheduler `on-event`.

7. **Make the site-id keeper cheap.**
   - Remove `juanfi-site-id-boot`.
   - Check `hotspot/data/site-id.txt` and `flash/hotspot/data/site-id.txt` first. Exit if present and non-empty.
   - Run the profile loop only when the file is missing.
   - Consider a 1h interval instead of 5m.

8. **Lower normal-success log level.**
   - Drop the every-login `:log info` and success info lines on pause, or move them to `debug`.
   - Keep warnings and errors.

## Tests to update

- `mock-router/routeros-sim.js` models `OnLogin.txt` and `OnLogout.txt` decisions. Keep it in step.
- `mock-router/test.js` and `mock-router/unit-test.js` must still pass.
- Add cases for: index-based pause lookup, stale cleanup only on resume, direct MAC file target.

## Risks

- Finding 3 relies on `$"mac-address"` being present on the RouterOS version (v6 hAP lite). Keep the old scan as a fallback.
- Shorter delays need a bounded retry count so a slow flash cannot loop forever.
- No real router is available in this environment. These changes must be checked on a router.
