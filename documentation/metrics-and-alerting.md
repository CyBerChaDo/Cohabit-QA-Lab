# Metrics store + alerting hooks (capability Z)

Provider-agnostic, local-first, no scheduling. Values are sourced from preserved evidence; fields that are not locally verifiable are left empty so they can be populated from the real CI artifact later — nothing is fabricated.

**Status: complete** — BUILD 2 verified. Commit `f8c713d`, GitHub Actions run `35392679944` (SUCCESS). All verification commands passed: `npm run ci:static`, `npm run metrics:record`, `npm run metrics:alerts` (no alerts fired on the clean run), `npm run qa:all` (104 passed, 0 failed, 0 timed out, 0 skipped, 0 policy violations), `npm run preflight`, `git diff --check`.

## The store

`reporting/metrics/` holds the committed metrics store:

- `metrics-store.json` — the index (schemaVersion 1, generatedAt, recordCount, ordered list of record files).
- `records/<run-id>.json` — one immutable, append-only record per verified run.

Each record is schema-pinned by `reporting/metrics.ts` (`METRICS_STORE_SCHEMA_VERSION = 1`) and validated by `scripts/verify-catalog.ts` whenever the store exists (warn-and-skip when unseeded, fail-closed on corruption).

### Record shape

Fields are derived from `artifacts/run-manifest.json` and `artifacts/env/browser-launch-report.json`. Fields not locally verifiable are optional and populated from the real CI artifact when `metrics:record` is run against that artifact:

- `runId`, `commit`, `source` (artifact paths) — provenance.
- `run.status`, `run.expectedTests` — from the manifest.
- `run.startedAt`, `run.durationMs` — optional; from the manifest when available.
- `target.environment`, `target.baseUrlHost` — from the manifest.
- `browsers[]` — per-browser `verdict`, `launchMs`, `pageRenderMs`, `rendered` — optional timings from the browser launch report.
- `suite` / `setup` / `policyViolations` — totals and snapshots from the manifest.
- `catalogSnapshot`, `risk` — optional; from the manifest when available.

No secrets are stored (storageState, env values, and credentials are never in the record).

## The alerting hook interface

Rules live in `reporting/metrics/rules.json` (schemaVersion 1). Each rule:

- `id` — unique rule identifier (e.g. `METRICS-ALERT-001`).
- `field` — dot-path into the record (e.g. `suite.failed`).
- `op` — comparison operator (`>`, `>=`, `<`, `<=`, `==`, `!=`).
- `threshold` — number to compare against.
- `severity` — `critical` | `warning`.
- `action` — `record` (default, local-only). External delivery is ⚪-by-ADR.
- `description` — human-readable rule text.

`npm run metrics:alerts` evaluates every rule against the latest record, writes any fired alerts to `reporting/metrics/alerts/alerts-<stamp>.json`, and prints them.

- **Default (local-only):** exit 0 after recording, even if critical alerts fired.
- **Opt-in gating:** `METRICS_ALERT_FAIL_ON_CRITICAL=1` makes the command exit 1 when a critical alert fires (for operators who want alerting to gate their own pipeline).

### Centralized rule loading (Phase 18.4 S8)

All rules.json reads go through `loadAlertRules(path)` in `reporting/metrics-alerts.ts`. An absent
file returns `null` (unconfigured, never an error); a present-but-corrupt file throws the raw
parse error. Consumers: `dashboard/server.ts`, `scripts/eval-alerts.ts`, `scripts/perf-dashboard.ts`.

### SLO point-status engine (Phase 18.4 S1)

The dashboard's SLO signal uses `buildSloPointStatus(passRatePercent)` from `reporting/slo.ts` —
the single engine owning the single-point SLO math (`met` verdict, error-budget consumed/remaining).
The dashboard projects it; it never recomputes it.

### Signal envelope / fail-closed semantics (Phase 18.3)

Every Quality Intelligence signal is a `Signal<T>` envelope (`dashboard/signal.ts`):

- `available: true` — the signal resolved; its content may legitimately be empty.
- `available: false, unseeded: true` — no evidence exists yet (fresh checkout, nothing configured).
  NOT a fault.
- `available: false, unseeded: false, error: string` — evidence exists but could not be read
  (corrupt, malformed, unreadable). This IS a fault, and the message names the artifact.

Required signals (policy, failureGate, slo, trend) gate the whole panel. Advisory signals
(failureClusters, recurrence, alerts, metrics, recommendations, risks, anomalies) degrade
individually — one corrupt advisory artifact costs one panel, not the entire view.

### Dashboard/client engine-driven verdict rendering (Phase 18.4 S6)

The dashboard client (`dashboard/web/app.js`) renders engine-supplied verdicts rather than
recomputing them:

- Latest-run verdict: one shared `latestRunVerdict()` helper.
- Trend segment tones: `trendSegmentTone()` keyed on engine outcome fields (`green`, `timedOut`,
  `failed`, `interrupted`).
- QI panel verdict: projects engine booleans (`failureGate.failed`, `rollbackReviewRequired`,
  `slo.met`).
- Error budget bar: reads the engine remainder directly.
- Heatmap tone: keys on the worst engine severity among member risks.

The client is presentation-only. It never invents a threshold or verdict the engines do not
supply.

## Triggers

Alerting is **on-demand**, not scheduled:

- After a verified run, run `npm run metrics:record` then `npm run metrics:alerts`.
- Or compose: `npm run ci:metrics`.

No `schedule:`/cron, no unattended monitor — scheduling is deferred (ADR-0023).

## Safety

- **Append-only, immutable:** a duplicate run id is refused; records are never overwritten.
- **Fail-closed evaluation:** a corrupt store (bad schema, index/record mismatch, missing record) causes `metrics:alerts` to exit 1.
- **No external provider:** no network destination, no credentials. The alert artifacts are local JSON.
- **Never gates Phase 4:** `ci:metrics` is separate from `npm run ci`; the frozen baseline (commit `5a5451a`, run `35372685579`) is untouched.

## Smoke test

`METRICS-001` (`tests/smoke/METRICS-001.spec.ts`) pins the contract: schema pin, immutability, index/record consistency, and the catalog binding. Run with `npm run verify`.
