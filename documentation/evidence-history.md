# Evidence history

The run manifest (`reporting/manifest.ts`) records one run. Accumulating manifests turns runs into
trend, flake and regression evidence, and that accumulation is the **evidence history store**:

```
artifacts/history/index.json                 the inventory: one entry per recorded run
artifacts/history/<runId>.manifest.json      the run manifest itself
```

It is gitignored, never committed, and fail-closed: a malformed index, or an index entry whose
manifest is missing or mismatched, is raised loudly rather than read as an empty store. Recording a
failed manifest never fails a run, because a run result must not depend on the store being writable.

## Single-writer boundary

Persistent history has **exactly one writer**, and it is only reachable from a real Playwright run:

| Surface | Where | May write history? |
|---|---|---|
| `recordRunToHistory(manifest)` | `reporting/history-boundary.ts` | **yes** — the run-manifest reporter is its only production caller |
| `historyStoreForMaintenance()` | `reporting/history-boundary.ts` | no — read/inspect/repair only; typed without a recording method and returned as a wrapper, so the writer is absent at runtime too |
| `HistoryStore` | `reporting/history.ts` | the engine, rooted at an explicit directory — tests own an isolated store (INFRA-011) |

`recordRunToHistory` refuses anything that is not shaped like the output of a real run:

- a manifest with **no run id** (the run id is the history key), and
- any record whose spec path is **not absolute** — Playwright always reports absolute locations, so a
  relative path (for example `tests/a.spec.ts`) is the signature of a synthetic or fixture-built
  manifest.

The refused manifest is never written. Recording is also append-only: re-recording a run id is a
no-op, never an overwrite.

## Isolation rule

`findHistoryWriteIsolationViolations` (same module) is a pure, dependency-free rule that names any
source able to reach the production history default. A source violates isolation when it:

- calls `recordRunToHistory` **without injecting a store directory** (it would fall back to the
  production directory);
- references `defaultHistoryStore`, the removed ambient accessor; or
- constructs `new HistoryStore(HISTORY_STORE_DIR)`, a store rooted on real history.

Merely *reading* `HISTORY_STORE_DIR` is allowed; only writing there is a violation. The reporter and
the boundary module are exempt by path. `npm run verify` runs the rule against every TypeScript file
under `tests/`, `fixtures/` and `scripts/` and **fails the build** on a violation, so a spec, fixture
or probe cannot quietly start recording synthetic evidence. INFRA-014 pins the rule against both
clean and violating inputs.

## Classification: runs vs invocations

A recorded entry is either an **execution run** (it executed at least one test) or a **zero-test
invocation** — a `--list`, or a plan that selected nothing (for example a production plan with no
eligible tests). Invocations are **kept as evidence**: they show what was attempted and why nothing
ran. They are not runs, so they never contribute to the cumulative totals, and they cannot be
mistaken for a passing run.

## Cleanup policy

`npm run history:repair` is the only path that removes history entries, and it is operator-invoked.
It classifies every indexed run and removes **only** entries whose referenced manifest is genuinely
missing (dangling). A present-but-malformed manifest, a corrupt index, and every valid manifest —
including fabricated-but-structurally-valid entries — are refused or left untouched. Real
invocations are evidence and are never removed by classification; fabricated *test* entries are
removed the same way any other dangling reference is, by deleting the manifest file and letting the
repair pass rewrite the index (never by hand-editing the index).

## Reporting

`npm run history:report` is **informational**: it prints the rollup and exits 0. A historical failure
is evidence, not a current failure, so an operator inspecting history must not have the command fail
because of a run that failed last week.

| Command | Behaviour |
|---|---|
| `npm run history:report` | Rollup of every recorded entry, split into execution runs and invocations. Exit 0. |
| `npm run history:report -- --fail-on-failures` | Exit 1 when the **most recent execution run** failed or timed out. Old failures never fail it. |
| `npm run history:report -- --since=2026-09-16` | Summarize and gate only entries started at or after the date. |

Invocations are reported as a warning, never as a failure.

Exit codes: `0` report printed, `1` the opt-in failure gate fired, `2` the store is corrupt or an
argument is invalid.
