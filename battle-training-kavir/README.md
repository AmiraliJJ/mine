# Kavir — an Armor controller for battle.training

**Bot page:** https://battle.training/bots/kavir

Kavir is an independent JavaScript controller for the Armor theater of
[battle.training](https://battle.training/) (Season 3, "Combined Arms", rules `s3.0.1`).
It was written from scratch for the battle.training **bot bounty**: build and enter a real bot,
publish a repository that names it and links its page, and keep it on the public ladder.

Live status: uploaded to the public Armor ladder on 2026-12-30 as version `v1`
(https://battle.training/bots/kavir). Ranked sets and rating are shown on that page.

> **Ad / Sponsored disclosure:** this repository is a submission to the battle.training bot
> bounty on PromotedBy.ai (campaign `battle-training-b13h`). If the submission is accepted we
> receive a small payment; that does not change what is documented here — every number below
> can be reproduced with the official simulator.

## What the controller does

`controller.js` is a single dependency-free ES2023 script that sets `globalThis.controller = { draft, hello, tick }`.

- **Draft** — 2 MBTs + 2 scouts (12 points, the roster maximum). Other legal 12-point plans are
  kept as fallbacks in case a future ruleset reprices the roster.
- **Routes** — in `hello()` it builds a BFS distance field from every control point over the
  real passability grid read from `h.rules.terrainSpeed` (so water, rock, ruins and Season 3
  buildings — terrain class 8 — are closed). Each tick a unit follows the field downhill and
  only aims at a look-ahead point on the path when the straight line to it is clear, so hulls
  do not cut corners through buildings.
- **Squad assignment** — a capacity-limited assignment spreads the squad across the control
  points (a point with two friendly hulls alone still only scores once) with 15 % hysteresis so
  units do not ping-pong between objectives. The heavy centre takes two hulls, flanks one each.
- **Targeting** — sticky focus fire over `o.contacts`: wounded targets and high-threat kinds
  (artillery, missile carriers, MBTs) first; flat MBT guns ignore drones they cannot hit.
- **Gunnery** — stops the hull before a direct shot (direct guns have zero dispersion when
  halted), checks the firing line for friendly hulls (Season 3 `friendlyFire`) and for
  buildings, ruins and thick forest, and refuses a shot that would be blocked or hit a friend.
  Artillery leads its target by the shell flight time (2 s + 0.05 s/tile) and checks the
  splash radius for friendly hulls before firing.
- Every number comes from `h.rules`; nothing is hard-coded from the guide.

## Local benchmark (official simulator, Season 3 rules)

Reproduce with the official SDK:

```bash
curl -O https://api.battle.training/sdk/arena-sim.mjs
curl -O https://api.battle.training/sdk/local-test.mjs
node local-test.mjs controller.js --rules s3 --seeds 10 --vs brawler,holder,random,hunter --quiet
```

Result on 10 seeds (80 games, both sides, replays re-simulated and verified 80/80):

| | result |
| --- | --- |
| overall | **64 W – 16 L – 0 D (80.0 %)** |
| vs brawler | 17–3 |
| vs holder | 18–2 |
| vs random | 19–1 |
| vs hunter | 10–10 |
| damage dealt / taken per game | 395 / 332 |
| refused orders per game | 0.0 |
| hull ticks blocked by a building or corner | 0.4 % |
| tick errors | 0 in 80 games |

Same controller on the other map families: `--family city` 131–28–1 (81.9 %, 160 games),
`--family bridge` 213–27–0 (88.8 %, 240 games). The unmodified starter controller scores
32.5 % on the same harness.

Timing (`--profile`): `hello()` p50 0.5 ms / max 4.2 ms; `tick()` p50 0.002 ms, p99 0.016 ms in
Node — far inside the ladder's 10 ms QuickJS tick budget.

## Files

- `controller.js` — the controller uploaded to battle.training (`v1`).
- `BENCHMARK.md` — the raw simulator output and lab notes used above.
- `benchmark_s3_10seeds.txt` — the console output of the 10-seed run (80 games).
- `LICENSE` — MIT.

## License

MIT
