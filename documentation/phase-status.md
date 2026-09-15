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

## Phase 1.5 — Provable detection · COMPLETE

**Goal:** prove the harness *detects* defects rather than only passing against a healthy page,
reuse that detection through shared fixtures, expand catalog coverage across domains and
categories, and pin the run-manifest contract by test. No Cohabit connection, no new dependencies.

### Deliverables

| Deliverable | Where |
|---|---|
| Deliberately defective harness page (unlabeled control, unnamed button, heading jump, console-error control) | `test-data/pages/defective.html` |
| Shared diagnostics fixture (console, page errors, failed requests, observed traffic) | `fixtures/diagnostics.ts`, registered in `fixtures/test.ts` |
| Dataset fixture composing factory guarantees per worker | `fixtures/dataset.ts`, registered in `fixtures/test.ts` |
| Dependency-free accessibility finding collector, exercised in both directions | `helpers/a11y-detect.ts` + `A11Y-001` |
| Pure, tested run-manifest builder; reporter delegates to it | `reporting/manifest.ts`, `INFRA-006` |
| Response-header observation foundation (presence and absence assertable) | `INFRA-007` |
| Diagnostics fixture hears a deliberate console error | `INFRA-008` |
| Responsive matrix reaches the page | `RESP-001` |
| Dataset fixture composes end to end | `DATA-002` |
| Catalog grown from 5 to 11 automated entries across domains INFRA/DATA/A11Y/RESP and categories smoke/security/error-handling/responsive/accessibility | `test-cases/`, `npm run catalog:report` |
| Phase-1.5 spec subset script | `npm run qa:phase15` (`--grep @phase15`) |
| Scoping decision recorded | `documentation/decisions.md` (ADR-0002: axe-core deferred to Phase 3) |

### Exit criteria — met

Verified externally on 2026-09-15 (shell tooling was unavailable during authoring, so the green run
was executed and recorded outside the authoring environment).

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **met** |
| `npm run verify` passes | **met** — catalog reports 11 automated entries across domains INFRA/DATA/A11Y/RESP |
| `npm run preflight` passes | **met** |
| Full smoke suite green (`npm run qa:smoke`) | **met** — 11 passed, exit 0 |
| Phase 1.5 subset green (`npm run qa:phase15`) | **met** |
| Adversarial proof: defects surface on the defective page while the healthy page stays clean, including the deliberate console error being heard | **met** — in-suite adversarial coverage: `A11Y-001` records every planted defect kind on the defective page while the healthy placeholder stays clean; `INFRA-008` hears the deliberate console error |

### Rules this phase respects

No Cohabit traffic, no cloud or external services, no new runtime dependencies, harness-owned
furniture only, and the deliberate-defect page remains scoped to the placeholder origin
(`127.0.0.1:4173`). No security posture is asserted for Cohabit anywhere; INFRA-007 proves
mechanism, not product expectations.

---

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

## Phase 2 foundation — Cohabit-facing contracts · IN PROGRESS

**Goal:** pin the contracts that will govern the first real Cohabit runs, without connecting to
Cohabit. No Cohabit URL was used, nothing was logged into, and no Cohabit behaviour was assumed.

| Deliverable | Where |
|---|---|
| No-fake-auth contract pinned by test: `createRealSession()` throws; no non-local environment can establish a session until a real implementation exists, even with the explicit opt-in | `INFRA-009`, `helpers/cohabit/auth-adapter.ts` |
| `COHABIT_AUTH_REUSE` becomes an explicit, validated future opt-in (invalid values warned; `local` no-op; non-local refused because `REAL_LOGIN_IMPLEMENTED` is false) | `configuration/env.ts`, `configuration/auth.ts`, `configuration/environments.ts`, `.env.example`, `documentation/authentication.md` |
| Production read-only health suite: reachability / degenerate-document (`HEALTH-001`), usable clean page (`HEALTH-002`), production configuration contract (`HEALTH-003`) | `test-cases/catalog/health.ts`, `tests/smoke/HEALTH-001.spec.ts`, `tests/smoke/HEALTH-002.spec.ts`, `tests/smoke/HEALTH-003.spec.ts` |
| Production configuration path exercised end to end against the placeholder origin (ack + host allowlist + restricted evidence, no auth reuse) | `npm run qa:health:prod-dry-run` |
| Unresolved operational decisions recorded instead of assumed | `documentation/open-decisions.md` |
| Eligibility enforces the catalog `environments` set; the verifier invariant requires `productionSafe` entries to declare production explicitly, pinned adversarially | `configuration/risk.ts`, `configuration/plan.ts`, `fixtures/safety-guard.ts`, `scripts/verify-catalog.ts`, `INFRA-010` |

