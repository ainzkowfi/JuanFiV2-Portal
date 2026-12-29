# JuanFiV2-Portal

A customizable captive portal for **MikroTik Hotspot** integrated with **JuanFi**.

This repo contains the HTML pages, scripts, and configuration files needed to replace the default MikroTik hotspot portal with a JuanFi-ready portal.

## Features

- Custom hotspot pages: `login.html`, `alogin.html`, `rlogin.html`, `logout.html`, `status.html`, `redirect.html`, `error.html`
- JuanFi setup script: `juanfi-setup.rsc`
- Login/logout event scripts: `OnLogin.txt`, `OnLogout.txt`
- Config files: `api.json`, `settings.json`
- Assets and favicon for a branded portal

## Files

| File / Folder | Purpose |
|---|---|
| `hotspot/` | Everything that goes into the MikroTik hotspot HTML folder |
| `hotspot/*.html` | Hotspot portal pages served by MikroTik |
| `hotspot/api.json` / `hotspot/settings.json` | Portal configuration |
| `hotspot/settings.example.json` | Template showing every `settings.json` key |
| `hotspot/settings.schema.json` | Shape of `settings.json`, for editors and review |
| `hotspot/assets/js/pure.js` | Parsing/validation helpers with no browser dependencies (unit tested) |
| `hotspot/assets/js/rates.js` | Rates table, cache and loader |
| `hotspot/assets/js/core.js` | Portal logic (boot, session, coin flow, history) |
| `hotspot/assets/` | Images, CSS, and static resources |
| `juanfi-setup.rsc` | RouterOS script: config backup, NTP, timezone, login-by/trial, timeouts, trial-user cleanup, FastTrack, vendo reachability and site-id |
| `OnLogin.txt` / `OnLogout.txt` | Scripts to paste into the hotspot profile as on-login / on-logout |
| `CleanUsers.rsc` | Manual, dry-run-by-default cleaner for hotspot users with no time left |
| `mock-router/` | Local fake hotspot for testing the portal in a browser (never uploaded) |
| `mock-router/test.js` | HTTP-level regression suite against the mock hotspot |
| `mock-router/unit-test.js` | Unit tests for `hotspot/assets/js/pure.js` |
| `mock-router/e2e.js` | Browser end-to-end suite (headless Edge/Chrome over DevTools, no npm deps) |
| `tools/deploy.js` | Checks the file set, stamps `?v=` cache tokens and uploads `hotspot/` to a router |

## Quick Setup

1. Clone or download this repository.
2. Upload the contents of `hotspot/` to your MikroTik hotspot HTML directory.
3. Run/import `juanfi-setup.rsc` to apply the required settings (set the
   `VENDO` address at the top if your vendo is not `10.0.0.254`). The first
   thing it does is `/export file=jf-backup-before-setup`, so a wrong import can
   be undone with `/import jf-backup-before-setup.rsc` (passwords are masked in
   an export, so keep the admin password somewhere else too).
4. Paste the contents of `OnLogin.txt` into the hotspot profile's `on-login` and `OnLogout.txt` into its `on-logout` (Winbox: IP → Hotspot → Server Profiles → `hsprof1`).
5. Set your hotspot to use the custom HTML directory.
6. Connect to your hotspot SSID and test the portal.

### Deploying with `tools/deploy.js`

The portal caches its files on the phone, so every `?v=` token has to change when
the file it points at changes. The script sets each token to a hash of that file
(the shells and `boot.js` can no longer disagree), then uploads the folder:

```bash
node tools/deploy.js admin@192.168.88.1            # upload to hotspot/
node tools/deploy.js admin@192.168.88.1 flash/hotspot
node tools/deploy.js admin@192.168.88.1 --stamp-only  # tokens only, no upload
node tools/deploy.js admin@192.168.88.1 --dry-run     # show the scp command
```

Commit the new tokens afterwards so the repo matches what the router serves.

Before stamping, the script gates the file set: every portal script must pass
`node --check` and every settings JSON must parse, or the deploy aborts. It
also never uploads `data/`, `settings.example.json`, `settings.schema.json` or
a legacy `settings.local.json`.

### Settings

`settings.json` is the config the portal reads at boot (see `settings.example.json`
for every key). Deploy uploads `hotspot/settings.json` to the router, so edit
that file in the repo and deploy; editing `settings.json` on the router itself
will be overwritten by the next deploy.

There is no per-installation override file: an earlier `settings.local.json`
lookup was dropped because that file does not exist in real deployments, so
every boot paid a 404 round trip for it. Existing `settings.local.json` files
are ignored and never uploaded; move any values into `hotspot/settings.json`.

> ⚠️ Make sure your MikroTik user has full admin access for JuanFi e-loading to work properly.

## Testing

```bash
node mock-router/test.js        # HTTP-level regression (login, session files, coin flow…)
node mock-router/unit-test.js   # unit tests for the pure helpers
node mock-router/e2e.js         # browser end-to-end (needs Edge or Chrome; set CHROME_PATH if not found)
```

