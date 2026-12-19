# Architecture

The caller supplies complete, current calendar snapshots. All times are converted through the IANA time zone and use half-open intervals [start, end). The snapshot adapter distinguishes an explicit empty calendar from a missing snapshot.

```mermaid
flowchart TD
    A[Synthetic calendar snapshots] --> B[Validate and normalize]
    B --> C[Original scheduling core]
    C --> D[Candidate slot]
    E[Fresh snapshots] --> F[Original availability recheck]
    D --> F
    F --> G[Available or unavailable]
```

The core intersects working hours and removes busy intervals, then searches with a configured step and operation budget. Recheck applies the same duration, working-hours and interval rules to new snapshots. The example uses a fixed clock, makes no external calls and performs no writes. Recheck does not acquire a lock or create a booking. A production writer must independently enforce concurrency and durability.