The catalog is now **16 automated entries** (11 from Phase 1.5 + `INFRA-009` + `HEALTH-001..003` +
`INFRA-010`).

### Final hardening — implemented and verified

Four structural defects found during the Phase 0–2 audit are fixed without changing any safety rule:

| Defect | Fix | Enforced/pinned by |
|---|---|---|
| **C1** — the catalog `environments` field was inert metadata; a `local`-only test could run against another environment | `evaluateEligibility` now refuses any environment outside the declared set (both branches); verifier validates non-empty, known sets; `productionSafe` requires an explicit `production` declaration | `configuration/risk.ts`, `scripts/verify-catalog.ts`, `INFRA-010` |
| **C2** — the artifact-tracking check degraded to a warning when Git state was unreadable | the guard fails closed: unreadable Git state is a defect, not a skipped check (ADR-0005) | `scripts/verify-catalog.ts` |
| **H1/H2** — test-ID parsing was duplicated in four places; plan `excluded` mixed policy exclusions with non-automated entries | one canonical ID parser (`test-cases/domains.ts`); `RunPlan` separates `excludedByPolicy` (automated, policy-blocked) from `nonAutomatedCases` (not automated yet), and the run manifest records both lists separately | `test-cases/domains.ts`, `fixtures/safety-guard.ts`, `reporting/manifest.ts`, `scripts/verify-catalog.ts`, `configuration/plan.ts`, `INFRA-006` |
| **Phase 3/4 forward-fixes** — `COHABIT_QA_RUN_SEED` wired through typed configuration into the dataset fixture; `COHABIT_ALLOWED_HOSTS` is now mandatory for every non-local environment (ADR-0006) | run seed: default `phase-1-5-default-run`, blank treated as unset, pinned by `DATA-002`; allowlist: `ConfigurationError` on missing/mismatch for test/staging/beta/production, `local` stays the documented warning-only exception, pinned by `HEALTH-003` | `configuration/env.ts`, `configuration/environments.ts`, `fixtures/dataset.ts`, `DATA-002`, `HEALTH-003` |

### Exit criteria — met (verified 2026-09-15)

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **met** — exit 0 |
| `npm run verify` passes | **met** — 16 automated catalog entries certified; fail-closed artifact-commit guard exercised |
| `npm run preflight` passes | **met** — policy gate, run banner, browser-launch verdicts |
| Full smoke suite green (`npm run qa:smoke`) | **met** — 21/21 (16 catalog entries; some specs run more than one test) |
| Phase-1.5 subset green (`npm run qa:phase15`) | **met** — 12/12 |
| Health prod dry-run green (`npm run qa:health:prod-dry-run`) | **met** — 4/4, with 13 unsafe entries excluded (only HEALTH-001..003 are production-eligible) |
| Auth harness green (`npm run qa:auth`) | **met** — 2/2 |
| Chromium launch/render verdict recorded | **met** — probe and placeholder-server render pass |
| No policy violations in the run manifest | **met** — 0 |
| Git-state verification explicit (the repository's real history is intact; no baseline rewrite) | **met** — history untouched; a single verification commit pending |

### Deliberately not done (final hardening)

No Cohabit connection, no real login, no Firebase/Cloud Run/billing/dashboard or external service, no
new runtime dependencies, no commit/push, and no `git init` or history rewrite — the repository's
established Git history is untouched. Fields with explicit roadmap purpose (`regression` status,
`QaWorker` slot/pid/retry) were documented rather than removed, per the "document before deleting"
rule; genuinely dead code (`parseTestId`, `AUTH_DOC_PATH`, `describeProfiles`) was removed.

---

## Next: Phase 2 real connection prerequisites

The foundation above was deliberately built with none of these; the *connection* cannot start until
they are supplied:

1. a non-production **base URL** for Cohabit;
2. the **sign-in flow** and how synthetic test accounts are provisioned (see the checklist in
   `documentation/authentication.md`);
3. the **role model**, so role-boundary tests use real roles;
4. any Cohabit **documentation** (features, routes, acceptance criteria) to seed the catalog —
   otherwise it grows from behaviour observed in the UI, which is slower and less complete.
