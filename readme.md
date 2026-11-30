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
| `juanfi-setup.rsc` | RouterOS script for NTP, timezone, login-by/trial, timeouts, FastTrack and site-id |
| `OnLogin.txt` / `OnLogout.txt` | Scripts to paste into the hotspot profile as on-login / on-logout |
| `mock-router/` | Local fake hotspot for testing the portal in a browser (never uploaded) |
| `tools/deploy.js` | Stamps `?v=` cache tokens and uploads `hotspot/` to a router |

## Quick Setup

1. Clone or download this repository.
2. Upload the contents of `hotspot/` to your MikroTik hotspot HTML directory.
3. Run/import `juanfi-setup.rsc` to apply the required settings.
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
line read. If it is deleted by accident:

- the status page falls back to the router's remaining session time instead of
  showing a dash (and says `No expiry` for an unlimited session), persisting
  that answer for the next reload;
- the next login rebuilds the file from the user's scheduler `next-run` without
  adding time, so the scheduler and the portal agree again.

## Testing without a router

`mock-router/` serves `hotspot/` and answers the hotspot and vendo endpoints
locally, so the portal can be opened and clicked through in a browser:

```bash
node mock-router/server.js
# http://127.0.0.1:8080/       login page
# http://127.0.0.1:8080/mock   insert coins, mint codes, reset

node mock-router/test.js      # 49 checks: login, session file, coins, expiry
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
