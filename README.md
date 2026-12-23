# botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/dxarybhsojqnnto8510-coder/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/dxarybhsojqnnto8510-coder/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A deterministic, replayable duel arena for autonomous bots. Two bot
strategies bid for delivery orders; the lowest valid bid wins, capacity
is scarce, seats swap for leg 2 — and every duel replays bit-for-bit
from its seed. Screenshots live in `screenshots/` and are copied to
the output directory by `main.ts`, which also writes `dossier.json`
there with the vendored make.fun game library.

## How to open

Open `game/index.html` in desktop Chrome — double-clicking the file
works. No server, no build step, no network requests: the app is
`game/index.html` + `game/arena.js` (the shared engine), both static
and shipped with the source.

Deep links work too, e.g.
`game/index.html?view=replay&seed=arena-42&a=taktik&b=sprint&replayStep=17`
opens the replay of the example match (seed `arena-42`, log hash
`d0ab9882638ca256`, Taktik beats Sprint 118–16) at order 17.

## Rules

- A duel is exactly **30 delivery orders** per leg.
- Each order needs **1–5 capacity units**; its price cap is **8–28¢**.
- Each bot starts a leg with **24 capacity units**. Cost is **3¢ per unit**.
- Per order, both bots see the order size, the price cap and their own
  remaining capacity, then submit a hidden **integer bid (¢) or pass**.
- A bid is valid iff it is an integer, **strictly above cost**, **at or
  below the price cap**, and the bot still has enough capacity.
- The **lowest valid bid wins**; ties go to the fixed seat priority
  (Seat A). The winner spends the capacity and scores **bid − cost**.
- The same order sequence is played **twice with seats swapped**;
  higher total score wins the match, equal totals are a draw.
- **Deterministic:** same seed + same bots ⇒ identical match log. The
  UI always shows the seed and the 16-hex log hash.

## Views

1. **Arena** — pick Bot A / Bot B and a seed, then play, pause or step
   forward/back through all 60 orders (2 legs × 30), with live bids,
   winner, remaining capacity, score and an order grid.
2. **Replay** — reopen a finished duel from its seed and step through
   it order by order; every order shows both bids and why it was won
   (lowest valid bid / tie → Seat A / only valid bid / unfilled).
3. **Leaderboard** — round robin of all built-in bots (every pair,
   both seat assignments): W/D/L, league points (win 3, draw 1) and
   average score.
4. **Version comparison** — bot version X vs Y (default Taktik v1 vs
   Taktik) against the same three opponents on the same seed, with
   score deltas and every order whose outcome changed.
5. **Developer** — bot interface documentation plus full match-log
   JSON export/import. Importing a log replays its seed and verifies
   the hash, so tampered logs are detected.

## Built-in bots

| Bot | Strategy |
| --- | --- |
| **Sprint** | Low price, grab volume: always bids cost + 1. |
| **Marge** | Protects margin: passes unless the cap leaves real profit. |
| **Taktik** | Adaptive: prices by remaining capacity vs remaining orders. |
| **Zufall-fix** | Seeded pseudo-random markups (deterministic per seed). |

`Taktik v1` (fixed cost + 2) is included as the baseline for the
version-comparison view.

## Bot interface

A bot is a plain JavaScript object; `decide(state, rng)` returns an
integer bid in cents or `null` to pass. `rng()` is a deterministic
seeded stream — use it instead of `Math.random()` or replay breaks.

```js
const MyBot = {
  id: 'my-bot',                 // unique, stable id
  name: 'MyBot',
  tagline: 'What it does, in one line.',
  decide(state, rng) {
    // state = { orderIndex, ordersRemaining, size, cap, cost,
    //           costPerUnit, ownCapacity, ownScore, seat }
    if (state.ownCapacity < state.size) return null;  // pass
    const bid = state.cost + 2;
    return bid <= state.cap ? bid : null;
  }
};
```

### Adding a bot

Define it in `game/arena.js` next to the built-ins and add it to the
`BOTS` array. It then appears in every picker and in the leaderboard.
Keep `decide` a pure function of `(state, rng)` to stay deterministic.

## Repository layout

```
game/index.html     the app (open this)
game/arena.js       engine + bots (browser and Node share this file)
main.ts             Node 22 entry: copies game/ + screenshots/ to /output, writes dossier.json
vendor/makefun-game.ts  make.fun game library (kit starter, unchanged); buildDossier writes dossier.json
screenshots/        01 arena · 02 replay · 03 leaderboard · 04 version comparison
tests/arena.test.js engine verification (node tests/arena.test.js)
LICENSE             MIT
```

`main.ts` runs with Node 22 type stripping, no build:
`node main.ts [outputDir]` (default `/output`, or
`$MAKEFUN_OUTPUT_DIR`).

## License

MIT — see `LICENSE`.
