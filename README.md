# Fast makefun-diff

[![make.fun · Diff two texts faster](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/CAN230921/makefun-diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/CAN230921/makefun-diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A dependency-free Node 22 implementation of the line patch format for make.fun's
“Diff two texts faster” bounty. It compares line IDs in a bounded Myers search
and preserves the reference's deletion tie-break. A reverse search on the
edit graph with forced lines removed gives the exact total edit distance and
bounds the cost of individual suffixes. The forward search uses those bounds
to skip paths and builds the patch with the original line order and tie-break.

For locally aligned lines, the encoder reuses an ID only after comparing the
complete line. Other lines use the same exact string lookup. Each invocation
builds its own search state from its input. The forward trace uses a
single growable typed array. The reverse pass reuses a read shared by
adjacent diagonals.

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
