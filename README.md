# Cohabit QA Lab

An independent quality-assurance and testing system that answers one question about a separate
application:

> Does Cohabit behave correctly, safely, accessibly, responsively and reliably for its users?

**Cohabit is not in this repository.** It is a large AI-assisted full-stack application developed
separately, and it is the *system under test*. This project is not a rewrite, not a second Cohabit,
and contains none of its source. The QA Lab tests Cohabit from the outside — through real browser
interactions, with API-level and security verification where appropriate.

## Status

Phases 0–8 are complete/verified as documented in `documentation/phase-status.md`. Phase 7 is
**certified / frozen** on baseline `98cedac`. Phase 8 delivered failure-recurrence intelligence
(Build 8.1, verified on baseline `135b8fe`: `qa:all` **172/172**) and then the completion close-out
(Phase 8.2): the capability matrix endpoint is reached and the standalone Lab is finished. Phase 9
added and verified thresholded visual regression against committed reference snapshots (ADR-0033;
visual smoke suite 7/7 after restoration, 10 committed PNGs). Phase 10 is **complete and verified**:
the seven `planned` Cohabit entries are now `blocked` with machine-checkable gate conditions and the
metrics alert decision is pinned by `METRICS-002` (ADR-0034; `qa:all` **189/189**). Phase 11 is
**COMPLETE across Builds 1–4**: synthetic, real-data and dashboard-route performance harnesses over
the QA Lab's own engines plus the hardened regression decision/gating layer
(`npm run perf:measure`, `perf:real-data`, `perf:dashboard`, ADR-0035..0038; `PERF-001`..`PERF-005`;
catalog 55/46/9/46). Phase 12 is **COMPLETE (Build 1, verified) and BUILDS 2 and 3 implemented**: a
dependency-free advanced accessibility collector expands the A11Y baseline from three to twelve
deterministic kinds (unnamed widgets/labels, document language, empty landmarks, heading structure,
real focus traps, live regions, computed WCAG contrast, duplicate ids, aria-hidden widgets holding
focusable content, the aria-expanded/aria-controls consistency contract, and incomplete modal-dialog
semantics) plus the shared responsive floor (overflow, 44px/24px touch targets), all proven sharp in
both directions on repository-owned furniture (ADR-0039, `A11Y-002`..`A11Y-008` verified,
`A11Y-011`..`A11Y-013` added in Build 2, `RESP-003`; catalog 68/57/11/57). Build 3 closes the dialog
story as two independent entries: `A11Y-014` reports a `[role="dialog"]` that declares no accessible
name and/or no `aria-modal`, while `A11Y-015` measures the modal *focus contract* — focus enters, stays
contained, cycles, dismisses on Escape and returns to the opener — as behaviour over real key presses
rather than as markup, so neither dialog check can cover for the other (catalog 70/59/11/59). Build 1
verification PASSED: `npm run typecheck` PASS,
`npm run verify` PASS (65/54/11/54),
`npm run qa:smoke -- --grep "@A11Y|@RESP-003"` PASS (9/9), `npm run qa:all` PASS (240/240,
239 coverage + 1 setup, 0 failed/0 timed out/0 skipped/0 policy violations), black-background
contrast correction PASS, `npm run audit:deps` PASS (0 vulnerabilities, no deps changed),
`git diff --check` PASS — see `documentation/phase-status.md`. Build 2 `npm run typecheck` and
`npm run verify` (68/57/11/57) PASS after the collector restructure; the three new specs
(`@A11Y-011`, `@A11Y-012`, `@A11Y-013`) and the full `qa:all` are operator-pending. Build 3's
`npm run typecheck`, `npm run verify` (70/59/11/59) and
`npm run qa:smoke -- --grep "@A11Y-014|@A11Y-015"` are also operator-pending: the authoring session's
shell was wedged and could not execute any gate.