The e2e suite drives a headless browser over the DevTools protocol using
Node's built-in WebSocket (Node 22+), so there is nothing to `npm install`.
It covers boot reveal vs rates paint, the rates cache, the single-reload
wrong-code path, member typing not being hijacked by the voucher auto-login,
button press feedback, the diagnostics sheet and the unified history view.

## Session files

`data/<mac>.txt` holds `code#valid-until` and is what RESUME and the validity
line read. It and the validity scheduler back each other up:

| missing piece | what the next login does |
|---|---|
| the file | rebuilds it from the scheduler's `next-run`, adding no time |
| the scheduler | sets a one-shot scheduler on the date the file names, so the session still ends when it was sold to end |
| both | writes `code#none` and creates nothing |

An unlimited account (`limit-uptime=0s`) also gets `code#none` and no
scheduler on its first login. That file is what lets `OnLogout.txt` write
`code#paused#none` on PAUSE, so the paused screen works for unlimited accounts
too and shows **No expiry**.

Time is only credited from a live sale comment (the vendo writes one on a
purchase or extension), never from `limit-uptime`. `limit-uptime` is used only
as a yes/no gate, so no expiry is ever built from the time left on the user, and
deleting a record cannot restart a countdown or hand out free time.

A missing file never shows as a dash either: the status page falls back to the
router's remaining session time (and says `No expiry` for an unlimited
session), persisting that answer for the next reload.

The hotspot serves every file in the html directory to any connected device,
logged in or not, so `/data/<mac>.txt` is readable pre-login: a phone can fetch
a neighbour's record. There is no way to close that from the portal -- the
portal itself has to read the file before the customer is online, and the file
name has to be derivable from the phone's own MAC. What it exposes is therefore
kept to what the customer already holds: with `macAsVoucherCode` the code *is*
the MAC, and the expiry is the same number the status page shows them. A site
that hands out random codes should not rely on this folder staying secret;
treat a code in `data/` as known to anyone on the Wi-Fi.

> The file and scheduler rules live in `OnLogin.txt`, so the updated file has to
> be pasted into the hotspot profile again — `juanfi-setup.rsc` does not
> overwrite it.

## Manual user cleaner

`CleanUsers.rsc` is a separate, manually run script. It is not installed by
`juanfi-setup.rsc` and is never called by login, logout, or a scheduler.

It starts with `APPLY false`. The first `/import CleanUsers.rsc` run only
lists candidates and prints a summary; nothing is deleted. Upload the file
with `APPLY true` to remove the listed users. Each run is capped by
`MAX_DELETE 100` so one run cannot remove a large batch by mistake.

A user is deleted only when all of these are true:

- local, enabled, non-dynamic user; not `default` and not a `T-` trial user
- `limit-uptime` is greater than `0s`
- used `uptime` is at least `limit-uptime` (no time left)
- no active `/ip hotspot active` session
- no `/system scheduler` with the user's name
- comment is empty (an unread sale comment protects an unused voucher)
- no `data/*.txt` file starts with `<name>#` (protects a paused or valid code)

The script removes only the matching `/ip hotspot user` row. It never removes
sessions, cookies, schedulers, data files, profiles, or settings. It rechecks
the user right before delete, in case the user logs in or gets a new sale
mid-run. Results use the message prefix `juanfi-clean`; view them with
`/log print where message~"juanfi-clean"`.

Run `:do { /export file=jf-backup-before-clean } on-error={}` before applying.
RouterOS masks passwords in the export, so keep voucher codes elsewhere too.
Check `/ip hotspot user print count-only` after the run.

## One device per code

`shared-users` is left at the stock value of 1 and no take-over happens: a code
that is already online is refused on a second device, and the portal reports
that as in use ("pause it there or wait 30s") instead of logging in and
splitting the remaining time across two phones. PAUSE on the status page ends
the session, so the code is free for the next device.

PAUSE ends the router session and freezes the time left. RouterOS reports a
customer logout with `$cause = "user request"` (`OnLogout.txt` also accepts
the older `"user logout"` spelling). `OnLogout.txt` writes the same pause
marker when RouterOS logs the phone out with cause `"idle timeout"` or
`"keepalive timeout"`, so a hotspot profile that uses those timeouts pauses
the code automatically instead of losing time. Other causes (such as
`"session timeout"` or `"admin reset"`) do not pause. `OnLogout.txt` finds the
record whose content starts with `<code>#`, works out the seconds between now
and the validity scheduler's next-run, removes that scheduler, and rewrites
the record to `<code>#paused#<seconds>` (or `<code>#paused#none` for an
unlimited account). The code cannot expire while it is paused, and the paused
screen shows the frozen time left without ticking. `OnLogout.txt` also writes
`data/paused-<code>.txt` (index file). The browser reads that file by the
stored voucher code, so the paused screen shows on every access point even when
the phone gets a new MAC on each AP. Any browser on that phone then opens the
paused screen from that marker, even days later. RESUME logs in with the stored
code and `OnLogin.txt` rebuilds the scheduler for the frozen seconds starting
now, so the time spent paused is not lost. `OnLogin.txt` scans every data file
for this code's marker, so a resume on another access point (new MAC) still
works; it creates the new MAC's data file, points the scheduler cleanup event
at it, and removes the old MAC's record and the per-code index file after the
new one is written. The old access point then no longer shows a stale paused
screen. A marker from an older script that holds an absolute valid-until date
still works: it counts down to that date and the scheduler is left in place.
EXTEND also works from a live session: the portal logs out, the logout pauses
the code, and the next login adds the extension sale time to the frozen time
left. The new expiry is the time left before the extension plus the bought
time.

