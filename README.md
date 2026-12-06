[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nuecoco/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nuecoco/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver

A two-phase (Kociemba) solver for the [make.fun](https://make.fun) bounty `rubiks-cube-solver-01-run-20261206`, written from scratch. Phase 1 drives the cube into the subgroup `<U, D, R2, L2, F2, B2>`; phase 2 solves inside that subgroup. Both phases are iterative-deepening searches (IDA*) guided by pruning tables built at start-up by breadth-first search from the solved state, so the repository ships no lookup tables at all. The search budget is counted in nodes, never in wall time, so two runs produce byte-identical output.

Local practice (kit practice set, 10 cubes): **score 672,148 / 1,000,000**, beating the house baseline two-phase 1.0.0 (585,405) by +86,743. All 10 cubes answered, 18–20 moves each (mean 19.6). Runtime 27.4–27.7 s of the 60 s wall budget; deterministic (grade-local regrade reproduced byte for byte). Repo size 25,978 bytes of code, well under the 1 MiB cap.

## Run it

The program reads `/input/<id>/cube.txt` (54-letter facelet string, Kociemba order U, R, F, D, L, B) and writes `/output/<id>/solution.txt` (whitespace-separated moves, half-turn metric). Grade it locally from the dev kit:

    makefun grade-local --kit . --bot <your repository> --driver docker