| Phase | State |
|---|---|
| 0 — Feasibility | **complete.** Chromium runs on the development machine; environment verdict recorded |
| 1 — Test infrastructure | **complete.** Catalog-plus-specs harness on the repo-owned placeholder page; green without Cohabit knowledge |
| 1.5 — Provable detection | **complete.** Deliberate defect detection, shared diagnostics/dataset fixtures, run-manifest contract, a11y/response foundations, console-error capture |
| 2 — Cohabit-facing contracts | **complete.** No-fake-auth contract, auth-reuse opt-in gate, read-only production health suite (HEALTH-001..003); eligibility, allowlist, history-writer and evidence-policy boundaries enforced and pinned by INFRA-* tests |
| 3 — Executable specification | **certified** 2026-09-19 — full `npm run ci` green on this host (`qa:all` 98/98, 0 policy violations) |
| 4 — CI/CD activation | **complete.** First real GitHub Actions run recorded (run 35365221584); frozen baseline commit `5a5451a` with run `35372685579`; chromium, Firefox and WebKit verdicts recorded on the runner |
| 5 — Optional enrichment | **freeze-verified.** All six standalone builds complete: CI browser caching, metrics/alerting hooks, failure clustering, flake analytics, SLO/defect-density analytics, trend threshold policy |
| 6 — Quality Intelligence dashboard | **complete.** Read-only QI dashboard: SLO/error budget, policy/rollback, metrics store, deterministic recommendations, test-risk & anomaly views (Builds 6.1–6.4) |
| 6.5 — Visual dashboard intelligence | **complete and verified.** Risk-by-domain heatmap, anomaly badges, trend/metrics sparklines, responsive rendering, EN/FR coverage — `qa:all` green; baseline commit `98cedac` |
| 7 — Launch Readiness | **certified / frozen.** Verification/certification phase (not feature development) on baseline `98cedac`; verification gates WS-1..WS-10 **PASS**; final documentation commit freezes Phase 7 — see `documentation/phase-status.md` |
| 8 — Failure recurrence intelligence & completion close-out | **COMPLETE.** Build 8.1: deterministic cross-run recurrence (NEW / RECURRING / RECOVERED) derived from the immutable failure-cluster records, via `npm run failures:recurrence` and an EN/FR dashboard subsection — `AF-002`, ADR-0032; additive, on-demand, not part of `npm run ci`. Phase 8.2: final completion gate + documentation close-out on baseline `135b8fe`, capability-matrix endpoint reached — see `documentation/phase-status.md` |
| 9 — Visual regression testing | **COMPLETE / VERIFIED.** Thresholded pixel-diff against committed, operator-reviewed reference snapshots under `tests/**/*-snapshots/` (ADR-0033); VISUAL-002 + RESP-002; 10 committed reference PNGs; an intentional padding change produced visual failures with diff artifacts and restoration returned the visual smoke suite to 7/7 pass; `npm run visual:update` — see `documentation/phase-status.md` |
| 10 — Automated coverage expansion | **COMPLETE / VERIFIED.** `METRICS-002` pins the alert-evaluation engine (`reporting/metrics-alerts.ts`, ADR-0034); the seven `planned` Cohabit entries became `blocked` with machine-checkable gate conditions (§11 of `documentation/cohabit-integration-prerequisites.md`); catalog 50/41/9/41; `qa:all` 189 passed; `metrics:alerts` no alerts fired — see `documentation/phase-status.md` |
| 11 — Performance testing | **COMPLETE (Builds 1–4).** Synthetic, real-data and dashboard-route performance measurement of the QA Lab's own engines plus the hardened regression decision/gating layer (`npm run perf:measure` / `perf:real-data` / `perf:dashboard`): pure evidence engines + ratio verdicts pinned by `PERF-001`..`PERF-005`, ADR-0035..0038, `artifacts/perf/` evidence; catalog 55/46/9/46; operator-run gate pending at authoring time — see `documentation/phase-status.md` |
| 12 — Advanced accessibility (dependency-free) | **COMPLETE (Build 1, verified); Builds 2 and 3 implemented.** Deterministic accessibility semantics over repository-owned furniture: advanced collector (`helpers/a11y-advanced.ts`) adds twelve kinds to the A11Y baseline (Build 1: eight kinds + the shared RESP-003 responsive floor — overflow, 44px/24px touch targets; Build 2: duplicate ids, aria-hidden widgets holding focusable content, aria-expanded/aria-controls consistency; Build 3: incomplete modal-dialog semantics) proven sharp in both directions, alongside a keyboard-driven modal-dialog focus contract (focus enters, stays contained, cycles, dismisses on Escape, returns to the opener) measured as behaviour rather than markup, so neither dialog check can cover for the other; A11Y-002..008 + A11Y-011..013 + A11Y-014 + A11Y-015 + RESP-003, ADR-0039, catalog 70/59/11/59 (2 manual by design, 9 blocked); Build 1 verification PASSED: typecheck PASS, verify PASS (65/54/11/54), `qa:smoke --grep "@A11Y|@RESP-003"` PASS (9/9), `qa:all` PASS (240/240, 239+1, 0 failed/0 timed out/0 skipped/0 policy violations), black-background contrast correction PASS, `audit:deps` PASS (0 vulnerabilities, no deps changed), `git diff --check` PASS; Build 2 typecheck PASS and verify PASS (68/57/11/57), three new specs operator-pending elsewhere; Build 3 typecheck/verify/smoke operator-pending (authoring shell wedged); axe-core stays deferred (ADR-0002) — see `documentation/phase-status.md` |

