# mock-router

A local stand-in for the MikroTik hotspot (plus the JuanFi vendo) so the portal
in `../hotspot` can be run and clicked through in a normal browser. Nothing here
talks to a real router, and this folder is **not** uploaded to one.

```bash
node mock-router/server.js
# then open http://127.0.0.1:8080/        the login page
#            http://127.0.0.1:8080/mock    coin / code / reset buttons
```

No dependencies and no build step — plain Node (18+).

## What it answers

| Route | Behaviour |
|---|---|
| `/login` | `hotspot/login.html` with RouterOS variables filled in; logged-in clients are redirected to `/status` |
| `POST /login`, `/portal/done` | creates the session, writes `mock-router/data/<mac>.txt` as `code#nov/29 23:41:07`, redirects to `/status` |
| `/status` | `hotspot/status.html` when the session is alive, the login page when it is not (that page carries the marker the portal looks for) |
| `/logout`, `/portal/logout` | drops the session, keeps the session file (that is what RESUME reads) |
| `/data/<mac>.txt` | the session file, deleted when the session expires |
| `/data/site-id.txt` | the site id from `state.json` |
| `/settings.json` | the real file from `hotspot/`, with every `vendoIp` pointed at this server so the vendo calls reach it |
| `/getRates` `/topUp` `/checkCoin` `/useVoucher` `/convertVoucher` `/cancelTopUp` | a fake vendo: coins are inserted from the `/mock` page, time is added to a code when the portal confirms the purchase |

Static files (`portal.html`, `assets/`, `api.json`, `favicon.ico`, ...) are
served straight out of `hotspot/`, so edits show up on reload.

## Controls

- `POST /mock/insertcoin?value=5` — drop a coin into the open slot.
- `GET /mock/voucher?minutes=60` — mint a code with that much validity.
- `POST /mock/logout` — end this browser's session.
- `POST /mock/reset` — wipe sessions, codes and `data/`.
- `GET /mock/state` — codes, slot, sessions and remaining seconds as JSON.

The `/mock` page has buttons for all of these.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | listen port |
| `HOST` | `127.0.0.1` | bind address (use `0.0.0.0` to test from a phone on the LAN) |
| `MOCK_AUTO_USER` | `1` | `0` makes unknown codes fail like a real hotspot |
| `MOCK_MINUTES` | `60` | validity given to auto-created codes |
| `MOCK_VENDO` | `1` | `0` leaves `settings.json` vendo IPs alone (then the coin flow needs a real ESP) |

## What this cannot tell you

It is a browser-side stand-in, not RouterOS. It cannot prove that `OnLogin.txt`
/ `OnLogout.txt` run, that the scheduler removes a session, that `html-directory`
is correct, or that a real vendo accepts the payloads. Those still need a router.

## Useful checks

- **Pause / RESUME:** log in, tap PAUSE, reload — the paused view must stay;
  RESUME has to reach the router and land back on the status page. The session
  file stays in `mock-router/data/` the whole time.
- **Failed login:** `/login?error=invalid+username+or+password` puts an error on
  the page, which is what the portal's error classifier reads.
- **Voucher space:** buy coins for a code that already exists and check
  `/mock/state` — the code count must not grow.
