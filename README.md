# Rubik's Cube Solver — make.fun rubiks-cube-solver-01-run-20261129

[![Bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Nghyuu/rubiks-cube-solver-01-run-20261129-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Nghyuu/rubiks-cube-solver-01-run-20261129-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver written from scratch in Node 22 (stdlib only), built to beat the house two-phase baseline with shorter solutions.

## Algorithm

Kociemba-style two-phase search, written from scratch (move semantics follow the kit's `generator/subject/cube.mjs`):

- **Phase 1** — reach the G1 subgroup (corners/edges oriented, middle-slice edges in place) by exact-depth iterative deepening from the lower bound, up to 300 phase-1 solutions per depth.
- **Phase 2** — inside G1, an IDA* search over corner permutation, U/D-edge permutation and slice permutation, capped by the current best total and by the phase-2 lower bound + 6.
- **Stronger heuristic** — besides the usual twist/flip/slice pruning tables, the solver builds combined pruning tables at startup (twist+flip, slice+twist, slice+flip) by BFS over the paired coordinates. These give a much tighter lower bound, which is what makes the hard cubes tractable.
- **Second draw** — if the best solution is longer than 18 moves (or no solution was found), the inverse cube is solved the same way and its solution inverted back; the shorter of the two wins. A move-merging pass simplifies the final sequence.
- **Determinism** — every budget is a node count (per-cube 30M nodes, per-depth 10M, per phase-2 attempt 8M while no best exists else 500k). No clock, no randomness, no environment-dependent behaviour: two runs on the practice set are byte-identical.

## Practice results (kit `grade-local`, `--driver process`)

- **Score 632,125** (house baseline: **564,967**) — beats the baseline by 67,158.
- All 10 instances solved; solution lengths: i001 16, i002 21, i003 21, i004 21, i005 20, i006 20, i007 21, i008 19, i009 22, i010 21 (mean 20.2 moves; pars 14–16).
- Wall time ≈ 10 s for the full 10-cube set on this VM (limit 60 s); deterministic across runs (byte-identical outputs).
- On 30 freshly drawn random 16–18-move scrambles (kit generator): 30/30 solved, mean score 675,388.

## Layout

- `main.ts` — the whole solver (entrypoint, `node main.ts`); reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`), writes `/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`).
- `LICENSE` — MIT.
