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

## Regression tests

```bash
node mock-router/test.js
```

Starts the server on a throwaway port and state directory, then checks the
flows the recent fixes touched: CHAP and PAP login, the session file, reusing
a code, the coin flow, voucher conversion, the no-expiry `#none` file, expiry
and the settings/site-id responses. It also unit-tests
`routeros-sim.js`. Exits non-zero on the first failure, so it can run in CI
without installing anything.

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
- `GET /mock/voucher?minutes=60&usrTime=0` — a code that gets a `#none` file.
- `POST /mock/logout` — end this browser's session (the file stays).
- `POST /mock/deletefile` — delete `data/<mac>.txt`, keeping the scheduler.
- `POST /mock/deletescheduler?user=CODE` — delete a validity scheduler, keeping
  the session file (the next login must rebuild it from the record).
- `POST /mock/expire` — run the router timeout now, dropping session and file.
- `GET /mock/session` — session, scheduler and session-file text as JSON.
- `POST /mock/reset` — wipe sessions, schedulers, codes and `data/`.
- `GET /mock/state` — codes, schedulers, slot and sessions as JSON.
- `POST /mock/comment?user=CODE&comment=25m%235%231%23MOCK` — set a code's
  sale comment. Use it to model an extension purchase.

The `/mock` page has buttons for all of these.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | listen port |
| `HOST` | `127.0.0.1` | bind address (use `0.0.0.0` to test from a phone on the LAN) |
| `MOCK_AUTO_USER` | `1` | `0` makes unknown codes fail like a real hotspot |
| `MOCK_MINUTES` | `60` | validity given to auto-created codes |
| `MOCK_VENDO` | `1` | `0` leaves `settings.json` vendo IPs alone (then the coin flow needs a real ESP) |
| `MOCK_DIR` | `mock-router/` | where `state.json` and `data/` live (tests use a temp dir) |

## What this cannot tell you

It is a browser-side stand-in, not RouterOS. It cannot prove that `OnLogin.txt`
/ `OnLogout.txt` actually run, that RouterOS creates the scheduler, that
`html-directory` is correct, or that a real vendo accepts the payloads. Those
still need a router.

What it does now model is their decision table: `routeros-sim.js` turns the
script branches into a pure function, and the server runs every login through
it, so a session file here is the text the pasted script would write. The
scheduler and `#none` behaviour are simulated, not executed. Logins consume the
sale comment the way `OnLogin.txt` does, so the mock deletes its way into the
same states the router can:

- file gone, scheduler there → rebuilt from `next-run`;
- scheduler gone, file there → rebuilt from the file's date;
- both gone → `code#none`, no scheduler, no countdown restarted.

## Useful checks

- **Pause / RESUME:** log in, tap PAUSE — `mock-router/data/<mac>.txt` becomes
  `code#paused#<seconds>` (the time left, frozen) and the scheduler is removed.
  Reloading (from any browser on that MAC) must show the paused screen with the
  code and the frozen time left. RESUME has to reach the router and land on the
  status page; `OnLogin` rebuilds the scheduler for those seconds starting now
  and writes the normal `code#<valid-until>` record back. The voucher does not
  expire while paused.
- **New login wins:** log in, then log in with the same code after deleting the
  `jf_mac` cookie — `/mock/state` must list only the newest session.
- **Failed login:** `/login?error=invalid+username+or+password` puts an error on
  the page, which is what the portal's error classifier reads.
- **Voucher space:** buy coins for a code that already exists and check
  `/mock/state` — the code count must not grow.
