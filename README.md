[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nuecoco/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nuecoco/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver — v3 ("Silent Twist v3")

A two-phase (Kociemba) solver for the [make.fun](https://make.fun) bounty `rubiks-cube-solver-01-run-20261206`, written from scratch. Phase 1 drives the cube into the subgroup `<U, D, R2, L2, F2, B2>`; phase 2 solves inside that subgroup. Both phases are iterative-deepening searches (IDA*) guided by pruning tables built at start-up by breadth-first search from the solved state, so the repository ships no lookup tables at all. The search budget is counted in nodes, never in wall time, so two runs produce byte-identical output.

Version 3 adds multi-axis search over version 2. The solver first solves with U/D as the orientation faces (30M nodes), then — only for solutions of 20 moves or more — retries the cube rotated so R/L, then F/B, become the up/down pair (5M nodes each), keeping the shortest solution. A rotated cube is built by permuting its facelet string and relabelling the face letters so the centres are home again; every mapped-back solution is replayed on the original cube before it is accepted. Version 3 also carries the hot-path micro-optimisations (precomputed slice tables, specialised table builders, inlined distance closure, boolean leaf test), which are score-neutral by construction.

Local practice (kit practice set, 10 cubes): **score 697,332 / 1,000,000**, beating the house baseline two-phase 1.0.0 (585,405) by +111,927, version 1 (672,148) by +25,184, and version 2 (677,010) by +20,322. All 10 cubes answered: 19, 20, 19, 20, 19, 19, 20, 18, 19, 18 moves (mean 19.1). Runtime 25.3–28.7 s of the 60 s wall budget across four grade-local executions; deterministic (L1 regrade reproduced byte for byte, twice). Repo size 37,828 bytes, well under the 1 MiB cap.

## Run it

The program reads `/input/<id>/cube.txt` (54-letter facelet string, Kociemba order U, R, F, D, L, B) and writes `/output/<id>/solution.txt` (whitespace-separated moves, half-turn metric). Grade it locally from the dev kit:

    makefun grade-local --kit . --bot <your repository> --driver docker
