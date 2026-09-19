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
