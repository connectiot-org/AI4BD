# Performance Report

All measurements below were taken in this workspace on 30–31 December 2026 and are **local**: one Node.js 24 process, an embedded PostgreSQL 19.0 server on the same machine, and headless Chromium against `http://127.0.0.1`. They show the direction and relative size of each change. They are **not** production numbers and do not replace the required load test.

## Targets versus status

| Target | Status | Evidence |
| --- | --- | --- |
| Load test: 10,000 accounts, 100 concurrent users, 30 minutes, p95 ≤ 500 ms | **Not executed** — needs production-like infrastructure; must not run against the public site | — |
| LCP ≤ 2.5 s | Lab: median 72 ms, max 220 ms on 75 local loads | `evidence/ui-check.json` |
| CLS ≤ 0.1 | Lab: 0 on all 75 loads | `evidence/ui-check.json` |
| INP ≤ 200 ms | **Not measured** — requires real interactions on the deployed site | — |
| No horizontal overflow at 360 / 390 / 768 / 1024 / 1440 | 75 / 75 loads | `evidence/ui-check.json` |

## Profiling of the record store (baseline)

Measured with `tools/pg/profile.mjs` against embedded PostgreSQL, optionally through a TCP proxy that adds latency to every round trip.

| Scenario | With global advisory lock | Without lock |
| --- | --- | --- |
| Write transactions, +5 ms per round trip | ≈ 18.7 writes/s | ≈ 70 writes/s |
| Write transactions, +25 ms per round trip | ≈ 3.9 writes/s | ≈ 15 writes/s |
| `catalog()` materialisation, 2,000 content rows | ≈ 2.9 MB and ~11 ms per call | — |

Interpretation: with one lock, every write pays the full lock-hold time of every other write. The fix in this release was to stop doing work under the lock that does not need it, not to remove the lock.

## Changes and before/after (benchmark `tools/pg/bench-views.mjs`)

Setup: practice mode on PostgreSQL; all requests fired at once. "Before" is commit `341c6e4` (worktree), "after" is the working tree with the Phase 4 changes.

### Mixed load — 300 programme page views + 60 member writes (profile saves), 3 rounds

| Round | Before: requests/s · view p95 | After: requests/s · view p95 |
| --- | --- | --- |
| 1 | 461 · 648 ms | 588 · 519 ms |
| 2 | 460 · 650 ms | 617 · 503 ms |
| 3 | 444 · 679 ms | 623 · 492 ms |

Throughput +28 % to +40 %; page-view p95 −21 % to −28 % (`evidence/bench-views.txt`).

### Simple writes only — 200 concurrent profile saves

| Before | After |
| --- | --- |
| 402 writes/s (0.50 s) | 584 writes/s (0.34 s) |

+45 %, because a profile save no longer materialises the catalogue (`evidence/bench-writes.txt`).

### Correctness under the same load

- 40 concurrent page views → counter increased by exactly 40 (`tests/scale.test.mjs`).
- Three members requesting the last seats of a two-seat event at once → exactly two places, cancellation frees one seat (`tests/scale.test.mjs`).

## Browser measurements (headless Chromium, local server)

- 15 pages × 5 widths: no console errors, no horizontal overflow, one `h1`, `lang` set.
- LCP (local): median 72 ms, max 220 ms. TTFB locally 3 ms, so this reflects rendering only.
- Text size: no text below 12 px on any page or width; no control target below 24 px (inputs inside their labels count as the label).
- CLS: 0 on every load.
- Target sizes: standalone text links raised from 20–22 px to ≥ 24 px (WCAG 2.2 SC 2.5.8).

## What the owner should measure after deployment

1. Run the load test from a load generator in the same region as the database: 10,000 seeded accounts, 100 concurrent virtual users, 30 minutes, a mix of page views (70 %), sign-ins (10 %), applications (10 %), enrolments and lesson progress (10 %). Record p50/p95/p99, error rate, database CPU and connection count (`max: 3` per instance — watch for pool saturation when Fluid compute scales instances).
2. Collect field Web Vitals for two weeks (Vercel Speed Insights or a RUM beacon) and report the 75th percentile of LCP, CLS and INP on mobile.
3. Watch `request_failed`, `counter_failed` and `assistant_request` events in the function logs.

## Known limits

- One global write lock (ISSUES DB-05). At 5 ms extra latency per round trip the ceiling is ≈ 19 writes/s for the whole site. This is sufficient for the current programme size and will not be for large open intakes.
- `list()` reads up to 100,000 rows; reminders and the learner portal read whole kinds (ISSUES DB-04).
- Catalogue still loads in full for admissions, publishing and intake actions; splitting it by kind is the next step if those actions grow.
