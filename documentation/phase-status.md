# Phase status

A phase is complete when its exit criteria pass with recorded evidence — not when its files exist.
This is the durable record of that judgement.

---

## Phase 0 — Feasibility · COMPLETE

**Goal:** answer whether this exact Free Buff / Linux environment can reliably run Playwright tests.

**Verdict:** yes. Chromium launches in 1032 ms and renders in 121 ms with no extra flags.

| Criterion | Evidence |
|---|---|
| Environment inspected and recorded | `artifacts/env/env-report.json`, `npm run inspect:env` |
| Minimal scaffold, dependency count stated | 0 runtime dependencies; 3 dev-only |
| `tsc --noEmit` exits 0 | `npm run typecheck` |
| Browser launch verdict recorded | `artifacts/env/browser-launch-report.json` |
| Smoke test exits 0 | `npm run qa:smoke` |
| Repeat runs green, zero retries | 3 consecutive `--repeat-each=3` runs, 9/9 passed |
| Timings recorded | per-test median ≈710 ms; run ≈2.3 s single, ≈6.5 s triple |
| Failure-only artifacts | green run emits no screenshots/traces; failing run emits screenshot + error context |
| No external host referenced | only `127.0.0.1:4173` (repo-owned placeholder) |
| Findings document | `documentation/environment-findings.md` |

Full detail, including the browser dependency findings and the "not proven" list:
`documentation/environment-findings.md`.

---

## Phase 1 — Test infrastructure · COMPLETE

**Goal:** a trustworthy harness on the repository's own placeholder page, requiring no Cohabit
knowledge and no Cohabit connection.

### Deliverables

| Deliverable | Where |
|---|---|
| Configuration layer (the only reader of `process.env`) | `configuration/` |
| Run planner + banner + risk engine | `configuration/plan.ts`, `banner.ts`, `risk.ts` |
| Catalog with stable IDs, statuses and dual coverage reporting | `test-cases/`, `npm run catalog:report` |
| Safety guard enforced at runtime and statically | `fixtures/safety-guard.ts`, `npm run verify` |
| Failure-focused evidence + run manifest | `reporting/run-manifest-reporter.ts`, `documentation/artifact-policy.md` |
| Deterministic synthetic data toolkit | `test-data/factories/synthetic.ts` |
| Auth-reuse plumbing (deliberately scoped) | `tests/setup/auth.setup.ts`, `documentation/authentication.md` |
| Browser execution decision, enforced | `documentation/decisions.md` (ADR-0001) |

### Exit criteria

| Criterion | Status | Evidence |
|---|---|---|
| A small, reliable smoke suite | **met** | 5 catalog entries, all automated: `INFRA-001`, `INFRA-002`, `INFRA-004`, `INFRA-005`, `DATA-001` |
| All specs green in one run | **met** | `npm run qa:all` → 5 passed, exit 0 |
| All specs green in isolation | **met** | each spec runs independently; no cross-test state (INFRA-001 asserts clean context) |
| Zero flakes across three consecutive runs | **met** | 3 × `qa:all`: 5/5 passed each time, 0 flaky, 0 retries |
| Banner shows correct environment and risk | **met** | `npm run preflight` → environment, host, execution host, projects, setup projects, risk classification |
| No artifacts on a green run | **met, with one documented exception** | no screenshots/traces/video; the auth setup project deliberately writes one A3-class `storageState` file when the authenticated variant runs (see `documentation/authentication.md`) |
| Verification commands pass | **met** | `npm run typecheck`, `npm run verify`, `npm run preflight` |
| No Cohabit connection | **met** | every test targets `127.0.0.1:4173`; the real auth adapter throws rather than pretending |

### Guards verified by attempting to defeat them

A guard that has never failed is an assumption, so each was tested by breaking it:

| Guard | How it was tested | Result |
|---|---|---|
| Auth reuse is scoped, not ambient | applied `storageState` to the plain project | **INFRA-001 failed** with "session state leaked into a project that did not opt into it" |
| Catalog verifier rejects drift | spec binding an unknown ID | **rejected** |
| Artifacts are never committed | artifact force-staged into git | **rejected** |
| Production mutation is impossible | mutating test marked `productionSafe` | **rejected** |
| Production runs are read-only | production run plan | 0 runnable tests, exclusions listed, no browser launched |
| Browser availability | enabled Firefox locally while the probe records it as failing | **run aborted before launch** with the missing libraries named |
| Matrix cannot contradict ADR-0001 | removed a deferral cost; enabled a local browser the machine cannot start | **both fired** |

### Deliberately not done in Phase 1

No Cohabit connection, no authentication implementation, no real entity factories (Cohabit's data
model is unknown), no responsive matrix, no accessibility layer, no security probing, no dashboard, no
page objects. Page objects in particular are still unjustified: five harness tests do not establish the
repetition that an abstraction needs to earn its place.

---

## CI — brought forward from Phase 4

The roadmap placed CI wiring in Phase 4. It was pulled forward because the Phase 1 suite made it
nearly free: the tests target the repository's own placeholder server, so the pipeline needs **no
secrets** and is green from its first run. Waiting would only have delayed the point at which the
project proves it can run unattended.

Two things it delivers now rather than later:

1. **The Firefox and WebKit matrix** — ADR-0001 assigns both to a remote host, and a Linux x64 runner
   runs them natively, so the decision's payoff is realised instead of remaining theoretical.
2. **An enforced gate on every change** — typecheck, catalog verification, browser launch verdicts and
   the policy gate all run before the suite, so a broken catalog or an unrunnable browser stops the
   pipeline rather than being discovered in test failures.

Security rules and the unverified-claims list are in `documentation/ci.md`. In short: metadata
evidence uploads on every run, failure evidence uploads only on failure, and `storageState` (A3) is
never uploaded.

---

## Next: Phase 2 prerequisites

Phase 2 cannot start until these are supplied:

1. a non-production **base URL** for Cohabit;
2. the **sign-in flow** and how synthetic test accounts are provisioned (see the checklist in
   `documentation/authentication.md`);
3. the **role model**, so role-boundary tests use real roles;
4. any Cohabit **documentation** (features, routes, acceptance criteria) to seed the catalog —
   otherwise it grows from behaviour observed in the UI, which is slower and less complete.