Nothing here has ever contacted Cohabit. See `documentation/phase-status.md` for the per-phase
evidence, and `documentation/environment-findings.md` for the measured environment verdict.

## Current Inventory (Verified)

| Item | Count |
|---|---|
| Catalog entries | 90 |
| Automated | 79 |
| Blocked | 9 |
| Manual | 2 |
| Discovered specification files | 79 |
| Drift (catalog vs specs) | 0 |

**Note on historical counts:** The Phase status table above records test counts *at the time each phase was certified*. Those numbers (e.g., 240/240, 189/189, 172/172) are historical snapshots and do not reflect the current catalog state, which is shown in the table above.

**Browser test limitation:** The current Alpine/musl host cannot run Playwright Chromium (glibc-based). Browser-dependent tests must be executed on a compatible host (Debian/Ubuntu/CentOS, or GitHub Actions CI). The placeholder server and static checks work on any Node 22+ platform.

**Placeholder server:** The harness includes a self-contained placeholder page at `scripts/serve-local-placeholder.ts`. It serves:
- A minimal HTML page with interactive controls (positive control for health probes)
- A tiny JSON API at `/api/echo` (used by health and fault-injection tests)
- Origin: `http://127.0.0.1:4173` (constant `PLACEHOLDER_ORIGIN` in `configuration/environments.ts`)

The placeholder server is started automatically by Playwright's `webServer` feature when the run targets the placeholder origin (see `configuration/web-server.ts`). It is never reused across runs — a pre-existing listener on the port fails loudly instead of being adopted.

## Getting Started

**First time (after cloning):**
```bash
./setup
```

**Everyday:**
```bash
./qa-lab
```
This starts the dashboard at `http://127.0.0.1:4180` and attempts to open it in your browser.

Local runs need **no secrets and no Cohabit URL**: the smoke suite targets this repository's own placeholder page. See `.env.example` for every configuration variable.

Use `npm run discover` to check for catalog/spec drift before authoring new tests.

## Commands

| Command | What it does |
|---|---|
| `npm run dashboard` | Open the local read-only dashboard (status, latest run, coverage, history, browsers, environment) — see `documentation/operator-guide.md` |
| `npm run report` | Print the latest run's report in the terminal |
| `npm run qa:smoke` | Smoke suite on the plain chromium project |
| `npm run qa:phase15` | Phase 1.5 spec subset only (`@phase15` tag) |
| `npm run qa:health:prod-dry-run` | Production read-only health suite against the placeholder origin (ack + host allowlist set; exercises the restricted-evidence production path with no Cohabit URL) |
| `npm run qa:auth` | Auth-reuse variant (runs the setup project as a dependency) |
| `npm run qa:all` | Every project configured for this host |
| `npm run ci` | The full pipeline except the suite: typecheck, verify, browser verdicts, policy gate |
| `npm run preflight` | What a run would do right now, without running anything |
| `npm run verify` | Catalog, ID, artifact-hygiene and history-write isolation checks |
| `npm run history:report` | Evidence history rollup. Informational: exits 0; add `-- --fail-on-failures` to gate on the latest execution run, `-- --since=<date>` to scope it |
| `npm run history:repair` | History integrity repair. Dry run by default; `-- --apply` removes only dangling entries |
| `npm run trend:report` | Trend report over recorded execution runs. Add `-- --baseline=<runId>` for a pinned comparison and `-- --since=<date>` to scope it |
| `npm run defect:export` | Tracker-neutral defect export (JSON + Markdown) under `artifacts/defects/` |
| `npm run backup` | Local artifact backup to `artifacts/backups/<timestamp>` with a SHA-256 manifest |
| `npm run restore` | Verified restore of a backup. Add `-- --from=<dir>`, `-- --into=<dir>` and `--force` to overwrite |
| `npm run catalog:report` | Coverage: total QA coverage vs automation coverage |
| `npm run probe:browsers` | Record which browsers can actually launch here |
| `npm run inspect:env` | Record the environment (distro-agnostic, installs nothing) |
| `npm run typecheck` | Static typecheck of the TypeScript sources |
| `npm run audit:deps` | Dependency audit, high severity and above fails |
| `npm run baseline:capture` | Capture visual-regression baselines |
| `npm run ci:static` | Static gate: typecheck + catalog verification + dependency audit |
| `npm run metrics:record` | Record the latest run immutably into the metrics store |
| `npm run metrics:alerts` | Evaluate the metrics alert rules and write alert artifacts |
| `npm run ci:metrics` | Compose metrics record + alert evaluation |
| `npm run failures:cluster` | Deterministically cluster failed executions by normalized signature into immutable per-run records |
| `npm run failures:recurrence` | Deterministic cross-run recurrence report (NEW / RECURRING / RECOVERED) over the cluster records |
| `npm run perf:measure` | Synthetic timing evidence for QA-Lab engines (recurrence, clustering, alerts) with ratio verdicts under `artifacts/perf/`; add `-- --baseline=<path>` to compare |
| `npm run flake:analytics` | Flake-rate analytics over recorded runs (with optional quarantine review) |
| `npm run slo:report` | SLO / observed defect-density analytics report |
| `npm run ai:policy` | Trend threshold / rollback-review policy report |
| `npm run catalog:export` | Export the catalog in a documented exchange format |

