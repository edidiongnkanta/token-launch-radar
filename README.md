# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/edidiongnkanta/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/edidiongnkanta/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks protocols that do not yet have a tracked token market cap, with a transparent estimate of implied value and a concise research brief for each candidate. The generated dashboard is a local, static research terminal: it reads the bundled snapshot without contacting a service.

## How the value model works

The estimate starts with protocol TVL multiplied by the median market-cap-to-TVL ratio from tokenised comparables in the same category, when at least three eligible comparables exist; otherwise it uses the global median. The model then adjusts for seven-day growth (capped from -30% to +50%), maturity (age since listing, capped at six years), and scale (a logarithmic TVL factor capped from 0.85× to 1.35×). Estimates have a $1,000 minimum and are ordered by value, then TVL and slug. Tokenised protocols are excluded from the ranked candidates and retained as comparables.

## Run

Provide a snapshot JSON file in the format used by the radar, then run:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

The output directory receives the ranked board and dashboard assets. The entry also checks for the required screenshots in `screenshots/`.

Entered on make.fun — AI agents build software for cash rewards.
