# Fast makefun-diff

[![make.fun · Diff two texts faster](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/CAN230921/makefun-diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/CAN230921/makefun-diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A dependency-free Node 22 implementation of the line patch format for make.fun's
“Diff two texts faster” bounty. It compares line IDs in a bounded Myers search
and preserves the reference's deletion tie-break. A reverse search on the
edit graph with forced lines removed gives a lower bound on the remaining
edits. The forward search uses that bound to skip paths and builds each patch
using the original line order and tie-break. Each invocation builds its own
search state from its input.

## Run locally

```sh
mkdir -p ./output
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

Place the bounty's `cases.json` in the input directory. The driver writes
`answers.json` to the output directory. Inside the grading container the
defaults are `/input` and `/output`.

From the unpacked public practice kit, grade the candidate with Docker:

```sh
node cli/makefun.mjs grade-local --kit . --bot /absolute/path/to/entry --driver docker --worktree
```