An open portal page also checks the router state again every few seconds and
when the page wakes up (tab focus, page show or network back). If the state
changed in another tab, browser or access point, the page reloads into the
current view. A failed RESUME now shows the login error (for example "In use")
instead of hiding it behind the paused screen.

The portal also checks the router every few seconds with `/ping.txt` (a tiny marker file) and falls back to fetching its own `/portal.html` when the marker is missing. It checks that the answer is this portal, not a random page.
If the phone is on another Wi-Fi, a cached portal page shows a "Not connected
to the hotspot Wi-Fi" banner and disables all of its buttons and inputs. It
unlocks by itself when the router answers again.

Member logins are kept apart from vouchers. The member form records the account
name it submitted, so the status page does not adopt it as the phone's voucher:
the voucher box and the stored active voucher only ever hold codes the vendo
generated, and a member who logs out does not come back to their username
sitting in the voucher field.

Login history is one list for both: successful member logins are recorded as
tagged entries (with a MEMBER badge) and tapping one fills the member form
instead of the voucher box. Tapping a voucher code in the history fills the
voucher box and submits it to log in. The last successful member login
(username and password) is cached in the browser's local storage for 90 days
so the member form prefills on the login page, including after a pause or
closing the tab; the open tab also keeps it in `sessionStorage` for the pause
handoff. Ticking **Remember member passwords** in the history view additionally
saves passwords in the device login history, under the same 90-day prune as
voucher codes (off by default; turning it off scrubs the saved history
passwords).

Wi-Fi rates are cached (stale-while-revalidate): every load still asks the
vendo, but the cached table paints instantly, and the screen only repaints
when the fetched rates actually changed.

Support diagnostics: tap the footer version/copyright three times to see
boot timings, the last rates result, site-id scope, session facts and the last
error, with a COPY button.

## The vendo and the login page

The rate list is read by the customer's phone straight from the vendo
(`http://<vendo-ip>/getRates`), and that happens **before** the phone logs in.
A hotspot intercepts web requests from a phone that is not logged in and
answers with the login page, so without an exception the request comes back as
the portal: the rates never render, and typing the vendo's address in the same
browser looks like the vendo is unreachable.

That is why a vendo can look fine from a logged-in device or from a phone on
mobile data and dead on the login page or with the internet down -- when the
WAN is out every phone is back in the not-logged-in state. Nothing in this
portal needs the internet: every request goes to the router's own address or
to the vendo's local IP. The exception lives on the router:

```
/ip hotspot walled-garden ip add action=accept dst-address=10.0.0.254 comment=vendo
/ip hotspot ip-binding add address=10.0.0.254 type=bypassed comment=vendo
/ip firewall filter add chain=input action=accept src-address=10.0.0.254 place-before=0 comment=vendo
```

`juanfi-setup.rsc` adds these three, using the `VENDO` local at the top of the
script (default `10.0.0.254`). Change it if the vendo has another static
address, and run the script once per vendo on a multi-vendo site. To check from
a phone that is not logged in, open `http://10.0.0.254/getRates` -- it has to
answer with the rate lines (`name#price#minutes#validity`), not with the portal.

## Testing without a router

`mock-router/` serves `hotspot/` and answers the hotspot and vendo endpoints
locally, so the portal can be opened and clicked through in a browser:

```bash
node mock-router/server.js
# http://127.0.0.1:8080/       login page
# http://127.0.0.1:8080/mock   insert coins, mint codes, reset

node mock-router/test.js      # 80 checks: login, session file, coins, expiry
```

It is a browser stand-in only — it does not run RouterOS, the event scripts or
a real vendo. `mock-router/routeros-sim.js` models the voucher rules from
`OnLogin.txt` / `OnLogout.txt` so the tests can check them without a router.
See `mock-router/README.md` for what it does and does not cover.

## Related

- [JuanFi Official Site](https://juanfi.juansystems.com/)
- [JuanFi on GitHub](https://github.com/ivanalayan15/JuanFi)

## License

No license is specified in this repository. Please contact the repo owner for usage terms.
