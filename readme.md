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
| `hotspot/settings.schema.json` | Shape of `settings.json`, for editors and review |
| `hotspot/assets/` | Images, CSS, and static resources |
| `juanfi-setup.rsc` | RouterOS script: config backup, NTP, timezone, login-by/trial, timeouts, shared-users, trial-user cleanup, FastTrack and site-id |
| `OnLogin.txt` / `OnLogout.txt` | Scripts to paste into the hotspot profile as on-login / on-logout |
| `mock-router/` | Local fake hotspot for testing the portal in a browser (never uploaded) |
| `tools/deploy.js` | Stamps `?v=` cache tokens and uploads `hotspot/` to a router |

## Quick Setup

1. Clone or download this repository.
2. Upload the contents of `hotspot/` to your MikroTik hotspot HTML directory.
3. Run/import `juanfi-setup.rsc` to apply the required settings. The first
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

> ⚠️ Make sure your MikroTik user has full admin access for JuanFi e-loading to work properly.

## Session files

`data/<mac>.txt` holds `code#valid-until` and is what RESUME and the validity
line read. It and the validity scheduler back each other up:

| missing piece | what the next login does |
|---|---|
| the file | rebuilds it from the scheduler's `next-run`, adding no time |
| the scheduler | sets a one-shot scheduler on the date the file names, so the session still ends when it was sold to end |
| both | writes `code#none` and creates nothing |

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

## Taking a voucher over

A new login always wins. `juanfi-setup.rsc` raises `shared-users` to 2 on the
hotspot user profiles (RouterOS would otherwise refuse the second login before
the script runs), and `OnLogin.txt` removes the older active session and its
cookie for the same code. Moving to another AP with the same code drops the old
device instead of answering "voucher in use", and the old device cannot
auto-login itself back from its cookie.

PAUSE has no screen of its own. It ends the router session and opens the login
page with the code back in the voucher box and a one-time toast asking for
CONNECT again. The pause marker stays set until a login reaches the status page,
so the login page never auto-connects a session the customer deliberately
stopped; a later reload puts the code back without repeating the toast.

Member logins are kept apart from vouchers. The member form records the account
name it submitted, so the status page does not adopt it as the phone's voucher:
the voucher box, the voucher history and the stored active voucher only ever
hold codes the vendo generated, and a member who logs out does not come back to
their username sitting in the voucher field.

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
