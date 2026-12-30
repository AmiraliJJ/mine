# Kavir — benchmark lab notes (2026-12-30)

Harness: official `local-test.mjs` 1.2 + `arena-sim.mjs` (Season 3 rules `s3.0.1`, the public
Armor ladder's engine), seeds are the harness's fixed seeds, both sides played, replays
re-simulated and verified.

## Starter controller baseline (for comparison)

```
node local-test.mjs starter.js --seeds 5 --vs brawler,holder,random,hunter --rules s3 --quiet
games 40  W-L-D 13-27-0  win rate 32.5%
  vs brawler  2-8-0   vs holder 1-9-0   vs random 6-4-0   vs hunter 4-6-0
damage dealt/taken per game 258/327   refused orders per game 27.4
buildings: blocked 14.6% of hull ticks
```

## Kavir v1 (final) — 10 seeds, all house styles, all families

```
games 80  W-L-D 64-16-0  win rate 80.0%  (106 ms/game)
  vs brawler  17-3-0
  vs holder   18-2-0
  vs random   19-1-0
  vs hunter   10-10-0
damage dealt/taken per game 395/332   refused orders per game 0.0   tick errors 0 in 0/80 games   matches aborted 0
replays verified 80/80
draft: mbt + mbt + scout + scout (your draft())
buildings: your hulls were blocked by a building or a corner on 0.4% of their ticks (2243 of 511613)
rules s3.0.1 (families nature 7, city 2, bridge 1) · local-test 1.2 · the ladder uses the same engine.
```

CPU profile (`--profile`): hello() p50 0.50 ms max 4.2 ms; tick() p50 0.002 ms p99 0.016 ms
max 1.1 ms (3 ticks > 0.8 ms, all early / JIT warm-up).

## Map families

- `--seeds 20 --family city`: 160 games, 131-28-1 (81.9%); vs brawler 32-8, holder 34-6, random 37-3, hunter 28-11-1; buildings blocked 3.4%.
- `--seeds 30 --family bridge`: 240 games, 213-27-0 (88.8%); vs brawler 54-6, holder 55-5, random 57-3, hunter 47-13; buildings blocked 1.2%.

## Draft comparison (5 seeds × 4 house styles = 40 games each)

| draft | points | win rate |
| --- | --- | --- |
| mbt + mbt + scout + scout | 12 | 80.0% (10 seeds) / best |
| mbt + mbt + apc | 11 | 72.5% |
| apc + apc + mbt + scout | 12 | 65.0% |
| mbt + apc + scout + scout | 11 | 42.5% |

## Bug found during development (for the record)

`Contact.hpFrac` is Q16.16 (0..65536), not 0..1. Scoring targets as `1 + (1 - hpFrac) * 1.15`
made every score negative and no unit ever selected a target (0 shots fired all game, 28% wins).
Dividing by 65536 fixed it: 28% → 80%. Kept here because it is the one contract detail in the
docs that is easy to misread ("hpFrac 0..65536, rounded to the nearest eighth" is in
controller-api.md).
