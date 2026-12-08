# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/atu098/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/atu098/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over a sealed DefiLlama snapshot of 758 protocols. It finds the protocols that record no token yet, screens out wrapped, staked, bridged and versioned products of tokens that already trade, and ranks the rest by implied launch value. The value model is peer-anchored: for each category it takes the median market-cap / TVL of the live-token protocols in the same snapshot, shrunk toward the overall median when a category has few peers, then adjusts for the protocol's own 7-day TVL growth, its age with no token, and its chain breadth. No protocol name is special-cased. The program writes a ranked board (board.json), a static dashboard with a sortable, filterable board, a detail view and a concrete farm plan for every protocol, and the dossier the judges read.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <directory holding snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=pnktmp6s&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
