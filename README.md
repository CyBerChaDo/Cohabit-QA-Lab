# Cohabit QA Lab

An independent quality-assurance and testing system that answers one question about a separate
application:

> Does Cohabit behave correctly, safely, accessibly, responsively and reliably for its users?

**Cohabit is not in this repository.** It is a large AI-assisted full-stack application developed
separately, and it is the *system under test*. This project is not a rewrite, not a second Cohabit,
and contains none of its source. The QA Lab tests Cohabit from the outside — through real browser
interactions, with API-level and security verification where appropriate.

## Status

| Phase | State |
|---|---|
| 0 — Feasibility | **complete.** Chromium runs on the development machine; environment verdict recorded |
| 1 — Test infrastructure | **complete.** 5 catalog entries, three consecutive green runs, no flakes |
| 1.5 — Provable detection | **complete.** 11 automated checks: deliberate defect detection, diagnostics/dataset fixtures, run-manifest contract, a11y/response foundations, console-error capture |
| CI | **verified on a real GitHub Actions runner** — run 35365221584 (commit 7e82ebd), SUCCESS; chromium, Firefox and WebKit verdicts recorded on the runner |
| 2 — Cohabit basics | **foundation complete** (exit criteria met, verified 2026-09-15 — see `documentation/phase-status.md`). No-fake-auth contract, auth-reuse opt-in gate and a placeholder-only production health suite are built and hardened (23 automated checks total); the real connection stays blocked on a base URL, the sign-in flow and the role model |
| 2 — hardening | **implemented and verified.** Catalog `environments` is enforced by eligibility, the artifact-tracking guard and the host allowlist fail closed for non-local environments, run-seed and plan-exclusion accounting were hardened (INFRA-010 pins eligibility; HEALTH-003 pins the allowlist); persistent history has one writer and a static isolation guard (INFRA-014 pins the boundary); the production health checks are proven in both directions (INFRA-015 pins the negative control, and every branch documented in `documentation/health-readiness.md` — non-200, cross-origin and confusable-origin, no-response, two headings, silent capture — is exercised by a harness control), and evidence retention follows the artifact policy (INFRA-016 pins it); gate green — smoke 48/48, production dry-run 4/4 (only HEALTH-001..003 are production-eligible; SEC-001 is scoped out until its baseline is calibrated against a real target), 0 policy violations |

Nothing here has ever contacted Cohabit. See `documentation/phase-status.md` for the per-phase
evidence, and `documentation/environment-findings.md` for the measured environment verdict.

## Quick start

```bash
npm ci
npx playwright install --with-deps      # browsers plus system libraries
npm run qa:smoke                        # the smoke suite (26 automated checks, chromium, no configuration needed)
```

Local runs need **no secrets and no Cohabit URL**: the smoke suite targets this repository's own
placeholder page. See `.env.example` for every configuration variable.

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

Node 22+ (TypeScript runs directly, so there is no build step) and a Playwright-supported platform.
Development happens on Debian 13 arm64 under PRoot on an Android tablet — a constraint that shaped
several decisions, all recorded in the documents above rather than left as folklore.