## How this project is built

Three rules shape the architecture more than any other decision:

**1. Automated tests never mutate production — structurally.** Mutating tests are classified in the
catalog, excluded at plan time so they are never scheduled, refused by a runtime guard should one
ever execute, and rejected by the catalog verifier if anyone marks one production-eligible. There is
no override. Production is limited to a read-only health suite, which exists now
(`HEALTH-001..003`) and runs against the placeholder origin until a real Cohabit URL is supplied. A
test also only ever runs against environments it declares in the catalog — the declared set is
load-bearing, not metadata (`INFRA-010` pins this).

**2. Evidence is a liability as well as an asset.** Traces are treated as secret regardless of what
is stripped from them, because they embed the DOM, network bodies and browser storage. Rich evidence
is therefore confined to environments with synthetic data, and production emits text-only outcomes.
That restriction is *enforced*, not documented: captured console/network payload is withheld at the
point of capture where the policy forbids it, and evidence Playwright produces whatever the policy
says — the `error-context` DOM snapshot written for every failure — is removed at the end of a
restricted run and named in the summary. Manifest failure records point at the evidence that
actually exists, as artifacts-relative paths, and say plainly when nothing was retained.
Artifacts are never committed, and verification fails if one is — the artifact-commit guard itself
fails closed when Git state cannot be read, so it cannot silently skip itself.

**3. A green test that checks nothing is the worst outcome.** Locators are checked not to match
everything, diagnostics capture is checked in both directions, and tests that assert isolation exist
alongside tests that would catch isolation failing. Guards are verified by trying to defeat them.
The production health checks are probes in `helpers/health-probe.ts` rather than inline assertions
precisely so that the same code can be run against deliberately broken harness pages: `HEALTH-001`
and `HEALTH-002` are the positive control and `INFRA-015` is the negative one, so a green health run
is evidence about the target rather than about the check.

## Layout

```
configuration/   typed environment, risk policy, artifact policy, project matrix, run planner
test-cases/      the catalog: stable IDs, statuses, risk classification (source of truth)
tests/           executable specs — one test case per file, tagged with its catalog ID
fixtures/        the guarded test object every spec imports
test-data/       deterministic synthetic data factories and harness pages
helpers/         focused detection and utility modules (a11y findings, health probes, the single Cohabit auth adapter)
reporting/       the run manifest, the evidence history store and its single-writer boundary
dashboard/       the local read-only operator dashboard (zero-dependency HTTP server + web client)
scripts/         environment inspection, verification, preflight, probe, local server
documentation/   decisions, policies, findings, phase status
```

## Documentation

| Document | Contents |
|---|---|
| `documentation/adding-tests.md` | How to add a new catalog test correctly — catalog entry, spec, verifier contract, safety rules |
| `documentation/operator-guide.md` | How to open the dashboard, run the suite and read results honestly — written for a non-developer operator |
| `documentation/decisions.md` | ADR log — why chromium locally and Firefox/WebKit in CI, and how to reverse it |
| `documentation/phase-status.md` | Per-phase goals, exit criteria and the evidence for them |
| `documentation/health-readiness.md` | Every health/readiness assertion classified as verified, partially verified, unverified or blocked |
| `documentation/environment-findings.md` | The measured Phase 0 environment verdict |
| `documentation/artifact-policy.md` | Artifact sensitivity classes and what may be produced where |
| `documentation/authentication.md` | What is built, what is missing, and the rules for session state |
| `documentation/ci.md` | The pipeline, its artifact rules and its unverified claims |
| `documentation/evidence-history.md` | The evidence history store: single-writer boundary, isolation rule, run classification and repair policy |
| `documentation/open-decisions.md` | Resolutions deferred until a real Cohabit connection, CI provider or remote exist |

## Requirements

Node 22+ with `tsx` installed (TypeScript scripts run via the `tsx` runner; there is no build step) and a Playwright-supported platform.
Development happens on Debian 13 arm64 under PRoot on an Android tablet — a constraint that shaped
several decisions, all recorded in the documents above rather than left as folklore.
