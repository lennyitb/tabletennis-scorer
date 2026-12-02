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
- Each half of the table is one big split-flap panel, split along the centre
  line: every point flips the number like an old station flipboard, and a reset
  rattles through the numbers in between
- Runs heat up: from 3 points in a row the number starts to glow and gets hotter
  with each point. From 6 in a row the digits themselves burn, molten and
  flickering, with flames peeling off them and the panel smouldering red; from 8
  they throb. It all goes out as soon as the other player wins a point
- Undo anything, including the end of a game or match
- End-of-match summary: points won, points won on serve and on return, longest
  run, and a momentum chart of the lead through each game
- History of finished matches, with a page per match
- Coin toss for first serve, and switching who serves before the first point of
  any game: tap **⇄ Serve first** on the other half, press <kbd>V</kbd>, or use
  **Switch server** on a phone. The next game's first server follows on from it
- The mid-game change of ends in the last game (at 5, or 10 in a game to 21) can
  be turned off in New match. Ends still change between games
- Two or five serves per turn, whatever the game length (defaults: 2 to 11, 5 to 21)
- Optional **redemption mode** (house rules): the first time a player would win
  a game, with at least 21 (or 11) and a two-point lead, it isn't over yet. The
  other player gets a redemption run in sudden death, serving every point, and
  has to win every point until the scores are level. Drop one and the leader takes the game. Draw level
  and play carries on as deuce: whoever gets two points clear wins. One run per
  game. Ranked matches can use it, and player pages count runs that drew level
  and runs held off

## Players, ranked matches and stats

Casual matches work for anyone: type two names and play. Signed-in account
holders can also start **ranked** matches between two players from the roster.
Ranked matches feed ratings and stats.

| Role | Can |
| --- | --- |
| Player | Appear in ranked matches. A name on the roster, with no login |
| Account holder | Sign in, start ranked matches with any players, add players |
| Admin | Also create accounts, appoint or remove admins, reset passwords, disable accounts, void matches, rename or hide players |

Nobody can sign themselves up. Admins create accounts and hand over a temporary
password, which has to be changed at first sign-in. History and stats are public
to anyone who can reach the app.

- **Players** is a leaderboard sorted by an Elo rating (start 1500, K=32), with
  matches, W–L, games, share of points won and recent form.
- **Each player's page** has their rating over time, matches and games won,
  points won overall, on serve and on return, deuce and deciding-game records,
  comebacks (matches won after losing the first game), longest run of points,
  the biggest deficit they've recovered to win a game, form, head-to-head records
  against every opponent, and recent matches.
- **Match pages** show each player's rating change. An admin can void a ranked
  match there, which recalculates everyone's rating.
- The server keeps the point-by-point log of every match and works everything out
  by replaying it with the same rules the scoreboard uses. Undoing the last point
  of a finished match takes it back out of history and ratings.
- Phones paired to a ranked match can score it without signing in. The match
  belongs to the account that started it on the scoreboard.

## Scoring

**Keyboard** (on the scoreboard):

| Keys | Does |
| --- | --- |
| <kbd>←</kbd> <kbd>A</kbd> <kbd>1</kbd> <kbd>PgUp</kbd> | Point to whoever is shown on the left |
| <kbd>→</kbd> <kbd>L</kbd> <kbd>2</kbd> <kbd>PgDn</kbd> | Point to whoever is shown on the right |
| <kbd>Backspace</kbd> <kbd>U</kbd> <kbd>Ctrl/⌘+Z</kbd> | Undo |
| <kbd>Enter</kbd> <kbd>Space</kbd> | Start the next game |
| <kbd>R</kbd> | Rematch, once the match is over |
| <kbd>S</kbd> or the **⇄ Swap sides** button | Swap which side each player is shown on. The arrow keys, clicker, phones and a cast TV all follow the swap |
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

## Showing the score on a TV

The scoreboard can put a view-only copy of itself on a TV: no buttons, no cursor,
no dialogs, and it can't change the score. Press **Cast**:

