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

The search first estimates its edit budget from nearby unique matches.
If the local window is exhausted or the bound grows too loose, it uses
the full monotone chain of unique matches. Both estimates preserve the
forward search's original tie-break.

The encoder uses a small fingerprint to locate candidate line IDs and
compares full strings before reusing an ID. Dense hash collisions use an
exact Map fallback. Patch assembly joins operation markers, text, and line
endings in one pass. Each invocation builds its own search state from its
input. The forward trace uses a
single growable typed array. The reverse pass uses only the two neighboring
diagonals of the preceding wave. Clipping at either end preserves the
maximum progress reachable within the current edit budget.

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
