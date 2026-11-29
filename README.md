# Spinboard: a table tennis scorer

A scoreboard for table tennis that runs on a TV or laptop beside the table, scored
from the keyboard, a presentation clicker, or any number of paired phones. One
Node process with no dependencies, in an unprivileged container.

Live at <https://lenny.zone/tabletennis/>.

- Games to 11 (two serves each) or 21 (five each), won by two clear points, with
  one serve each from deuce
- Best of 1, 3, 5 or 7. The receiver of one game serves first in the next, and
  players change ends every game and when someone reaches 5 (or 10) in the decider
- The scoreboard shows who is serving and how many serves they have left, plus
  callouts for deuce, game point, match point and changing ends
- Points are entered by side (left or right of the net), so whoever is keeping
  score doesn't have to track which end each player is at
- Undo anything, including the end of a game or match
- End-of-match summary: points won, points won on serve and on return, longest
  run, and a momentum chart of the lead through each game
- History of finished matches, with a page per match
- Coin toss for first serve

## Scoring

**Keyboard** (on the scoreboard):

| Keys | Does |
| --- | --- |
| <kbd>←</kbd> <kbd>A</kbd> <kbd>PgUp</kbd> | Point to the left side |
| <kbd>→</kbd> <kbd>L</kbd> <kbd>PgDn</kbd> | Point to the right side |
| <kbd>1</kbd> <kbd>2</kbd> | Point to player A or B, wherever they are |
| <kbd>Backspace</kbd> <kbd>U</kbd> <kbd>Ctrl/⌘+Z</kbd> | Undo |
| <kbd>Enter</kbd> <kbd>Space</kbd> | Start the next game |
| <kbd>R</kbd> | Rematch, once the match is over |
| <kbd>S</kbd> | Swap which side each player is shown on |
| <kbd>N</kbd> / <kbd>P</kbd> / <kbd>F</kbd> / <kbd>?</kbd> | New match / pair a phone / full screen / keys |

Presentation clickers send PgUp and PgDn, so a cheap clicker is a two-button
remote. Clicking or tapping either half of the table on the scoreboard scores for
that side too.

**Phones**: press **Pair phone** on the scoreboard and scan the QR code, or open
the app on the phone, choose **Be the remote**, and type the 4-character table
code. The phone shows two big pads laid out like the table, plus undo and next
game. **⇄ Other end** mirrors the pads for someone standing at the far end.

- The server keeps the match and checks every command against the rules, then
  streams the result to the scoreboard and every phone over server-sent events.
- Each command carries the revision it was made against. If two phones score the
  same rally at once, only the first counts and the other buzzes to say so.
- A reload of any page, or a server restart, picks up where it left off.
- **Disconnect phones** in the pairing sheet gives the table a new phone key, so
  anyone holding the old link is out.
- The QR link carries the phone key after `#`, so it never reaches server logs.
- Over HTTPS, the scoreboard and phones keep their screens awake.

## Run it

```sh
docker compose up -d --build
```

Open <http://127.0.0.1:8080>. To use a different port or reach it from the LAN
without a proxy, copy `.env.example` to `.env` and edit it.

Without Docker you need Node 22.13 or later, and nothing to install:

```sh
npm start
npm test
```

Data goes in `data/`, or wherever `DATA_DIR` points. Back it up with
`node server/cli.js backup` (in Docker, prefix `docker compose exec -T tabletennis-scorer`).

## Behind a reverse proxy

Every path in the page is relative, including the API, so the app works under a
subpath with no rewriting. See [`deploy/nginx.conf`](deploy/nginx.conf) for the
`/tabletennis/` setup. The redirect from `/tabletennis` to `/tabletennis/`
matters, since without the trailing slash the browser resolves `api/` against the
parent path. The live stream sends a heartbeat every 25 seconds and turns off
proxy buffering itself with `X-Accel-Buffering: no`.

## CI and deploys

[GitHub Actions](.github/workflows/ci.yml) runs the tests, builds the image, and
checks that the container answers `/healthz`. On the server,
[`deploy/webhook.py`](deploy/webhook.py) listens for GitHub's `workflow_run`
event. When CI passes on a push to `main`, it backs up the database, fast-forwards
`/opt/tabletennis-scorer` to the commit CI tested, and runs
`docker compose up -d --build`, then waits for the health check. A failed build
never deploys.

## Layout

| Path | What it is |
| --- | --- |
| `public/js/scoring.js` | The rules: replays a match log into scores, server, ends and stats. Shared by browser and server |
| `public/js/board.js` | Scoreboard, keyboard, new-match and pairing sheets |
| `public/js/remote.js` | The phone remote |
| `public/js/api.js` | API calls and the live link to a table |
| `public/js/summary.js`, `public/js/history.js` | Match summary and momentum chart; history pages |
| `public/js/qr.js` | QR encoder for the pairing link, from [darts-scorer](https://github.com/lennyitb/darts-scorer) |
| `server/index.js` | HTTP server: static files, JSON API, `/healthz` |
| `server/tables.js` | Tables, commands, live streams, and recording finished matches |
| `server/db.js`, `server/cli.js` | SQLite schema; backup command |
| `deploy/` | Webhook listener, its systemd unit, and the nginx snippet |
| `test/` | `npm test`, using Node's built-in test runner |

## License

[MIT](LICENSE)
