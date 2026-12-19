# Terminfinder

`availability-core` · TypeScript · [Deutsch](./README.de.md)

**What if someone takes the suggested slot before you confirm it?** Terminfinder checks availability again immediately before confirmation.

## Finding a shared slot

This synthetic example uses 2 October 2026 in the Europe/Berlin time zone. The search starts at 08:00 and requires a 60-minute slot.

![Calendar A is busy from 08:00 to 10:00, B from 09:00 to 11:00. Both are free from 11:00 to 12:00.](./assets/en.png)

| Calendar | Busy |
| --- | --- |
| A | 08:00–10:00 |
| B | 09:00–11:00 |

**First suggestion · 11:00–12:00**

Calendar B is busy until 11:00. The end of a busy interval is exclusive, so a new appointment can start at exactly 11:00.

## Quick start

Node.js 22.18.0 or 24.18.0 with native TypeScript support. The pinned development compiler and types require an initial installation. The demo has no runtime dependencies.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run demo
```

Expected demo output: `11:00–12:00 → unavailable`. The test suites are [core cases](./tests/core.test.ts) and [snapshot checks](./tests/snapshot.test.ts).

## From calendars to a decision

1. **Merge intervals.** The overlapping entries form a single busy interval from 08:00 to 11:00.
2. **Find a slot.** The search accounts for the requested duration and working hours.
3. **Recheck availability.** If B now has a meeting from 11:15 to 11:30, the proposed slot is no longer available.

## What the tests distinguish

- One meeting ends at 11:00 and another starts at 11:00 — no conflict.
- A new meeting overlaps the proposed slot — conflict.
- An unknown participant — error. A missing calendar does not imply availability.

## Scope

This example illustrates scheduling logic with synthetic data. Rechecking availability does not reserve a slot. The example uses no production calendar.

## Technical details

[Architecture](./docs/architecture.md) · [Provenance](./docs/provenance.md) · [Security](./SECURITY.md). License and permission to redistribute are subject to owner approval.

## Portfolio

[Project overview](https://serhii-mikhieiev.github.io/?lang=en&project=terminfinder) · [GitHub profile](https://github.com/serhii-mikhieiev) · [CV](https://serhii-mikhieiev.github.io/lebenslauf.html?lang=en) · [Portfolio PDF (DE)](https://serhii-mikhieiev.github.io/docs/portfolio-de.pdf)
