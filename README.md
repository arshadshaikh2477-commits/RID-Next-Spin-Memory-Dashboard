# RID Next-Spin Memory Dashboard v0.1.4 — Zero Excluded

This separate dashboard tests immediate-next-spin historical rankings while completely excluding number **0** from the calculations.

## Zero-exclusion rule

- Historical and daily files may still contain 0.
- A transition is analyzed only when both the current number and the immediately following number are between **1 and 36**.
- Any pair touching 0 is skipped.
- The dashboard does **not** join the numbers on opposite sides of 0. For example, `12 → 0 → 27` does not become `12 → 27`.
- Number 0 is absent from Top 8, Top 16, Top 21, Manual Set, the historical explorer, and performance-by-number results.

## How it works

1. Upload the historical file containing roughly 300,000 spins.
2. The dashboard builds a 36 × 36 transition memory for starting and next numbers 1–36, including same-number repeats such as `27 → 27`.
3. The processed memory is stored in the browser using IndexedDB and automatically restored on the same browser and website address.
4. Upload today's file. The dashboard counts only direct non-zero transitions.
5. Select Top 8, Top 16, Top 21, or Manual Set.

### Pass definition

For Top 8, if today's eligible pair is `1 → 29`, the result passes when 29 is among the eight highest-ranked historical non-zero next numbers after 1. Top 16 and Top 21 work the same way. Manual mode uses one fixed user-selected set from 1–36.

## Opening the dashboard

Extract the ZIP and open `index.html` in Chrome or Edge. Internet access is needed for Excel `.xlsx` support because SheetJS is loaded from a CDN. CSV and TXT inputs can still be parsed by the included code.

## GitHub Pages

Copy `index.html`, `css`, and `js` into the root of your existing GitHub repository, commit, and push.

## Existing saved memory

When this version opens an older v0.1.0 memory, it automatically migrates that memory and removes all transitions involving 0. You can also rebuild the memory directly from the original historical file.

## Memory backup

Use **Export Memory Backup** to create a JSON backup that can be imported on another computer or browser. Browser memory is specific to the exact site address.

## Accepted file formats

- `.xlsx`, `.xls`, `.xlsm`
- `.csv`
- `.txt`

The parser accepts roulette values from 0 to 36 so the original sequence remains intact, but the calculation engine excludes 0 and every transition touching 0.


## New in v0.1.4

- Added a 24-hour graph for Top 8, Top 16, Top 21, and Manual Set.
- The graph uses the hour of the current spin from today's uploaded file.
- If today's file has readable timestamps, each hour bucket (00:00 to 23:00) shows tested transitions, passed transitions, failed transitions, and pass rate.

- The six best individual hours are selected by pass rate, then passed count, then tested count. They are highlighted in red on the graph and table and do not need to be consecutive.


## Timeline alignment in v0.1.4

The chart now uses these labels: `00:00, 01:00, 02:00 ... 23:00, 00:01`.

- The point above `01:00` represents the `00:00–00:59` result.
- The point above `02:00` represents the `01:00–01:59` result.
- The final point above `00:01` represents the `23:00–23:59` result.
- The first `00:00` point is a day-start baseline so the line begins at the far-left edge.