- **Open TV view** opens it in a new tab. In Chrome, use ⋮ → **Cast…** (or
  right-click → **Cast…**) on that tab and pick the Chromecast, then go back to
  the scoreboard tab to keep scoring. This works with any Chromecast and needs no
  setup.
- **Copy TV link** gives you the same view for any screen with a browser, such as
  a smart TV. Double-click or press F there for full screen.
- **Pick a Chromecast…** (Chrome and Edge only) casts straight from the
  scoreboard. With a `CAST_APP_ID` set (see below) Spinboard runs on the
  Chromecast itself, so the computer can sleep. Otherwise Chrome streams the TV
  view from a hidden tab.
- **Swap TV sides** mirrors the TV on its own, for a TV that faces the table from
  the other side. The scoreboard's own **Swap sides** and its keys still follow
  the scoreboard's screen.
- **Stop and revoke the TV link** ends every TV view of the table.

Only the scoreboard can create a TV link (phones can't), and the TV shows the
table code, so people can join from their phones.

To run Spinboard on the Chromecast itself, register a *Custom Web Receiver* in
the [Google Cast SDK Developer Console](https://cast.google.com/publish) with the
receiver URL `https://<your host>/<path>/?receiver` (here
`https://lenny.zone/tabletennis/?receiver`), and set `CAST_APP_ID` in `.env` to
the app ID it gives you. While the app is unpublished, it only runs on Chromecasts
whose serial numbers you add in the console.

## Run it

```sh
docker compose up -d --build
```

Then create the first admin. This prints a temporary password:

```sh
docker compose exec -T tabletennis-scorer node server/cli.js create-admin <username>
```

Open <http://127.0.0.1:8080> and sign in. To use a different port or reach it from the LAN
without a proxy, copy `.env.example` to `.env` and edit it.

Without Docker you need Node 22.13 or later, and nothing to install:

```sh
npm start
npm test
```

Data goes in `data/`, or wherever `DATA_DIR` points, as one SQLite file.

### Admin commands

| Command | Does |
| --- | --- |
| `node server/cli.js create-admin <username>` | Creates an admin with a temporary password |
| `node server/cli.js reset-password <username>` | Issues a new temporary password, re-enables the account, and signs it out everywhere |
| `node server/cli.js backup [file]` | Writes a consistent copy of the database |
| `node server/cli.js rebuild` | Replays every ranked match and recalculates stats and ratings |

In Docker, run each one with `docker compose exec -T tabletennis-scorer` in front.

## Behind a reverse proxy

Every path in the page is relative, including the API, so the app works under a
subpath with no rewriting. See [`deploy/nginx.conf`](deploy/nginx.conf) for the
`/tabletennis/` setup. The redirect from `/tabletennis` to `/tabletennis/`
matters, since without the trailing slash the browser resolves `api/` against the
parent path. `X-Forwarded-Proto` lets the server mark the sign-in cookie `Secure`
over HTTPS (or set `COOKIE_SECURE=1`). The live stream sends a heartbeat every 25 seconds and turns off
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
| `public/js/cast.js` | Casting: Cast SDK sender, Presentation API fallback, and the receiver on the Chromecast |
| `public/js/summary.js`, `public/js/history.js` | Match summary and momentum chart; history pages |
| `public/js/views/` | Sign-in and account, leaderboard and player pages, admin |
| `public/js/qr.js` | QR encoder for the pairing link, from [darts-scorer](https://github.com/lennyitb/darts-scorer) |
| `server/index.js` | HTTP server: static files, JSON API, `/healthz` |
| `server/tables.js` | Tables, commands and live streams |
| `server/matches.js` | Recording finished matches, history, voiding, Elo ratings, leaderboard and player stats |
| `server/auth.js`, `server/db.js`, `server/cli.js` | Accounts and sessions, SQLite schema, admin commands |
| `deploy/` | Webhook listener, its systemd unit, and the nginx snippet |
| `test/` | `npm test`, using Node's built-in test runner |

## License

[MIT](LICENSE)
