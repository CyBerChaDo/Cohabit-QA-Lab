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

## Phase 2 foundation — Cohabit-facing contracts · COMPLETE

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

The catalog was **16 automated entries** at this point in the phase (11 from Phase 1.5 +
`INFRA-009` + `HEALTH-001..003` + `INFRA-010`); the hardening sections below added the rest, and the
exit criteria table records the durable final counts.

### Final hardening — implemented and verified

Four structural defects found during the Phase 0–2 audit are fixed without changing any safety rule:

| Defect | Fix | Enforced/pinned by |
|---|---|---|
| **C1** — the catalog `environments` field was inert metadata; a `local`-only test could run against another environment | `evaluateEligibility` now refuses any environment outside the declared set (both branches); verifier validates non-empty, known sets; `productionSafe` requires an explicit `production` declaration | `configuration/risk.ts`, `scripts/verify-catalog.ts`, `INFRA-010` |
| **C2** — the artifact-tracking check degraded to a warning when Git state was unreadable | the guard fails closed: unreadable Git state is a defect, not a skipped check (ADR-0005) | `scripts/verify-catalog.ts` |
| **H1/H2** — test-ID parsing was duplicated in four places; plan `excluded` mixed policy exclusions with non-automated entries | one canonical ID parser (`test-cases/domains.ts`); `RunPlan` separates `excludedByPolicy` (automated, policy-blocked) from `nonAutomatedCases` (not automated yet), and the run manifest records both lists separately | `test-cases/domains.ts`, `fixtures/safety-guard.ts`, `reporting/manifest.ts`, `scripts/verify-catalog.ts`, `configuration/plan.ts`, `INFRA-006` |
| **Phase 3/4 forward-fixes** — `COHABIT_QA_RUN_SEED` wired through typed configuration into the dataset fixture; `COHABIT_ALLOWED_HOSTS` is now mandatory for every non-local environment (ADR-0006) | run seed: default `phase-1-5-default-run`, blank treated as unset, pinned by `DATA-002`; allowlist: `ConfigurationError` on missing/mismatch for test/staging/beta/production and for any `local` run aimed at a non-placeholder host, while `local` keeps the documented warning-only exception only while it targets the QA Lab placeholder origin, pinned by `HEALTH-003`/`INFRA-013` | `configuration/env.ts`, `configuration/environments.ts`, `fixtures/dataset.ts`, `DATA-002`, `HEALTH-003` |

### Exit criteria — met (verified 2026-09-15)

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **met** — exit 0 |
| `npm run verify` passes | **met** — 23 automated catalog entries certified (32 total); fail-closed artifact-commit guard exercised |
| `npm run preflight` passes | **met** — policy gate, run banner, browser-launch verdicts |
| Full smoke suite green (`npm run qa:smoke`) | **met** — 48/48 (23 catalog entries; some specs run more than one test) |
| Phase-1.5 subset green (`npm run qa:phase15`) | **met** — 12/12 |
| Health prod dry-run green (`npm run qa:health:prod-dry-run`) | **met** — 4/4, with 13 automated entries excluded by policy at the recorded run (the catalog then held 16 automated entries; the production-eligible set is unchanged and remains exactly HEALTH-001..003) |
| Auth harness green (`npm run qa:auth`) | **met** — 2/2 |
| Chromium launch/render verdict recorded | **met** — probe and placeholder-server render pass |
| No policy violations in the run manifest | **met** — 0 |
| Git-state verification explicit (the repository's real history is intact) | **met** — frozen baseline commit 557368f recorded as already pushed |

The counts above are the final hardened state and match the figures restated at the end of this
phase section and in the README: **23 automated catalog entries (32 total)** and a **48/48** smoke
suite, with a 12/12 Phase-1.5 subset, a 4/4 production dry-run and a 2/2 auth harness.

### History and reporting hardening — implemented and verified

The evidence history store was made single-writer without changing the store's engine, the manifest
schema or the repair semantics:

| Change | Enforced/pinned by |
|---|---|
| `reporting/history-boundary.ts` owns the production history directory and the single recording entry point `recordRunToHistory`, which refuses a manifest with no run id or a non-absolute spec path | `INFRA-014` |
| The maintenance accessor used by `history:report` and `history:repair` is typed without `recordManifest` and is a wrapper, so the writer is absent at runtime too | `INFRA-014` (compiler and runtime assertion) |
| A pure isolation rule names any test, fixture or probe that reaches the production default; `npm run verify` fails the build on it | `reporting/history-boundary.ts`, `scripts/verify-catalog.ts`, `INFRA-014` |
| `history:report` is informational (exits 0); `--fail-on-failures` gates on the most recent execution run only; `--since=<date>` scopes the summary and the gate | `reporting/history.ts`, `documentation/evidence-history.md` |
| Zero-test invocations are classified separately from execution runs and retained as evidence, never counted as runs | `INFRA-014` |

### Detection hardening — the production health checks are proven in both directions

`HEALTH-001` and `HEALTH-002` are the only checks eligible to run against a real Cohabit
environment, and they had never been shown to fail: a healthy placeholder made them green and
nothing demonstrated that a maintenance page, an empty application shell or a page throwing console
errors would be caught. Their checks now live in `helpers/health-probe.ts` as findings rather than
inline assertions, so the identical code is exercised in both directions:

| Direction | Where | Result |
|---|---|---|
| Positive control — a healthy target reports nothing | `HEALTH-001`, `HEALTH-002` | **met** |
| Negative control — an HTTP 200 blank stub (empty title, no heading, no landmark, no control) is reported in full | `INFRA-015`, `test-data/pages/degenerate.html` | **met** |
| Negative control — a structurally healthy page with a console error and an aborted request is reported on diagnostics alone | `INFRA-015`, `test-data/pages/unhealthy.html` | **met** |

The failed request is produced by Playwright aborting it, so no external host is contacted. Pinned
by `INFRA-015`.

### Evidence governance — the artifact policy is enforced, not just documented

The artifact policy stated which evidence each environment may produce and `assertPolicyCoherent`
proved the policy object coherent, but coherence is not enforcement. Two concrete gaps were closed:

| Gap | Fix | Enforced/pinned by |
|---|---|---|
| Playwright writes an `error-context.md` (DOM snapshot, A2) for every failure whatever the policy says, so a restricted run left A2 evidence on disk and in the failure-evidence upload path | Forbidden classes are removed at the end of the run, confined to the artifacts root, and named in the summary | `reporting/evidence.ts`, `reporting/run-manifest-reporter.ts`, `INFRA-016` |
| Captured console text and request URLs were retained everywhere, and the production-safe health probe formats them into its failure message, which lands in the shareable manifest | Retention is derived from the policy and applied where capture happens: the event is still counted, the payload is withheld | `fixtures/diagnostics.ts`, `fixtures/test.ts`, `INFRA-016` |
| A failed test had no pointer to its own artifacts (`evidencePaths` was always empty) | Records carry artifacts-relative paths for evidence that exists, and the summary states explicitly when nothing was retained and which classes the policy collects | `reporting/run-manifest-reporter.ts`, `INFRA-016` |

The health/readiness assertions were also audited and classified as verified, partially verified,
unverified or blocked in `documentation/health-readiness.md`, with the two most likely false alarms
against a real target recorded as open decision 5. No new health claim was invented.

Every branch of the health probes that `documentation/health-readiness.md` had classified as
partially verified or unverified is now exercised by a harness control in `INFRA-015`: the non-200
branch (the harness server's own 404), the cross-origin branch (a route fulfilled on a second
loopback port, so no connection is attempted), the confusable-origin branch (a route fulfilled on a
second port whose address merely begins with the allowed origin, so the same-origin check is proven
structural rather than a string prefix), the no-response branch (an aborted navigation hands the
probe `null`), the more-than-one-heading branch (`test-data/pages/dual-heading.html`, healthy in
every other respect), and the silent-capture branch (a diagnostics instance attached after the load
finished, contrasted against the capture that observed it). No production code changed and no new
safety rule was introduced; the probes were already sharp — now that sharpness is proven rather
than assumed.

The catalog now has **23 automated entries** (32 total) and the smoke suite is **48/48**.

---

## Phase 3 — Executable specification · CERTIFIED

**Goal:** close the remaining P0/P1 standalone capabilities, prove the Section C gate
items with recorded evidence, and deliver the final report — entirely within this
standalone Lab, exercising only its own machinery.

**Certified on 2026-09-19** by a fully green `npm run ci` on this host — the Section C gate
below is the record.

### Deliverables

| Deliverable | Where |
|---|---|
| Dependency audit wired into the static gate | `package.json` (`audit:deps`, `ci:static`), `.github/workflows/qa.yml`, ADR-0008 |
| Git-history secret scan as verify check #14 (fail-closed) | `scripts/verify-catalog.ts`, ADR-0016 |
| Full 3×7 Chromium viewport matrix enabled locally (decision 6) | `configuration/projects.ts`, `playwright.config.ts`, ADR-0009 |
| Trend reporting engine, CLI and dashboard panels | `reporting/trend.ts`, `scripts/trend-report.ts`, `dashboard/server.ts` (`/api/trend`), `dashboard/web/app.js` |
| Defect handoff export (JSON + Markdown, tracker-neutral) | `reporting/defect-export.ts`, `scripts/defect-export.ts`, ADR-0011 |
| Backup and restore with manifest verification | `reporting/backup.ts`, `scripts/backup.ts`, `scripts/restore.ts`, `tests/smoke/OPS-002.spec.ts`, ADR-0012 |
| Synthetic-data ownership, leasing and teardown verification | `test-data/factories/synthetic.ts`, `fixtures/dataset.ts`, `fixtures/test.ts`, `tests/smoke/DATA-003.spec.ts`, ADR-0013 |
| Bilingual dashboard EN/FR panels | `dashboard/web/app.js`, `dashboard/web/index.html`, ADR-0018 |
| New catalog entries and specs | `test-cases/catalog/{network,visual,operations}.ts`, `test-cases/domains.ts`, `tests/smoke/{INFRA-017,NETW-001,VISUAL-001,OPS-001,OPS-002,OPS-003,DATA-003}.spec.ts` |
| ADRs and open-decision resolutions | `documentation/decisions.md` (ADR-0007 … ADR-0021) |

### Section C gate (items proven)

| Criterion | Status |
|---|---|
| `npm run ci:static` green | **PASS** — typecheck, verify and audit:deps all green; audit reports 0 vulnerabilities |
| `npm run probe:browsers` green | **PASS** — every browser required on the local host launches (ADR-0001); Firefox/WebKit verdicts deferred to the CI execution host by ADR-0001 |
| `npm run preflight` green (expect ~7 enabled projects) | **PASS** |
| `npm run qa:all` green | **PASS** — 98/98 coverage tests; 0 failed, 0 timed out, 0 skipped; 1/1 setup task; 0 policy violations |
| Single-ID catalog bindings + `@phase3` + guarded `fixtures/test.ts` imports | **PASS** — enforced by `scripts/verify-catalog.ts`; `npm run verify` green in the same run |
| ≥2 history runs | **PASS** — history report generated from recorded runs |
| `npm run trend:report` with `--baseline` and `--since` | **PASS** — executed in the certified run |
| Dashboard trend panels EN/FR | **PASS** — dashboard verified; trend panels render in both languages (ADR-0018) |
| Backup/restore drill (OPS-002) | **PASS** — backup + verified restore drill succeeded (ADR-0012) |
| Every P0/P1 F column ✅ or ⚪-by-ADR | **PASS** — matrix §3 audit: zero non-✅/⚪ P0/P1 framework rows |

### Certification record

Certified on 2026-09-19 by a successful full `npm run ci` on this host:

| Step | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `npm run probe:browsers` | PASS — all browsers required locally launch; Firefox/WebKit correctly deferred to CI per ADR-0001 |
| `npm run preflight` | PASS |
| `npm run qa:all` | **98/98** coverage tests passed · 0 failed · 0 timed out · 0 skipped · 1/1 setup task passed · 0 policy violations |

The same certified record incorporates the completed Phase 3 evidence: history report, trend
`--baseline`/`--since` comparison, defect export, backup, restore drill, and dashboard verification.

### Exit criteria — met (certified 2026-09-19)

- No Cohabit connection; every test targets `127.0.0.1:4173` (placeholder).
- No commit, push, or `git init` / history rewrite; repository history untouched.
- `npm run qa:all` certified green on this host (98/98; 0 failed, 0 timed out, 0 skipped,
  0 policy violations) — evidence in the certification record above.
- Defect export is tracker-neutral; no Cohabit URLs, selectors, credentials or APIs
  appear anywhere in the work.
- Firefox/WebKit launch verdicts are deferred to the CI execution host by recorded decision
  (ADR-0001), so they are complete-on-CI, not missing.

### Deliberately not done (Phase 3)

No CI execution on a runner (Phase 4), no scheduling/alerting (AC ⚪-by-ADR — ADR-0021), no axe-core
(ADR-0002/0007), no speculative API or business-flow harness (D: ADR-0020; P/Q/E: ADR-0017),
no dashboard commits/pushes, and no contact with any external application.

### Counts

The catalog grew from 32 entries (23 automated) at Phase 2 to **35 entries (26 automated)**
with the NETW, VISUAL and OPS domains. The smoke suite stays bounded (98/98 recorded in the
certified run; `qa:all` runs every project configured for this host) and no per-viewport spec
is duplicated.


### Deliberately not done (final hardening)

No connection to any external application, no real login, no external service, provider or billing
surface, no new runtime dependencies, no commit/push, and no `git init` or history rewrite — the
repository's established Git history is untouched. Fields with explicit roadmap purpose (`regression`
status, `QaWorker` slot/pid/retry) were documented rather than removed, per the "document before
deleting" rule; genuinely dead code (`parseTestId`, `AUTH_DOC_PATH`, `describeProfiles`) was removed.

---

## Phase 4 — CI/CD activation · COMPLETE

**Goal:** execute `qa.yml` on a real runner, record launch verdicts for chromium, Firefox and WebKit
(ADR-0001), and prove A0/A1-only uploads — standalone infrastructure, with no external application.

### Step 7 — first verified real GitHub Actions run · COMPLETE

The first real run is recorded — the verification step that `documentation/ci.md` explicitly reserved
until a runner existed.

| Fact | Value |
|---|---|
| Run | GitHub Actions run **`35365221584`** |
| Commit | `7e82ebd` |
| Workflow | `.github/workflows/qa.yml` |
| Job | "verify and run the suite" |
| Runner | GitHub-hosted **`ubuntu-latest`** (real CI execution host) |
| Job result | **SUCCESS** |
| Browser launch verification | **passed on the CI runner** — every browser the CI host enables starts there; ADR-0001's launch-verdict condition now has a real recorded verdict |
| Full QA suite | **passed** on the runner |
| Uploaded artifacts | exactly **one**: `qa-run-metadata` |
| Downloaded artifact, verified content | `run-manifest.json`, `env/browser-launch-report.json`, `results/results.json` |
| Failure-evidence artifact | **not produced** on the green run |
| A0/A1 green-run confinement | **proven by the artifact evidence** — metadata only; no A2 failure evidence, no A3 |

The GitHub Actions UI reported **one non-blocking Node.js 20 deprecation warning and one
`ubuntu-latest` migration notice** on this run; neither caused a failure.

### Exit criteria status

| Criterion | Status |
|---|---|
| `qa.yml` executes on a real runner | **verified** — run `35365221584`, job result SUCCESS |
| Launch verdicts recorded for chromium, Firefox and WebKit on the CI host (ADR-0001) | **verified** — `probe:browsers` green on the runner; verdicts recorded in `env/browser-launch-report.json` inside the downloaded artifact |
| Full suite green on the runner | **verified** |
| A0/A1-only uploads proven | **verified** — exactly one artifact (`qa-run-metadata`) holding the three expected metadata files; no `qa-failure-evidence` |
| Open decisions 1, 2, 4 (retention, visibility, provider) | **resolved** — ADR-0022 |

### Deliberately not done (this step)

No application or test implementation changed, the workflow was not modified, no dependencies were
added, caching was not started, close-out completed and recorded below, external-app integration was not
reintroduced, and no broad audit was performed. The Phase 3 local certification (98/98, 0 policy
violations) is unchanged; its counts still describe the local host.

### Close-out preparation (this step) — documentation only

The remaining Phase 4 work is documentation-only. This step:

1. **Made stale and contradictory documentation current** — `documentation/operator-guide.md`,
   `documentation/qa-lab-capability-matrix.md`, `documentation/decisions.md` and the README status
   row/count were corrected. No code, test, configuration, `package.json` or workflow file changed;
   the QA Lab stays fully standalone and no external application is involved.
2. **Defines the frozen baseline without a circular requirement.** The **candidate freeze commit**
   is the revision containing this documentation cleanup once the final local verification below is
   green. That candidate commit must then receive a **successful GitHub Actions run**; the pair of
   that commit and its run becomes the **frozen Phase 4 baseline**. The close-out record (Step 9) is
   written only afterwards and documents that baseline — it does not require the final HEAD to
   already contain a recorded run id.
3. **DoD items 11 and 12 are now complete.** The operator bring-up evidence (11) and the
   fully ticked definition-of-done checklist, including the close-out record (12), are
   recorded in the close-out section below.

### Final verification commands (operator, on the cleaned tree)

```bash
npm ci
npm run ci:static       # typecheck + verify + audit:deps
npm run probe:browsers  # local chromium verdict; Firefox/WebKit are runner-verified
npm run preflight
npm run qa:all
```

Once these are green the operator names the candidate freeze commit; a subsequent successful GitHub
Actions run against it fixes that commit/run as the frozen Phase 4 baseline. That step is now
complete: all five commands returned green, and commit `5a5451a` received GitHub Actions run
`35372685579` (**SUCCESS**).

### Close-out · COMPLETE

Phase 4 is closed and its baseline is frozen at commit `5a5451a`.

| Fact | Value |
|---|---|
| Frozen commit (Phase 4 baseline) | `5a5451a` |
| GitHub Actions run | `35372685579` |
| Final CI status | **green / SUCCESS** |
| Final local gate rollup | green (`npm ci`, `npm run ci:static`, `npm run probe:browsers`, `npm run preflight`, `npm run qa:all`) |
| Artifact | `qa-run-metadata` |
| Artifact SHA-256 | `4d9d0ca5ba3c821797b48e64fbce47d0fedd8d36e3598ff693ca52bcfe561d04` |
| DoD §9 items 11 and 12 | complete |

Firefox and WebKit **cannot launch locally** because of missing local system dependencies;
both were successfully verified on the GitHub Actions runner. This is expected and is **not**
an unresolved Phase 4 defect — it was the original design decision recorded in ADR-0001
(Firefox/WebKit assigned to the remote/CI host).

### v1.0.0 verification run

| Fact | Value |
|---|---|
| Workflow run | `36979733180` |
| Commit | `efd6c67235bd5fd0b31aaa1c512344d46fb1c432` |
| Result | 747 passed, 12 failed |
| Status | CI is **NOT green** — the 12 failures are the four known visual divergences across Chromium, Firefox, and WebKit (RESP-002, VISUAL-002 default, VISUAL-002 details-expanded, VISUAL-002 echo-submitted); snapshots/tests were intentionally unchanged and no new functional regression was found |

Nothing in this roadmap names an external application.

---

## Phase 5 — optional enrichment · FREEZE-VERIFIED

**Goal:** enrich the standalone QA Lab with optional, provider-agnostic capabilities —
never definition-of-done, never a new external claim. Every item follows the existing
freeze protocol (candidate commit → successful GitHub Actions run → close-out record).
See `documentation/decisions.md` **ADR-0023** for the recorded decision.

### Ordered backlog (P-deferred)

| Order | Item | Standalone? | Notes |
|---|---|---|---|
| 1 | CI browser-download caching | yes | `~/.cache/ms-playwright`, version-keyed; `probe:browsers` still fails-closed — **COMPLETE (BUILD 1)** |
| 2 | Metrics store + alerting hooks (Z) | yes | self-hosted, no provider — **COMPLETE (BUILD 2)**; commit `f8c713d`; GitHub Actions run `35392679944` (SUCCESS) |
| 3 | Failure clustering / trending (AF) | yes | deterministic exact-signature clustering — **COMPLETE (BUILD 3)**; commit `d4eff89`; GitHub Actions run `35398793006` (SUCCESS) |
| 4 | Flake-rate analytics + quarantine (AG) | yes | uses existing `flaky` marking — **COMPLETE (BUILD 4)**; freeze-verified by GitHub Actions run `35405892257` (job `105795459009`) |
| 5 | SLO / defect-density analytics (AH) | yes | depends on AF/AG data — **COMPLETE (BUILD 5)**; freeze-verified by GitHub Actions run `35408665229` (job `105803625786`) |
| 6 | Trend threshold / rollback comparison policy (AI) | yes | depends on AH — **COMPLETE (BUILD 6)**; freeze-verified by GitHub Actions run `35463894172` (job `105952496113`) |


### Deliberately not in Phase 5

- **AC scheduling / unattended monitoring** — target-gated; no real target exists
  (ADR-0021). Reopened only by a recorded ADR against a supplied target.
- **Open decision 5** (health-assertion calibration) and **open decision 6** (SEC-001
  calibration) — both need a real external system-under-test; remain ⚪-by-ADR.
- **Any external-application integration** — permanently out of scope (ADR-0021).

### Phase 5 freeze baseline

The Phase 5 freeze baseline is the final candidate implementation commit that received
the successful freeze CI run:

| Evidence | Value |
|---|---|
| Freeze baseline commit | `9612f60` |
| Commit message | Complete BUILD 6 trend threshold rollback-review policy |
| GitHub Actions run | `35463894172` |
| Freeze verification job | `105952496113` |
| GitHub Actions status | SUCCESS / green |
| Phase 5 status | **FREEZE-VERIFIED** |

The later documentation-only close-out record does not replace this baseline. Phase 5
remains optional enrichment and is **not** definition-of-done.

### Final Phase 5 disposition

All six ordered standalone enrichment items are complete and freeze-verified.

- **BUILD 1:** CI browser-download caching — complete.
- **BUILD 2:** Metrics store + alerting hooks (Z) — complete and verified.
- **BUILD 3:** Failure clustering (AF) — complete and verified.
- **BUILD 4:** Flake-rate analytics + quarantine (AG) — freeze-verified.
- **BUILD 5:** SLO / observed defect-density analytics (AH) — freeze-verified.
- **BUILD 6:** Trend threshold / rollback-review comparison policy (AI) — freeze-verified.

No scheduler, unattended monitor, external telemetry provider, automatic rollback,
production mutation, or external-application integration was introduced.

---

## Phase 6 — Quality Intelligence dashboard · COMPLETE

**Goal:** expose the existing AI/trend-policy signals in a dedicated read-only dashboard
section — no new policy engine, no new data store.

### Deliverables

| Deliverable | Where |
|---|---|
| Quality Intelligence API route | `dashboard/server.ts` (`/api/quality-intelligence`, `buildQualityIntelligenceState()`) |
| Quality Intelligence dashboard panel | `dashboard/web/index.html` (`#quality-intelligence`), `dashboard/web/app.js` (`renderQualityIntelligence`, `qualityIntelligenceNode`) |
| Bilingual EN/FR translations | `dashboard/web/app.js` (`sec.qualityIntelligence.*`, `quality.*`, `quality.policy.*`, `quality.failureGate.*`, `quality.slo.*`) |
| ADR-0029 recorded | `documentation/decisions.md` |

### Exit criteria

| Criterion | Status |
|---|---|
| `GET /api/quality-intelligence` returns valid `QualityIntelligenceState` | **verified** — RISK-001 + full suite |
| Dashboard renders `#quality-intelligence` section | **verified** — RISK-001 + full suite |
| `npm run ci:static` green | **verified** |
| `npm run verify` green (catalog + catalog check #15) | **verified** |

### Context

The AI domain (BUILD 6 / ADR-0028) produces deterministic trend-policy signals via
`buildTrendPolicy`, `evaluateHistoryFailureGate`, and the fixed 99% SLO. Phase 6 adds a
dedicated dashboard view of these existing signals — baseline vs current pass rate,
threshold breaches, rollback-review state, catalog comparison counts, and failure gate
status. The dashboard reuses the existing server route and types; no new policy engine is introduced.

### Build 6.1 — Panel De-clutter + Required Verification · COMPLETE

**Goal:** improve the existing Quality Intelligence presentation without creating a new
engine or store — visual de-clutter only.

| Change | Where | Verification |
|---|---|---|
| Split QI panel into **A. SLO / Error Budget** and **B. Policy / Rollback** subsections, keep trend, flake, clusters, alerts available, preserve `section-subhead` visual language and EN/FR `TRANSLATIONS` | `dashboard/web/app.js` (`quality.section.slo`, `quality.section.policy`, `qualityIntelligenceNode` `section-subhead`) | `tests/smoke/AI-001.spec.ts` — Build 6.1 subsection + fail-closed tests |
| Verify `buildQualityIntelligenceState()` fail-closed for 0, 1, 2+ execution runs and malformed/missing optional data (defect density, clusters, alerts) | `dashboard/server.ts:644` (`executionEntries.length < 2` early return, `current===undefined||baseline===undefined` guard, best-effort `try/catch` for `defectDensity`/`failureClusters`/`alerts`, outer `catch` → `available:false`) | Same AI-001 Build 6.1 tests + `npm run typecheck`/`verify` |
| No change to `reporting/trend.ts`, `trend-policy.ts`, `slo.ts`, `failures.ts`, `flake.ts` — reuse only | — | `npm run qa:smoke` / `qa:all` green |

Deliberately not done: new AI provider, LLM summarization, scheduling, notifications, external services, new persistent store, auto-quarantine/rollback, production mutation, separate page.

### Build 6.2 — Metrics Store Visibility · COMPLETE

**Goal:** expose the existing `reporting/metrics.ts` time-series in the existing `GET /api/quality-intelligence` response and render it in the dashboard — reuse only, no new engine/store.

| Change | Where | Verification |
|---|---|---|
| `dashboard/server.ts` imports `MetricsStore` + `METRICS_DIR`, extends `QualityIntelligenceState` with `metrics: {points: Array<{runId,passed,failed,evaluated}>} | null`, loads via `MetricsStore.loadRecords()` fail-closed (`try/catch`, unseeded → `null`) and exposes through existing `GET /api/quality-intelligence` | `dashboard/server.ts:61,72,604,660,780,792,803` |
| `dashboard/web/app.js` adds `quality.metrics.*` EN/FR keys and renders Metrics History subsection inside QI (`section-subhead` + `tableWrap` `th.runId`/`evaluated`/`passed`/`failed`, recent 10, empty `muted` warning) | `dashboard/web/app.js:316,707,2147` |
| No `reporting/metrics.ts` change, no threshold/policy change, no dependencies, keep A/B intact | — | `tests/smoke/AI-001.spec.ts` metrics assertion + `npm run typecheck`/`verify` |

Fail-closed: unseeded/missing store → `metrics: null` + dashboard shows `quality.metrics.empty` muted warning, no fabricated data. Read-only, no production mutation.

### Build 6.3 — Deterministic QA Recommendations (AI-Ready, Safety-Controlled) · COMPLETE

**Goal:** synthesize existing QA evidence into deterministic, evidence-backed, actionable recommendations — reuse only, no new analytics engine, no new store, AI-ready but deterministic by default.

| Change | Where | Verification |
|---|---|---|
| New `reporting/recommendations.ts` `buildRecommendations(QI)` — pure, deterministic, separates `observedFacts` vs `interpretation`, `costCents=0`, `aiAssisted=false`, `MAX_RECOMMENDATIONS=5`, safety `RECOMMENDATIONS_ENABLED=true`, `AI_ASSIST_ENABLED=false`, `AI_COST_CENTS_LIMIT=0`, fail-closed when QI unavailable | `reporting/recommendations.ts:1` |
| `dashboard/server.ts` extends `QualityIntelligenceState` with `recommendations: Array<{id,kind,severity,title,description,observedFacts,interpretation,evidence,costCents,aiAssisted,createdAt}> | null`, loads via `buildRecommendations({policy,failureGate,slo,failureClusters,alerts,metrics,trend})` best-effort, exposes through existing `GET /api/quality-intelligence` | `dashboard/server.ts:62,643,782,817,829` |
| `dashboard/web/app.js` adds `quality.recommendations.*` EN/FR keys and renders Recommendations subsection inside QI (`section-subhead` `QA Recommendations` + `grid` `card-tone-bad/warn/info` with `observedFacts` vs `interpretation` + `cost/aiOff`, empty `muted` warning) | `dashboard/web/app.js:321,718,2208` |
| No `reporting/*` engine change, no threshold change, no dependencies, keep A/B + Metrics intact, local-first/read-only | — | `tests/smoke/REC-001.spec.ts` + `tests/smoke/AI-001.spec.ts` metrics/recommendations assertions + `npm run typecheck`/`verify` |

Safety: `AI_ASSIST_ENABLED=false` default, `AI_COST_CENTS_LIMIT=0`, no paid/cloud, no production mutation, degrades gracefully to deterministic `cost 0` when no provider; `observedFacts` never generated, `interpretation` clearly separated. Read-only, no scheduling, no notifications, no external services.

### Build 6.4 — Test-Risk & Anomaly Intelligence · COMPLETE

**Goal:** add deterministic, evidence-backed per-test risk scoring and trend/metrics anomaly detection using existing QA evidence — reuse only, no new store, AI-ready but deterministic by default.

| Change | Where | Verification |
|---|---|---|
| New `reporting/risk.ts` `buildRiskScores(history)` + `detectAnomalies(trend,metrics)` — pure, deterministic, `RISK_SCHEMA_VERSION=1`, `MAX_RISK=100`, `PerTestRisk {catalogId,riskScore 0-100,severity,factors,observedFacts,interpretation,evidence,costCents=0,aiAssisted=false}` reusing `flakeRate` `reporting/flake.ts`, `regressionCount` `reporting/trend.ts`, `defectDensity` `reporting/slo.ts`, `trendSlope`/`evaluated` variance | `reporting/risk.ts:1` |
| `dashboard/server.ts` extends `QualityIntelligenceState` with `risks: PerTestRisk[]|null, anomalies: Anomaly[]|null`, loads via `buildRiskScores(entries)` + `detectAnomalies(trend.points, metrics.points)` best-effort fail-closed, exposes through existing `GET /api/quality-intelligence` | `dashboard/server.ts:63,643,782,829` |
| `dashboard/web/app.js` adds `quality.risk.*`/`quality.anomaly.*` EN/FR keys and renders Top 3 Risks (`card-tone-bad/warn/info` `riskScore` + `observedFacts` vs `interpretation`) and Anomalies (`tableWrap` `kind/runId/observed/expected`) inside QI, reuse `section-subhead`/`grid`/`card` | `dashboard/web/app.js:326,728,2215` |
| New domain `RISK` + catalog `RISK-001` + `tests/smoke/RISK-001.spec.ts` (schema, deterministic, evidence reuse, observedFacts vs interpretation, empty-history degrade, anomaly detection, catalog binding, QI exposes risks/anomalies) | `test-cases/domains.ts:41`, `test-cases/catalog/risk.ts:1`, `test-cases/index.ts:22,37` |

Safety: deterministic, `cost 0`, `aiAssisted false`, no paid/cloud, no production mutation, local-first/read-only, no new dependency, keep A/B + Metrics + Recommendations intact.

### Build 6.5 — Visual Dashboard Intelligence · COMPLETE

Implemented and verified visual intelligence enhancements for the read-only Quality Intelligence dashboard.

Delivered:
- Risk-by-domain heatmap using existing risk and catalog data.
- Anomaly badges across relevant history/trend views.
- Lightweight metrics and trend sparklines.
- Responsive/mobile-safe rendering.
- EN/FR translation coverage.
- Deterministic BUILD 6.5 smoke coverage added to `RISK-001`.

Verification:
- `npm run typecheck` — PASS
- `npm run verify` — PASS
- `npm run qa:smoke -- --grep RISK-001` — 14/14 PASS
- `git diff --check` — PASS
- `npm run audit:deps` — 0 vulnerabilities
- `npm run qa:all` — 161/161 Playwright tests PASS

No backend engines, thresholds, policies, catalog contracts, dependencies, AI settings, or production systems were changed.

---

## Phase 7 — Launch Readiness · CERTIFIED

**Goal:** verify and certify the Lab for launch. Phase 7 is a **verification/certification phase, not a
feature-development phase**: no new capabilities are built here. Each workstream below is a
verification gate whose exit criterion is recorded evidence. **WS-1..WS-10 are PASS** and Phase 7 is
**certified**; the final documentation commit freezes the standalone QA Lab on baseline `98cedac`.

### Baseline

Phase 7 starts from the current verified **Phase 6.5 dashboard baseline `98cedac`**. The historical
Phase 4 freeze baseline `5a5451a` remains exactly as recorded in the Phase 4 close-out above and is
**not** a target to restore or reset to; no rollback to `5a5451a` has been performed.

| Fact | Value |
|---|---|
| Current HEAD / Phase 7 starting baseline | `98cedac` (Phase 6.5 dashboard baseline) |
| Working tree | only the two intended documentation files (`README.md`, `documentation/phase-status.md`) remain as pre-commit Phase 7 evidence/freeze changes; `git diff --check` clean; nothing else changed |
| Historical Phase 4 freeze baseline (preserved) | `5a5451a` |

### Current evidence already verified

| Check | Result |
|---|---|
| `node --check dashboard/web/app.js` | PASS |
| `git diff --check` | PASS |
| `npm run ci` | PASS |
| Full local `qa:all` | **161/161 PASS** — 0 failed, 0 timed out, 0 skipped |
| Policy violations | 0 |
| `npm audit --audit-level=high` | 0 vulnerabilities |
| `npm run verify` | PASS |
| `npm run preflight` | PASS |
| Chromium local runtime | verified |
| Firefox / WebKit | **intentionally CI-only per ADR-0001** — not described as locally operational |
| `VISUAL-001` | 3/3 PASS |
| `AI-001` + `REC-001` + `RISK-001` | 42/42 PASS |

### Workstreams — verification gates (WS-1..WS-10 PASS)

#### WS-1 — Reproducible clean checkout/build

| Field | Value |
|---|---|
| Objective | Prove the repository builds and verifies from a clean checkout by a repeatable procedure |
| Required evidence | Clean-checkout log: `npm ci`, `npm run ci:static`, `npm run preflight`, `npm run qa:all` green on the baseline `98cedac` |
| Status | **PASS** |
| Exit criterion | A recorded clean checkout of `98cedac` reproduces the full local gate green |

**Phase 7 evidence:** clean **detached checkout of `98cedac`**; `npm ci` succeeded; `npm run ci`
passed; full local suite **161/161 Playwright tests passed** with 0 failed / 0 skipped;
`npm audit --audit-level=high` reported **0 vulnerabilities**. Exit criterion met.

#### WS-2 — Real GitHub Actions CI + Firefox/WebKit verification

| Field | Value |
|---|---|
| Objective | Obtain a successful real GitHub Actions run on baseline `98cedac` and record Firefox/WebKit launch verdicts on the CI host per ADR-0001 |
| Required evidence | GitHub Actions run id + SUCCESS on `98cedac`; downloaded `qa-run-metadata` artifact containing `env/browser-launch-report.json` with Firefox/WebKit verdicts |
| Status | **PASS** |
| Exit criterion | Successful CI run on `98cedac` with Firefox/WebKit verdicts recorded on the runner |

**Phase 7 evidence:** the GitHub Actions run for `98cedac` was **confirmed SUCCESS by the operator**.
Firefox/WebKit are **intentionally CI-only per ADR-0001**; local missing browser system dependencies
are expected and are **not** a defect. Exit criterion met.

#### WS-3 — Standalone / security / privacy boundary verification

| Field | Value |
|---|---|
| Objective | Re-verify that the Lab remains standalone: no Cohabit connection, no secrets, safety guard and evidence-policy boundaries intact |
| Required evidence | `npm run verify` green; `npm run preflight` green; safety-guard checks green; recorded statement that no external application was contacted |
| Status | **PASS** |
| Exit criterion | A recorded Phase 7 boundary verification run on `98cedac` shows every boundary check green |

**Phase 7 evidence:** `npm run verify` passed; **no `firebaseio`/`firestore` references** in dashboard
assets; **no external `http`/`https`/`ws`/`wss` URLs** in `dashboard/web`; the dashboard contains only
**GET-style `fetch` calls** and **no POST/PUT/PATCH/DELETE calls**. Exit criterion met.

**Phase 16 amendment (Phase 7 record above unchanged):** as of the Phase 7 baseline the dashboard indeed had no POST calls. Phase 16.1 later added exactly two approved same-origin POST endpoints — `POST /api/run/smoke` (fixed local Chromium smoke trigger) and `POST /api/run/smoke/cancel` — pinned by `OPS-004`; there is still no PUT/PATCH/DELETE and no external URL.

#### WS-4 — Artifact / evidence integrity and retention

| Field | Value |
|---|---|
| Objective | Confirm artifact policy, run-manifest integrity and evidence-history retention behave as documented |
| Required evidence | `npm run verify` green (artifact-commit guard, history-write isolation); `npm run history:report` recorded; artifact-policy checks green |
| Status | **PASS** |
| Exit criterion | Recorded history report and artifact-policy verification green on `98cedac` |

**Phase 7 evidence:** `npm run backup` created **131 files / 9,153,958 bytes**; the backup structure
contains the expected evidence; **no failure-evidence directory** is present in the green snapshot;
the backup-manifest contains **SHA-256 hashes**; checksum verification = **131 files, 0 mismatches**.
Retention and the `qa-run-metadata` / failure-only evidence policy are documented in **ADR-0022**
(14-day retention). Exit criterion met.

#### WS-5 — Fail-closed configuration / environment verification

| Field | Value |
|---|---|
| Objective | Confirm configuration and environment checks fail closed: missing/mismatched allowlist, unreadable Git state and invalid opt-ins are refused, not skipped |
| Required evidence | Fail-closed behaviour exercised (probe/verify/preflight recorded) with the expected refusals observed |
| Status | **PASS** |
| Exit criterion | A recorded exercise shows each targeted fail-closed path refusing correctly on `98cedac` |

**Phase 7 evidence:** missing `COHABIT_ALLOWED_HOSTS` → **refused**; mismatched
`COHABIT_ALLOWED_HOSTS` → **refused**; invalid `COHABIT_PRODUCTION_ACK` → **refused**; all three
failed with `ConfigurationError` **before execution**. Exit criterion met.

#### WS-6 — Dashboard runtime / accessibility verification

| Field | Value |
|---|---|
| Objective | Verify the read-only dashboard runs and its accessibility/visual checks stay green |
| Required evidence | `node --check dashboard/web/app.js` PASS; dashboard smoke coverage green (`VISUAL-001`, `AI-001`, `REC-001`, `RISK-001`) |
| Status | **PASS** |
| Exit criterion | Recorded dashboard runtime + accessibility verification green on `98cedac` |

**Phase 7 evidence:** `VISUAL-001` = **3/3 passed**; previously recorded dashboard
intelligence/accessibility checks = **42/42**; total dashboard gate evidence = **45/45**.
Exit criterion met.

#### WS-7 — Operator documentation / readiness

| Field | Value |
|---|---|
| Objective | Confirm the operator guide matches the current system and is usable for launch |
| Required evidence | Dated operator-guide review record against baseline `98cedac` |
| Status | **PASS** — operator-guide review completed against baseline `98cedac` |
| Exit criterion | A recorded operator-guide audit passes against `98cedac` |

**Phase 7 review record:** `2026-09-23` — **PASS**

Reviewed:
- README documents `npm run dashboard`, `npm run qa:smoke`, `npm run qa:all`, `npm run verify`, and points to the operator guide.
- `documentation/operator-guide.md` documents dashboard startup, read-only behavior, suite execution, result interpretation, refresh behavior, and the port-conflict recovery procedure.
- The guide explicitly preserves the standalone/read-only boundary and does not claim that dashboard results are Cohabit results.
- Current launch-readiness evidence includes `preflight: OK`, `ci:static` PASS, and Gate 6 dashboard checks `45/45` PASS.


#### WS-8 — Recovery / rollback documentation

| Field | Value |
|---|---|
| Objective | Confirm backup/restore and recovery/rollback procedures are documented and drillable |
| Required evidence | Recovery/rollback documentation review record plus a recorded backup/restore drill |
| Status | **PASS** — backup/restore drill completed successfully against baseline `98cedac` |
| Exit criterion | Documented procedures reviewed and a drill recorded green against `98cedac` |

**Phase 7 recovery drill:** PASS — `npm run backup` created a verified 130-file temporary backup; `npm run restore` restored all 130 files into a separate temporary directory with 0 skipped; live artifacts were not modified.

#### WS-9 — Dependency / vulnerability readiness

| Field | Value |
|---|---|
| Objective | Confirm dependency posture is launch-ready with no high/critical vulnerabilities |
| Required evidence | `npm audit --audit-level=high` (0 vulnerabilities) and `npm run ci:static`/`audit:deps` green |
| Status | **PASS** — dependency installation and high-severity audit are green on baseline `98cedac` |
| Exit criterion | Recorded dependency audit green on `98cedac` as part of certification |

**Phase 7 dependency check:** PASS — `npm ci` completed successfully and `npm audit --audit-level=high` reported **0 vulnerabilities**.

#### WS-10 — Final certification + freeze

| Field | Value |
|---|---|
| Objective | Certify all preceding gates and freeze the Phase 7 launch-readiness baseline |
| Required evidence | All WS-1..WS-9 exit criteria met, then a named freeze commit with a successful GitHub Actions run and a close-out record |
| Status | **PASS** |
| Exit criterion | Close-out record naming the Phase 7 freeze baseline after every other workstream has exited |

**Phase 7 certification record:** enabled by WS-1..WS-9 **PASS** recorded above.

- Phase 7 final documentation evidence has been recorded.
- `git diff --check` is clean.
- The only pre-commit changes are the two intended documentation files: `README.md` and
  `documentation/phase-status.md`.
- This commit is the final Phase 7 **certification/freeze** for the standalone QA Lab, freezing
  baseline `98cedac`.
- No application code, tests, workflows, dependencies, configuration, or runtime behavior were
  changed as part of the Phase 7 evidence/freeze work.
- The standalone/read-only/no-Cohabit boundary remains unchanged.
- Firefox/WebKit were **not** locally executed; they remain CI-only per ADR-0001.
- No fresh console-error audit beyond the existing recorded evidence is claimed.
- Exit criterion met: Phase 7 is certified and frozen on `98cedac`.

### Claims this phase does not make

- Firefox/WebKit were **not** locally executed (CI-only, ADR-0001).
- No rollback to `5a5451a` was performed; `98cedac` is the Phase 7 freeze baseline.
- ADRs were **not** freshly revalidated for Phase 7 (ADR-0022 was cited for its retention/evidence policy, not re-audited).
- No fresh console-error audit beyond the existing recorded evidence was performed.

---

## Phase 8 — Failure recurrence intelligence · BUILD 8.1

**Goal:** derive deterministic cross-run failure recurrence (NEW / RECURRING / RECOVERED) from the
already-immutable per-run failure cluster records, exposed as a read-only CLI report and an EN/FR
dashboard subsection.

The previous phase (Phase 7) is **certified / frozen** on baseline `98cedac` and is preserved exactly
as recorded above — no claim in this section rewrites or re-audits the Phase 7 certification.

### Baseline

Phase 8 starts from the verified **Phase 7 freeze baseline `98cedac`**. The historical Phase 4 freeze
baseline `5a5451a` remains preserved. No new persistent store is introduced: the recurrence report is
a pure derived function of `reporting/failures/records/*.json` (ADR-0032).

### Deliverables

| Deliverable | Where |
|---|---|
| Derived recurrence engine (schema 1, 20-row cap, deterministic ordering, fail-closed) | `reporting/failure-recurrence.ts` |
| Read-only CLI (`npm run failures:recurrence`, stdout-only; exit 0 valid/empty, 1 on corruption) | `scripts/failure-recurrence-report.ts` |
| QI state field `recurrence` (fail-closed `null`; derived from immutable records) | `dashboard/server.ts` |
| EN/FR recurrence subsection reusing `section-subhead`/`tableWrap`/`chip`/`muted` | `dashboard/web/app.js` |
| Catalog entry `AF-002` (AF domain, read-only) | `test-cases/catalog/failures.ts` |
| Deterministic smoke spec (10 assertions incl. byte-immutability of source records) | `tests/smoke/AF-002.spec.ts` |
| Dashboard wiring pin (Build 8.1) | `tests/smoke/AI-001.spec.ts` |
| Decision record | `documentation/decisions.md` (ADR-0032) |

### Exit criteria

| Criterion | Status | Evidence |
|---|---|---|
| Recurrence engine derives NEW/RECURRING/RECOVERED deterministically from existing cluster records | **met** | `AF-002` (schema pin, classification, run-count semantics, ordering, empty store) |
| Fail-closed: corrupt or structurally invalid records throw; CLI validates the store first | **met** | `AF-002` fail-closed test; `scripts/failure-recurrence-report.ts` exit-1 path |
| Immutable: deriving the report never rewrites records or the cluster index | **met** | `AF-002` byte-immutability test |
| Dashboard QI exposes `recurrence` fail-closed to `null` and renders EN/FR | **met** | `AI-001` Build 8.1 test; `dashboard/server.ts`, `dashboard/web/app.js` |
| Additive: `npm run ci`, the run plan, quarantine, thresholds and the Phase 7 baseline are untouched | **met** | no CI-gate/scheduler/environment/policy file changed; `failures:recurrence` is on-demand (ADR-0032) |

### Build 8.1 verification — COMPLETE

All Phase 8.1 verification gates executed successfully in the local terminal:

- `npm run typecheck` — **PASS**
- `npm run verify` — **PASS** (`47` catalog entries, `38` automated, `38` spec files)
- `npm run failures:cluster` — **PASS** (`3` runs, `0` failure clusters)
- `npm run failures:recurrence` — **PASS** (schema `1`, `3` runs analysed, empty valid report)
- `npm run qa:all` — **PASS** (`172 passed`, `0 failed`, `0 skipped`)
- `node --check dashboard/web/app.js` — **PASS**
- `npm run preflight` — **PASS**
- `git diff --check` — **PASS / clean**
- `npm run ci:static` — **PASS** (`0` vulnerabilities)

The verification also confirmed that the recurrence report is derived read-only from immutable failure records, the AF-002 contract is green, and no generated failure-store artifacts remain in the working tree. Firefox/WebKit remain CI-only per ADR-0001 and were not locally executed.

---

## Phase 8.2 — Completion close-out · BUILD 8.2

**Goal:** close the standalone QA Lab. Verification + documentation only: reconcile the durable
documents to the executed state, run the final completion gate on the completion baseline, re-tick
the definition-of-done checklist, and declare the capability-matrix endpoint reached.

The certified Phase 7 section above is preserved and untouched. No engine, store, test, dependency,
configuration, workflow or `npm run ci` change is made; ADR-0021 / ADR-0023 deferrals are not
reopened; the Phase 7 freeze baseline `98cedac` and the historical Phase 4 baseline `5a5451a` are
preserved.

### Baseline

| Fact | Value |
|---|---|
| Current HEAD / completion baseline | `135b8fe` |
| Phase 8.1 (prior phase) | complete, verified, recorded above |
| Tree | only the intended Phase 8.2 documentation files change |

### Documentation reconciliation — COMPLETE

| Document | Change |
|---|---|
| `documentation/qa-lab-capability-matrix.md` | actual counts (47 entries / 38 automated); current green record; AI-DASH resolved as verified; ADR range `..0032`; §5 remaining standalone work = none; §8 executed Phase 3 → 8 route with endpoint reached; §9 re-ticked; AS commands count corrected |
| `documentation/ci.md` | stale "BUILD 4 … is not started" removed; BUILD 4/5/6/8.1 recorded complete; AF-002 / ADR-0032 recorded in the AF section |
| `documentation/operator-guide.md` | catalog count corrected to 9 of 47; concise Quality Intelligence panel description added |
| `documentation/phase-status.md` | this close-out record |
| `README.md` | Phase 8 marked complete; commands table/count corrected |

### Final completion gate

The final completion gate for baseline `135b8fe` is the sequence: clean tree + recorded HEAD →
`npm run typecheck` → `npm run verify` → `npm run failures:cluster` →
`npm run failures:recurrence` → `npm run qa:all` → `node --check dashboard/web/app.js` →
`npm run preflight` → `git diff --check` → `npm run ci:static`.

Phase 8.2 final-gate execution was performed directly at baseline `135b8fe` after confirming
the working tree contained exactly the five intended documentation changes. The full verification
chain completed successfully:

- `npm run typecheck` — **PASS**
- `npm run verify` — **PASS** (`47` catalog entries, `38` automated, `9` not automated, `38` spec files)
- `npm run failures:cluster` — **PASS** (`3` runs, `0` failure clusters`)
- `npm run failures:recurrence` — **PASS** (schema `1`, `3` runs analysed, `0` clusters)
- `npm run qa:all` — **PASS** (`172 passed`, `0 failed`, `0 skipped`; manifest `171 passed`, `0` failed, `0` timed out, `0` skipped; flaky `0`)
- `node --check dashboard/web/app.js` — **PASS**
- `npm run preflight` — **PASS**
- `git diff --check` — **PASS / clean**
- `npm run ci:static` — **PASS** (`0` vulnerabilities)

The local run used the documented QA Lab placeholder target `http://127.0.0.1:4173`; no
`COHABIT_BASE_URL` was supplied, and no Cohabit target was contacted. Firefox/WebKit remained
CI-only per ADR-0001 and were not locally executed. No fresh GitHub Actions run or backup/checksum
drill was obtained during this close-out, so neither is claimed as new evidence.

### Outcome

- Capability matrix reconciled and its endpoint declared reached (matrix §8), on completion baseline
   `135b8fe`.
- Definition-of-done checklist re-ticked 12/12 at this close-out (matrix §9).
- Standalone finish line (matrix §1) met: every P0/P1 capability is ✅ or ⚪ with a recorded ADR; a
   fully green standalone run is recorded (`qa:all` 172/172 on `135b8fe`); CI is proven on a real
   runner (Phase 4 `35365221584`, Phase 7); the close-out is recorded here.

---

## Phase 9 — Visual regression testing · BUILD 1 COMPLETE

**Goal:** add thresholded pixel-diff visual regression testing to the standalone QA Lab,
with committed, operator-reviewed reference snapshots and deterministic visual preparation.
Phase 9 extends the existing VISUAL-001 byte-stable engine with `expect(page).toHaveScreenshot()`
comparisons against committed PNG references, without changing the safety guard, catalog
contract, CI upload paths, or any dashboard code.

### Decision record

- **ADR-0033** — Committed reference snapshots under `tests/**/*-snapshots/`; runtime mismatch
  PNGs remain gitignored A1 evidence. Baselines are reference captures (A1), never failure
  evidence. Threshold methodology, update rite, cross-host variance contingency, and
  distinction from runtime failure artifacts are all recorded in `documentation/decisions.md`.

### Deliverables

| Deliverable | Where |
|---|---|
| Visual preparation helper (animation/transition freeze, caret hide, snapshot defaults) | `helpers/visual-regression/stabilize.ts` |
| VISUAL-002 catalog entry (deterministic harness states vs committed snapshots) | `test-cases/catalog/visual.ts` |
| RESP-002 catalog entry (canonical state across all viewport profiles) | `test-cases/catalog/resp.ts` |
| VISUAL-002 spec (default, details-expanded, echo-submitted states) | `tests/smoke/VISUAL-002.spec.ts` |
| RESP-002 spec (canonical state across all viewport profiles) | `tests/smoke/RESP-002.spec.ts` |
| `visual:update` npm script (generate/update snapshots) | `package.json` |
| Verify-catalog guard (no tracked PNG outside `tests/**/*-snapshots/`) | `scripts/verify-catalog.ts` |
| ADR-0033 recorded | `documentation/decisions.md` |
| Documentation updated | `documentation/operator-guide.md`, `documentation/qa-lab-capability-matrix.md`, `documentation/ci.md` |

### Exit criteria — met (verified)

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **PASS** |
| `npm run verify` passes | **PASS** |
| `npm run visual:update` generates snapshots | **met** — 10 committed reference PNGs under `tests/**/*-snapshots/` |
| `npm run qa:smoke` green including VISUAL-002 and RESP-002 | **met** — visual regression proof: an intentional temporary padding change produced visual failures with `-actual/-expected/-diff` artifacts; restoration returned the visual smoke suite to **7/7 pass** |
| No tracked PNG outside `tests/**/*-snapshots/` | **met** — the snapshot-confinement guard passes (`npm run verify`); all 10 committed PNGs live under `tests/**/*-snapshots/` |

### Build 1 verification record

- Visual regression proof: a temporary intentional padding change produced visual failures and
  `-expected/-actual/-diff` artifacts; reverting it returned the visual smoke suite to **7/7 pass**.
- 10 committed reference PNG snapshots exist under `tests/**/*-snapshots/`.
- `npm run typecheck` — PASS.
- `npm run verify` — PASS.
- `git diff --check` — PASS / clean.
- The working tree was clean at the Phase 9 completion point.

### Rules this phase respects

- No new dependencies.
- No dashboard changes (B6 exclusions preserved).
- No Cohabit connection.
- No new safety-guard or catalog contract changes.
- CI upload paths unchanged (ADR-0022 A0/A1-only).
- Runtime failure artifacts remain gitignored A1 evidence.

### Deliberately not done (Phase 9)

No new visual-regression engine, no perceptual pixel-diff policy beyond the measured
threshold, no dashboard changes, no new dependencies, no CI workflow changes, no
Cohabit connection, no commit/push/git history rewrite.

---

## Phase 10 — Automated coverage expansion · BUILD 1 COMPLETE

**Goal:** ratify the nine non-automated coverage gaps (seven `planned` Cohabit entries → `blocked`
with a machine-checkable `blockedReason`, AUTH-002 stays `manual` by design) and add one real
automated test — `METRICS-002`, pinning the metrics alert decision as a pure, deterministic engine
split out of the CLI. No fabrication of external-system behaviour, no new store, no alert-policy
change, and no contact with any Cohabit target.

### Decision record

- **ADR-0034** — Metrics alert evaluation is a pure engine pinned by an automated test. Semantics are
  copied verbatim from the CLI, rules/store/thresholds untouched, delivery stays local-only
  (ADR-0024) and advisory (ADR-0027); `reporting/metrics-alerts.ts` has no file, environment or
  wall-clock access.

### Gate-condition registry

- The seven Cohabit entries that became `blocked` each carry a `blockedReason` naming the real
  blocker and its owning decision record (ADR-0003, ADR-0017, ADR-0020, ADR-0021). The machine-checkable
  mapping of missing input → owning decision → where the earliest automatable step is already
  documented lives in `documentation/cohabit-integration-prerequisites.md` (§11). No provisional
  phase estimate is presented anywhere.

### Deliverables

| Deliverable | Where |
|---|---|
| Pure metrics alert engine (schema normalization, field resolution, comparison, evaluation, exit-code decision) | `reporting/metrics-alerts.ts` |
| Thin `metrics:alerts` CLI delegating to the engine (store validation, committed-at stamp, artifact write) | `scripts/eval-alerts.ts` |
| METRICS-002 catalog entry (METRICS, read-only, automated) | `test-cases/catalog/metrics.ts` |
| METRICS-002 spec (7 tests: schema, resolution, all operators both directions, production rule shapes, exit-code matrix, negative control, catalog binding) | `tests/smoke/METRICS-002.spec.ts` |
| Cohabit catalog status flips: AUTH-001, AUTH-003, PROFILE-001, MATCH-001, LISTING-001, MSG-001, PAY-001, API-001 planned→blocked with exact `blockedReason`s; AUTH-002 stays manual | `test-cases/catalog/cohabit.ts` |
| Gate-condition registry per blocked entry | `documentation/cohabit-integration-prerequisites.md` (§11) |
| ADR-0034 recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix counts, README status, ci.md METRICS section) | `documentation/qa-lab-capability-matrix.md`, `README.md`, `documentation/ci.md` |

### Exit criteria — met (verified)

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **PASS** |
| `npm run verify` passes (blockedReason enforcement; catalog counts **50 entries / 41 automated / 9 not automated / 41 spec files**) | **PASS** — confirmed by `npm run catalog:report`: automated 41, manual 1, blocked 8, planned 0 |
| `npm run qa:smoke -- --grep @METRICS-002` green (7/7) | **PASS** — 7/7 |
| `npm run metrics:alerts` exits 0 against the real store without modifying `reporting/metrics` data | **PASS** — exit 0, no alerts fired |
| `npm run preflight`, `npm run qa:all`, `npm run audit:deps`, `git diff --check` | **PASS** — preflight PASS; `qa:all` **189 passed**, 0 failed, 0 skipped; `audit:deps` 0 vulnerabilities; `git diff --check` PASS / clean |

### Build 1 verification record

All Phase 10 verification gates executed successfully (independent of the authoring session):

- `npm run typecheck` — **PASS**
- `npm run verify` — **PASS**: 50 catalog entries, 41 automated, 9 not automated, 41 spec files
- `npm run catalog:report` — **PASS**: automated 41, manual 1, blocked 8, planned 0
- `npm run qa:smoke -- --grep @METRICS-002` — **PASS**: 7/7
- `npm run metrics:alerts` — **PASS**: no alerts fired
- `npm run preflight` — **PASS**
- `npm run qa:all` — **PASS**: 189 passed
- `npm run audit:deps` — **PASS**: 0 vulnerabilities
- `git diff --check` — **PASS / clean**

### Rules this phase respects

- No new dependencies, no dashboard changes, no CI workflow changes.
- No Cohabit connection, no base URL other than the placeholder, no authentication adapter change.
- No new store and no mutation of `reporting/metrics` rules, store or records.
- No alert-policy, threshold, SLO or safety-guard change; no real rule data touched.
- No commit, push, or git history rewrite.

### Deliberately not done (Phase 10)

No speculative API harness (ADR-0020), no real auth or business-flow automation (ADR-0003/ADR-0017),
no new store, no alert-policy change, no provisioning of Cohabit accounts or sandbox contracts, no
roadmap restart (Phases 11–13 are not implemented, documented or estimated here), and no commit or
push.

---

## Phase 11 — Performance testing · BUILD 1 (C1)

**Goal:** measure the QA Lab's own analytics engines deterministically without inventing any
external-product performance: a pure evidence engine, an on-demand `perf:measure` CLI, and two
pinned smoke tests. Nothing here claims anything about Cohabit; a server/browser target is out of
scope for Build 1.

### Decision record

- **ADR-0035** — The target is the QA Lab itself, synthetic and in-process; sample analysis is a pure
  tested module; verdicts are ratio-based relative to the metric's own earlier size; evidence stays
  local, on-demand and gitignored under `artifacts/perf/`; no store is touched.

### Baseline

| Fact | Value |
|---|---|
| Prior phase | Phase 10 BUILD 1 complete and verified (`qa:all` 189/189) |
| Tree | `reporting/performance.ts`, `scripts/perf-measure.ts`, PERF catalog/specs, package script, ADR-0035, docs reconciliation |
| Coverage after | catalog **52 entries / 43 automated / 9 not automated / 43 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Pure perf evidence engine (schema 1, no I/O/wall clock) | `reporting/performance.ts` |
| Thin `perf:measure` CLI (deterministic in-process benchmarks, evidence write, `--baseline`, exit 0/1) | `scripts/perf-measure.ts` |
| PERF-001 catalog entry (evidence structure, fail-closed construction, wiring) | `test-cases/catalog/performance.ts` |
| PERF-002 catalog entry (median/p95 math, strict ratio boundary) | `test-cases/catalog/performance.ts` |
| PERF-001 spec (8 tests) | `tests/smoke/PERF-001.spec.ts` |
| PERF-002 spec (8 tests) | `tests/smoke/PERF-002.spec.ts` |
| `PERF` domain (controlled vocabulary) | `test-cases/domains.ts` |
| `perf:measure` npm script | `package.json` |
| ADR-0035 recorded | `documentation/decisions.md` |
| Documentation reconciled (README status/commands/table, matrix, this section) | `README.md`, `documentation/qa-lab-capability-matrix.md`, `documentation/phase-status.md` |

### Exit criteria — implementation complete; verification execution pending

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **to be executed by the operator** (authoring shell was wedged; see note below) |
| `npm run verify` passes; catalog counts 52/43/9/43 | **to be executed** |
| `npm run perf:measure` exits 0 with `artifacts/perf/evidence-*.json` and nominal verdicts | **to be executed** |
| `npm run qa:all` green incl. PERF-001/PERF-002 (191/191) | **to be executed** |
| `npm run audit:deps` unchanged; `git diff --check` clean | **to be executed** |

**Blocking note:** at authoring time the session's shell was wedged (even `node --version` timed out),
so no gate could be executed from the session. The verification commands for the operator are the
standard Phase 10 gate plus `npm run perf:measure`: `npm run typecheck` → `npm run verify` →
`npm run catalog:report` → `npm run qa:smoke -- --grep "@PERF-001|@PERF-002"` → `npm run perf:measure`
→ `npm run qa:all` → `npm run audit:deps` → `git diff --check`.

### Rules this phase respects

- No new dependencies; no dashboard, CI-workflow, catalogue-model or verifier changes.
- No Cohabit connection or invented target behaviour; no store, rules, metrics or history touched
  by the benchmarks or the tests.
- `perf:measure` is on-demand like `failures:cluster`; it is not part of `npm run ci`.
- Evidence stays under gitignored `artifacts/perf/`; schema and math are what the tests pin.
- No commit, push, or git history rewrite.

### Deliberately not done (Build 1)

C2 real-data regression timing, C3 dashboard-route latency, any load-testing framework, any target
(server/browser) measurement, and any perf gate inside CI are all out of scope and remain follow-up
builds (C2/C3) per the Phase 11 plan. Versions without the operator-run verification above must not
be described as verified.

---

## Phase 11 — Performance testing · BUILD 2 (C2)

**Goal:** add an advisory wall-clock evidence layer measuring the QA Lab's own reporting operations
against the **current real local data population** — five read-only operations timed on real,
already-recorded data, reusing the C1 evidence engine verbatim. Nothing claims anything about
Cohabit; a server/browser target stays out of scope.

### Decision record

- **ADR-0036** — Five real-data metrics (history report, trend points, failure clustering, metrics
  alerts, verify as an advisory subprocess); dataset fingerprints gate baseline comparisons
  (`dataset differs — skipped`, never a manufactured verdict); advisory exit 0 by default with an
  opt-in `--fail-on-regression`; evidence gitignored under `artifacts/perf/`; C1 CLI byte-identical
  and schema v1 unchanged; no store is written.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 11 BUILD 1 implemented (commit `35a6dc7`; verification operator-pending) |
| Tree | `reporting/perf-real-data.ts`, `scripts/perf-real-data.ts`, PERF-003 catalog/spec, `perf:real-data` script, ADR-0036, docs reconciliation |
| Coverage after | catalog **53 entries / 44 automated / 9 not automated / 44 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Pure real-data contract (fingerprint, datasetsMatch, refusal, descriptors, constants) | `reporting/perf-real-data.ts` |
| Additive optional `dataset` field on the perf environment (schema v1 unchanged) | `reporting/performance.ts` |
| Thin `perf:real-data` CLI (advisory real-data benchmarks, evidence write, `--baseline`, opt-in gate) | `scripts/perf-real-data.ts` |
| PERF-003 catalog entry (real-data contract pinned) | `test-cases/catalog/performance.ts` |
| PERF-003 spec (6 tests) | `tests/smoke/PERF-003.spec.ts` |
| `perf:real-data` npm script | `package.json` |
| ADR-0036 recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, this section) | `documentation/qa-lab-capability-matrix.md`, `documentation/phase-status.md` |

### Exit criteria — implementation complete; verification execution pending

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **to be executed by the operator** (authoring shell was wedged; see Build 1 note) |
| `npm run verify` passes; catalog counts 53/44/9/44 | **to be executed** |
| `npm run qa:smoke -- --grep "@PERF"` green incl. PERF-003 | **to be executed** |
| `npm run perf:measure` still nominal (C1 unchanged) | **to be executed** |
| `npm run perf:real-data` exits 0, prints advisory verdicts, writes `artifacts/perf/evidence-real-*.json`, all `no-baseline` on first run | **to be executed** |
| `npm run perf:real-data -- --baseline=<reference>` compares at the common size; a different dataset prints `dataset differs — skipped` | **to be executed** |
| `npm run qa:all` green with **ACTUAL total reported** (0 failed / 0 timed out) | **to be executed** |
| `npm run audit:deps` unchanged; `git diff --check` clean | **to be executed** |

**Blocking note:** at authoring time the session's shell was wedged (even `node --version` timed out),
so no gate could be executed from the session. The verification commands for the operator are:
`npm run typecheck` → `npm run verify` → `npm run qa:smoke -- --grep "@PERF"` → `npm run perf:measure`
→ `npm run perf:real-data` → `npm run perf:real-data -- --baseline=<reference-file>` →
`npm run qa:all` → `npm run audit:deps` → `git diff --check`.

### Rules this phase respects

- No new dependencies; no dashboard, CI-workflow, catalogue-model or verifier changes; C1's CLI and
  the C1 schema/math are byte-identical and untouched.
- No Cohabit connection or invented target behaviour; the `perf:real-data` script never references
  the history write boundary and writes no history, metrics or failures store — only gitignored
  `artifacts/perf/`.
- Required real-data inputs that are absent, empty or corrupt fail loudly with a non-zero exit;
  nothing is fabricated, and no source data is mutated.
- `perf:real-data` is on-demand like `perf:measure`/`failures:cluster`; it is not part of `npm run ci`.
- No commit, push, or git history rewrite.

### Deliberately not done (Build 2)

C3 dashboard-route latency, any load-testing framework or profiling tooling, any target
(server/browser) measurement, any committed real-data baseline or evidence, and any perf gate inside
CI all remain out of scope and are follow-up work. Versions without the operator-run verification
above must not be described as verified.

---

## Phase 11 — Performance testing · BUILD 3 (C3)

**Goal:** add an advisory wall-clock evidence layer measuring the QA Lab's own read-only dashboard
route — document + static assets + client bootstrap + the `/api/state` round-trip + the synchronous
aggregate render — timed through a real Chromium navigation against the **running** repo dashboard,
reusing the C1 evidence engine and the C2 dataset gates verbatim. Nothing claims anything about
Cohabit; a server/browser target stays out of scope.

### Decision record

- **ADR-0037** — Single `dashboard-route` metric at size `[1]` with `DASHBOARD_READS = 5` measured
  navigations after one excluded warm-up; readiness is `#loading` removed, `#overview` populated, no
  fatal alert, and the quality-intelligence enrichment (which resolves after the readiness point) is
  deliberately excluded; a running repo dashboard is required and a foreign listener is refused via
  the `/api/state` `generatedAt` shape probe; C2 dataset fingerprints gate baselines
  (`dataset differs — skipped`, never a manufactured verdict); the advisory 2x ratio limit is reused;
  evidence gitignored under `artifacts/perf/evidence-dashboard-*.json`; C1/C2 CLIs and schema v1
  untouched; not part of `npm run ci`.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 11 BUILD 2 complete and committed (`ab22eb8`) |
| Tree | `reporting/perf-dashboard.ts`, `scripts/perf-dashboard.ts`, PERF-004 catalog/spec, `perf:dashboard` script, ADR-0037, docs reconciliation |
| Coverage after | catalog **54 entries / 45 automated / 9 not automated / 45 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Pure dashboard-route contract (route, read count, metric set, truthful descriptor, fail-closed inputs) | `reporting/perf-dashboard.ts` |
| Thin `perf:dashboard` CLI (running-dashboard `/api/state` probe, real-data health + fingerprint, warm-up + 5 reads with 30s timeouts, evidence write, `--baseline`, opt-in gate) | `scripts/perf-dashboard.ts` |
| PERF-004 catalog entry (dashboard-route contract pinned) | `test-cases/catalog/performance.ts` |
| PERF-004 spec (6 tests) | `tests/smoke/PERF-004.spec.ts` |
| `perf:dashboard` npm script | `package.json` |
| ADR-0037 recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, this section) | `documentation/qa-lab-capability-matrix.md`, `documentation/phase-status.md` |

### Exit criteria — implementation complete; verification execution pending

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **to be executed by the operator** (authoring shell was wedged; see Build 1 note) |
| `npm run verify` passes; catalog counts 54/45/9/45 | **to be executed** |
| `npm run qa:smoke -- --grep "@PERF"` green incl. PERF-004 | **to be executed** |
| `npm run perf:measure` still nominal (C1 unchanged) | **to be executed** |
| `npm run perf:real-data` still nominal (C2 unchanged) | **to be executed** |
| `npm run dashboard` + `npm run perf:dashboard` exits 0, prints advisory route verdicts, writes `artifacts/perf/evidence-dashboard-*.json` | **to be executed** |
| `npm run perf:dashboard -- --baseline=<reference>` compares at the common size; a different dataset prints `dataset differs — skipped` | **to be executed** |
| `npm run qa:all` green with **ACTUAL total reported** (0 failed / 0 timed out) | **to be executed** |
| `npm run audit:deps` unchanged; `git diff --check` clean | **to be executed** |

**Blocking note:** at authoring time the session's shell was wedged (even `node --version` timed out),
so no gate could be executed from the session. The verification commands for the operator are:
`npm run typecheck` → `npm run verify` → `npm run qa:smoke -- --grep "@PERF"` → `npm run perf:measure`
→ `npm run perf:real-data` → `npm run dashboard` (separate shell) + `npm run perf:dashboard` →
`npm run perf:dashboard -- --baseline=<reference-file>` → `npm run qa:all` → `npm run audit:deps` →
`git diff --check`.

### Rules this phase respects

- No new dependencies; no dashboard, CI-workflow, catalogue-model or verifier changes; C1's and C2's
  CLIs and the C1 schema/math are byte-identical and untouched.
- The dashboard must already be running; the CLI probes `/api/state` and refuses any listener that
  does not prove it is the repo dashboard. The script never references the history write boundary and
  writes no history, metrics or failures store — only gitignored `artifacts/perf/evidence-dashboard-*.json`.
- The timing script never launches the Playwright test runner; a missing/foreign dashboard, a browser
  launch failure, or a readiness timeout fails loudly with a non-zero exit, and required real-data
  inputs that are absent/empty/corrupt fail loudly; nothing is fabricated and no source data is mutated.
- `perf:dashboard` is on-demand like `perf:measure`/`perf:real-data`; it is not part of `npm run ci`.
- No commit, push, or git history rewrite.

### Deliberately not done (Build 3)

Any load-testing framework or profiling tooling, any target (external server/browser) measurement,
any wall-clock dashboard timing inside `qa:all`, any committed dashboard baseline or evidence, and
any perf gate inside CI remain out of scope. Versions without the operator-run verification above
must not be described as verified.

---

## Phase 11 — Performance testing · BUILD 4 (decision/gating hardening)

**Goal:** harden the performance regression DECISION and gating layer into a pinned contract — without
touching any engine, CLI, ratio limit or advisory default. Phase 11 Build 4 adds deterministic
automated coverage for how the thin CLIs decide: the strict ratio boundary at every harness limit,
dataset-refused and no-baseline verdicts that never manufacture a regression, fail-closed malformed
baselines, and the opt-in `--fail-on-regression` exit decision. Nothing claims anything about Cohabit;
no wall clock, browser or CLI is launched by the new tests.

### Decision record

- **ADR-0038** — The decision layer is pinned by PERF-005: strict `>` boundary at ratio limits 8 and 2;
  differing/unproven dataset fingerprints refuse (`dataset differs — skipped`, never a verdict);
  no-baseline never flags; malformed numeric baseline material fails closed on the engine (PerfError,
  never nominal) and the evidence schema version stays contract-pinned to 1 (the CLIs additionally
  refuse a baseline with a non-v1 schemaVersion, verified directly in the inspected scripts); the
  gate is `regression && --fail-on-regression` → exit 1, otherwise advisory exit 0. The CLIs, engines,
  schema v1 and both ratio limits stay byte-identical.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 11 BUILD 3 complete and committed (`b5bc180`) |
| Tree | `tests/smoke/PERF-005.spec.ts`, `test-cases/catalog/performance.ts` (PERF-005), ADR-0038, docs reconciliation |
| Coverage after | catalog **55 entries / 46 automated / 9 not automated / 46 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Decision-hardening spec (nominal, strict boundary, refusal, no-baseline, fail-closed, opt-in gate, catalog binding — 8 tests, pure in-memory) | `tests/smoke/PERF-005.spec.ts` |
| PERF-005 catalog entry (read-only, productionSafe false, tags performance/read-only/regression/phase11) | `test-cases/catalog/performance.ts` |
| ADR-0038 recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, this section) | `documentation/qa-lab-capability-matrix.md`, `documentation/phase-status.md` |

### Exit criteria — implementation complete; verification execution pending

| Criterion | Status |
|---|---|
| `npm run typecheck` passes | **to be executed by the operator** (authoring shell was wedged; see Build 1 note) |
| `npm run verify` passes; catalog counts 55/46/9/46 | **to be executed** |
| `npm run qa:smoke -- --grep "@PERF"` green incl. PERF-005 | **to be executed** |
| `npm run perf:measure` / `perf:real-data` / `perf:dashboard` still nominal (C1/C2/C3 unchanged) | **to be executed** |
| `npm run qa:all` green with **ACTUAL total reported** (0 failed / 0 timed out) | **to be executed** |
| `npm run audit:deps` unchanged; `git diff --check` clean | **to be executed** |

**Blocking note:** at authoring time the session's shell was wedged (even `node --version` timed out),
so no gate could be executed from the session. The verification commands for the operator are:
`npm run typecheck` → `npm run verify` → `npm run qa:smoke -- --grep "@PERF"` →
`npm run perf:measure` → `npm run perf:real-data` → `npm run dashboard` (separate shell) +
`npm run perf:dashboard` → `npm run qa:all` → `npm run audit:deps` → `git diff --check`.

### Rules this phase respects

- No changes to `scripts/perf-measure.ts`, `scripts/perf-real-data.ts` or `scripts/perf-dashboard.ts`;
  PERF-001..004, the evidence schema v1, the default 8x and real-data 2x ratio limits, and the advisory
  default (exit 0) are all byte-identical and untouched.
- No new dependencies; no dashboard, CI-workflow, catalogue-model or verifier changes.
- The new tests are pure and in-memory: no wall clock, no browser, no CLI launched, no evidence file
  read or written.
- `perf:*` stay on-demand; nothing is added to `npm run ci`.
- No commit, push, or git history rewrite.

### Deliberately not done (Build 4)

Any change to the CLIs, engines, schema or ratio limits; any wall-clock or CLI-launching decision test
inside `qa:all`; any load-testing framework or profiling tooling; any target (external server/browser)
measurement; and any perf gate inside CI remain out of scope. Versions without the operator-run
verification above must not be described as verified.

---

## Phase 12 — Advanced accessibility (dependency-free) · BUILD 1

**Goal:** expand the Phase 1.5 accessibility baseline (A11Y-001, three kinds, two-directionally sharp)
with eight more deterministic kinds the DOM and Playwright can express — unnamed widgets and links,
labels referencing a missing control, missing document language, empty landmarks, heading-structure
violations, real focus traps, status messages outside any live region, and computed text contrast
below the WCAG 1.4.3 thresholds — plus the shared RESP-003 responsive floor (horizontal overflow and
the 44px/24px touch-target boundary). Everything runs against repository-owned furniture only, is
deterministic, and needs no new dependency. axe-core stays deferred under ADR-0002; the gate is
recorded explicitly (A11Y-010) instead of being pretended present.

### Decision record

- **ADR-0039** — Phase 12 is dependency-free and two-directionally sharp: every new check measures the
  live DOM on the healthy placeholder (zero findings) and the deliberate
  `test-data/pages/a11y-advanced-defective.html` (every planted kind surfaced); never against Cohabit,
  never against a wall clock, no new dependency. Contrast ratios are computed in Node from
  DOM-gathered samples and the touch-target decision is a pure function, so both are pinned in memory
  (`computeContrastRatio`, `touchTargetVerdicts`) independent of browser default control sizes.
  Non-automated coverage is recorded honestly — A11Y-009 is MANUAL by design (screen-reader
  announcement behaviour is a host+engine property, not one this repository can gate deterministically),
  A11Y-010 is BLOCKED on the ADR-0002/ADR-0007 gates (real Cohabit base URL, selector/a11y policy,
  architecture-earns-the-dependency) — and the Phase 1.5 baseline stays byte-identical.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 11 BUILD 4 implemented (commit `b5bc180`; verification operator-pending) |
| Tree | `helpers/a11y-advanced.ts`, `test-data/pages/a11y-advanced-defective.html`, A11Y-002..008 + RESP-003 specs, catalog entries (A11Y-002..010, RESP-003), ADR-0039, docs reconciliation |
| Coverage after | catalog **65 entries / 54 automated / 11 not automated (2 manual, 9 blocked) / 54 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Advanced accessibility collector (8 new kinds, all pure/DOM-measured) | `helpers/a11y-advanced.ts` |
| Deliberately defective harness page (one planted defect per kind, focus-trap script, fixed-width and tiny controls) | `test-data/pages/a11y-advanced-defective.html` |
| A11Y-002..A11Y-008 specs (name/label, keyboard+traps, focus indicator, language, landmarks, live region, headings+contrast math) | `tests/smoke/A11Y-002.spec.ts` … `tests/smoke/A11Y-008.spec.ts` |
| RESP-003 spec (overflow per profile, 44px/24px touch boundary, keyboard order at every viewport) | `tests/smoke/RESP-003.spec.ts` |
| Catalog entries (A11Y-002..008 automated, A11Y-009 manual, A11Y-010 blocked; RESP-003 automated) | `test-cases/catalog/a11y.ts`, `test-cases/catalog/resp.ts` |
| ADR-0039 recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, README, this section) | `documentation/qa-lab-capability-matrix.md`, `README.md`, `documentation/phase-status.md` |

### Verification record · COMPLETE

All Phase 12 Build 1 verification gates executed successfully:

- `npm run typecheck` — **PASS**
- `npm run verify` — **PASS** (65 catalog entries / 54 automated / 11 not automated (2 manual, 9 blocked) / 54 spec files)
- `npm run qa:smoke -- --grep "@A11Y|@RESP-003"` — **PASS** — 9/9
- `npm run qa:all` — **PASS** — 240/240 (239 coverage + 1 setup, 0 failed, 0 timed out, 0 skipped, 0 policy violations)
- `npm run audit:deps` — **PASS** — 0 vulnerabilities; no dependencies changed by the correction
- `git diff --check` — **PASS**
- Black-background contrast correction (`resolveBackground` preserves opaque `rgb(0, 0, 0)`): **PASS** — A11Y-008 targeted test passes

The correction proved that `resolveBackground` now retains opaque black as a valid opaque background so WCAG contrast math is correct, with no weakening of any existing check and no new dependencies.

### Rules this phase respects

- No new dependencies (axe-core remains deferred under ADR-0002); `helpers/a11y-detect.ts`,
  `A11Y-001.spec.ts`, the placeholder page and its RESP-002 screenshot baselines stay byte-identical and
  untouched; fixtures and configuration are unchanged.
- Deterministic only: no wall clock, no Cohabit, no network, no subprocess, no external browser tooling;
  every assertion measures the live DOM of repository-owned furniture.
- The new logic is a new module (`helpers/a11y-advanced.ts`), never an edit of the verified baseline.
- Non-automated coverage is recorded, not smuggled: A11Y-009 manual by design, A11Y-010 blocked on the
  ADR-0002/ADR-0007 gate, each with an explicit reason.
- Nothing is added to `npm run ci`; no commit, push, or git history rewrite.

### Deliberately not done (Build 1)

axe-core or any full-WCAG scanner over real product screens (the A11Y-010 gate stays shut), any
screen-reader automation or emulation, any assertion that browser-default control sizes meet the 44px
floor (they do not; only the planted boundary is real), any change to existing artifacts, and the
verification above was operator-executed and green.

---

## Phase 12 — Advanced accessibility (dependency-free) · BUILD 2

**Goal:** expand the verified Phase 12 Build 1 collector with three more deterministic kinds —
duplicates of the same `id` attribute (which break anchor, `label[for]`, `aria-labelledby` and
`aria-controls` resolution), `[aria-hidden="true"]` containers that still hold keyboard-focusable
content, and `aria-expanded` promises that disagree with the element named by `aria-controls`. The
three kinds follow the same honesty rule as every prior Phase 12 check: healthy placeholder stays
silent, the deliberate defective furniture surfaces every planted defect, and the checks are
deterministic and dependency-free against repository-owned pages only.

### Decision record

- **ADR-0039 (Build 2 amendment)** — the three new kinds keep the collector dependency-free and
  two-directionally sharp. The collector was restructured so the three new detectors
  (`findDuplicateIds`, `findAriaHiddenWithFocusable`, `checkExpandedStateConsistency`) run in their
  own `page.evaluate` scope after the original single-scope DOM gathering returns, without moving any
  Build 1 logic and without introducing nested evaluate or top-level await in a browser callback.
  `aria-expanded` is the only expansion-state attribute validated (the fail-closed rule approved for
  Build 2); `aria-selected` and `aria-checked` are explicitly out of scope. No new dependency, no
  Cohabit, no wall clock, no network.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 12 BUILD 1 (verified; commit `0613efc`, `qa:all` 240/240) |
| Tree | new fixture `test-data/pages/a11y-duplicate-ids.html`, A11Y-011/012/013 specs, defective-furniture additions, catalog entries, ADR-0039 amendment, docs reconciliation |
| Coverage after | catalog **68 entries / 57 automated / 11 not automated (2 manual, 9 blocked) / 57 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| Three new kinds in the advanced collector (duplicate-id, aria-hidden-contains-focusable, expanded-state-inconsistent) | `helpers/a11y-advanced.ts` |
| Dedicated duplicate-id furniture (two planted duplicated ids, otherwise clean) | `test-data/pages/a11y-duplicate-ids.html` |
| A11Y-012 + A11Y-013 plants in the defective furniture (aria-hidden widget with a focusable control and one without; missing/unresolvable/conflicting aria-controls plus a consistent pair) | `test-data/pages/a11y-advanced-defective.html` |
| A11Y-011..A11Y-013 specs | `tests/smoke/A11Y-011.spec.ts` … `tests/smoke/A11Y-013.spec.ts` |
| Catalog entries (A11Y-011..013 automated) | `test-cases/catalog/a11y.ts` |
| ADR-0039 Build 2 amendment recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, README, this section) | `documentation/qa-lab-capability-matrix.md`, `README.md`, `documentation/phase-status.md` |

### Verification record · typecheck & verify PASS; suite runs operator-pending

- `npm run typecheck` — **PASS** (collected by the operator after the Build 2 helper restructure)
- `npm run verify` — **PASS** (catalog binding for A11Y-011..013 satisfied; counts 68/57/11/57)
- `npm run qa:smoke -- --grep "@A11Y-011|@A11Y-012|@A11Y-013"` — **to be executed**
- `npm run qa:all` — **to be executed**
- `npm run audit:deps` — no dependencies changed by this build; expected unchanged
- `git diff --check` — **to be executed**

### Rules this phase respects

- No new dependencies; `helpers/a11y-detect.ts`, `A11Y-001.spec.ts`, the placeholder page and its
  RESP-002 screenshot baselines stay byte-identical and untouched.
- The Build 1 collector behaviour stays byte-for-byte intact: the restructure only adds the three new
  detectors after the original gathering scope returns, with `allFindings` assembled from the combined
  output.
- Deterministic only: no wall clock, no Cohabit, no network, no subprocess; every new assertion
  measures the live DOM of repository-owned furniture.
- Non-automated coverage is unchanged and still recorded honestly (A11Y-009 manual, A11Y-010 blocked).
- Nothing is added to `npm run ci`; no commit, push, or git history rewrite.

### Deliberately not done (Build 2)

A11Y-014 (dialog/modal semantics) and form-error association are deliberately deferred; no
`aria-selected`/`aria-checked` logic is added; no real-product scanner, no Cohabit integration, no new
dependencies, no independent change to any existing artifact beyond the three new kinds, their
furniture/specs/catalog entries, and the docs reconciled for them.

---

## Phase 12 — Advanced accessibility (dependency-free) · BUILD 3

**Goal:** close the dialog story Build 2 deliberately left open, as two independent entries —
`A11Y-014` for the *semantics* a modal dialog must declare and `A11Y-015` for the *focus contract* it
must honour — so that a dialog with correct markup and a broken keyboard path, and one with a correct
keyboard path and no description, are each reported by exactly one check and never by the other.

### Decision record

- **ADR-0039 (Build 3 amendment)** — both checks stay dependency-free, deterministic and
  two-directionally sharp against repository-owned furniture only, and the semantic/Behavioural split
  is enforced by the *mechanism*, not just the ID: `dialog-semantics-incomplete` is a collector kind
  (its detector runs in its own `page.evaluate` scope after the Build 1 gathering scope returns, with
  `allFindings` assembled from the combined output), while `dialog-focus-contract-inconsistent` is
  deliberately **not** a collector kind — a focus contract is behaviour over real key presses, not a
  property one DOM snapshot can express, so it is exposed as its own keyboard-driven API
  (`checkDialogFocusContract`) alongside `tabThroughOrder` and `probeAllFocusIndicators`, which are
  likewise not collector kinds. Folding it in would have made the collector interactive and let one
  pass cover for the other. Every Build 3 DOM read is a top-level `page.evaluate` with
  `TABBABLE_SELECTOR` threaded in by argument: no nested evaluate, no top-level await inside a browser
  callback, keyboard dispatch only, never wall-clock dependent. The fixture's dialogs are plain
  `div[role="dialog"]`, never a native `<dialog>`, whose top-layer focus behaviour would satisfy the
  contract for free; the native element is explicitly out of scope for both entries.

### Baseline

| Fact | Value |
|---|---|
| Prior build | Phase 12 BUILD 2 (typecheck + verify PASS at 68/57/11/57; the three Build 2 specs operator-pending) |
| Tree | new fixture `test-data/pages/a11y-dialog.html`, A11Y-014/015 specs, collector kind + focus-contract API, catalog entries, ADR-0039 Build 3 amendment, docs reconciliation |
| Coverage after | catalog **70 entries / 59 automated / 11 not automated (2 manual, 9 blocked) / 59 spec files** |

### Deliverables

| Deliverable | Where |
|---|---|
| `dialog-semantics-incomplete` kind in the advanced collector, with a pure rule core (`missingDialogSemanticsRules`) and its own DOM gather (`inspectDialogSemantics`, `checkDialogSemantics`) | `helpers/a11y-advanced.ts` |
| Five-sub-rule focus-contract API driven by a real click and real key presses, with a pure violated-rule decision (`violatedDialogFocusRules`) | `helpers/a11y-advanced.ts` |
| Three-model-dialog furniture (compliant, semantics-incomplete, focus-leaky) with real focusable content behind the dialogs | `test-data/pages/a11y-dialog.html` |
| A11Y-014 spec (rule core pinned in memory, three dialogs inspected closed, collector filtered) | `tests/smoke/A11Y-014.spec.ts` |
| A11Y-015 spec (rule core pinned in memory, all five sub-rules measured on each model dialog) | `tests/smoke/A11Y-015.spec.ts` |
| Catalog entries (A11Y-014, A11Y-015 automated; A11Y-010's gate note restated as A11Y-001..015) | `test-cases/catalog/a11y.ts` |
| ADR-0039 Build 3 amendment recorded | `documentation/decisions.md` |
| Documentation reconciled (matrix, README, this section) | `documentation/qa-lab-capability-matrix.md`, `README.md`, `documentation/phase-status.md` |

### Verification record · implementation complete; verification execution pending

- `npm run typecheck` — **to be executed by the operator** (the authoring session's shell was wedged; see the note below)
- `npm run verify` — **to be executed** (expected: 70 entries / 59 automated / 11 not automated / 59 spec files)
- `npm run qa:smoke -- --grep "@A11Y-014|@A11Y-015"` — **to be executed**
- `npm run qa:smoke -- --grep "@A11Y|@RESP-003"` — **to be executed** (proves A11Y-001..013 behaviour is unchanged)
- `npm run qa:all` — **to be executed**
- `npm run audit:deps` — no dependencies changed by this build; expected unchanged
- `git diff --check` — **to be executed**

**Blocking note:** at authoring time the session's shell was wedged — `node --version` and
`npm run typecheck` both hung until timeout, and even `echo` returned nothing, so no gate could be
executed from the session. This is the same environment failure already recorded for the Phase 11
Builds 1–4 above. The verification commands for the operator are: `npm run typecheck` →
`npm run verify` → `npm run qa:smoke -- --grep "@A11Y-014|@A11Y-015"` →
`npm run qa:smoke -- --grep "@A11Y|@RESP-003"` → `npm run qa:all` → `npm run audit:deps` →
`git diff --check`. Until those are run and recorded green, this build must not be described as
verified.

### Rules this phase respects

- No new dependencies; `helpers/a11y-detect.ts`, `A11Y-001.spec.ts`, `helpers/a11y-advanced.ts`'s
  Build 1 and Build 2 kinds and their gathering logic, the placeholder page and its RESP-002 snapshot
  baselines all stay behaviourally unchanged. A11Y-001..013 are not touched.
- A11Y-014's kind was added to `A11Y_ADVANCED_CHECKED_KINDS` and to the collector's assembled
  `allFindings`; A11Y-015's is deliberately absent from both, and that absence is the recorded design,
  not an omission.
- Deterministic only: no wall clock, no Cohabit, no network, no subprocess, no external browser
  tooling; every new assertion measures the live DOM and real key presses of repository-owned
  furniture.
- Non-automated coverage is unchanged and still recorded honestly (A11Y-009 manual, A11Y-010 blocked).
- Nothing is added to `npm run ci`; no commit, push, or git history rewrite.

### Deliberately not done (Build 3)

Frame/iframe accessible-name checking and form-error association stay deferred, as does any
real-page scanner (the A11Y-010 gate stays shut under ADR-0002/ADR-0007). No native `<dialog>`
element support, no outside-the-dialog inertness/`aria-hidden` rule, no `aria-selected`/`aria-checked`
logic, no modal-opening control discovery in the collector, no real-product scan, no Cohabit
 integration, and no new dependencies.

---

## Phase 13 — Final QA audit and freeze · COMPLETE / FROZEN

**Goal:** perform a comprehensive final repository audit and formally close the standalone
QA Lab after all Phase 12 gates have passed, so the repository enters a documented frozen
state.

**Baseline:** Build 3 commit `5018c9d` — the final implementation baseline for the entire
project.

### Verification record · all gates executed and green

Every verification gate defined for the standalone QA Lab has been executed and recorded
green. The authoring session's earlier shell failure is resolved; all commands below ran
successfully.

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS (70 entries / 59 automated / 11 non-automated / 59 spec files) |
| `npm run qa:smoke -- --grep "@A11Y-014|@A11Y-015"` | PASS |
| `npm run qa:smoke -- --grep "@A11Y|@RESP-003"` | PASS (proves A11Y-001..013 behaviour unchanged) |
| `npm run qa:all` | PASS (245/245) |
| `npm run audit:deps` | PASS (0 vulnerabilities) |
| `git diff --check` | PASS |
| `npm run perf:real-data` | PASS (exit 0) |
| `npm run perf:dashboard` | PASS (exit 0) |

Working tree is clean. Build 3 commit `5018c9d` is the final implementation baseline.

### Release status: NO RELEASE-BLOCKING ISSUES REMAIN

All release-blocking issues identified during the Phase 13 audit have been resolved:

- **Phase 12 Build 3 verification gates** — previously operator-pending due to the
  authoring session's wedged shell — are now executed and green.
- **Phase 11 performance gates** — `perf:real-data` and `perf:dashboard` — are now
  executed and green.
- **No new release-blocking defect** was found in the final audit.

### Scope and limitations preserved

- **A11Y-016** (frame/iframe accessible-name checking) remains **intentionally deferred**.
- **A11Y-010** remains **blocked** on ADR-0002/ADR-0007 (no real Cohabit URL; axe-core
  deferred).
- **A11Y-009** remains **manual by design** (announcement behaviour is host+engine
  dependent).
- **9 catalog entries remain blocked** with machine-checkable gate conditions.
- **2 entries remain manual** (A11Y-009, AUTH-002).
- No new dependencies, no production/deployment behaviour changes, no new features, no
  generated artifacts, no network calls.
- All pre-existing non-blocking documentation drift is **deliberately not fixed** in this
  freeze; it does not affect test behaviour, catalog integrity, or security.

### Rules this phase respects

- The repository is now **frozen**. No further feature scope is added.
- Any subsequent change requires a documented, release-blocking justification.
- The final implementation baseline is `5018c9d`.
- No commit, push, or git history rewrite accompanies this freeze record.
- All intentional limitations and deferred entries are preserved and recorded honestly.

---

## Phase 14 — Parallel-safety hardening · BUILD 3 complete · BUILD 4.1 (capture path) recorded

**Goal:** make the repository *safe* to run with more than one Playwright worker, and record the
evidence — without changing the worker count. This is the documented release-blocking justification
Phase 13's freeze requires: raising CI parallelism is a one-line change that currently would break
two engines' determinism guarantee, so the defect is fixed first and the change stays gated.

**Not a phase that reopens the freeze.** No production behaviour, dependency, browser policy or
visual baseline changes here. Phase 13's preserved limitations (A11Y-009 manual, A11Y-010 blocked,
A11Y-016 deferred, 9 blocked entries) are untouched.

### Decision record

- **ADR-0040 (Build 3)** — manifest record order becomes a pinned part of the manifest contract and
  is a *total* order over record identity, compared by code unit and never by locale, timestamp or
  duration. `workers: 1` stays in `playwright.config.ts`; parallelism is proven with the Playwright
  `--workers=2` **CLI override** only, so there is no second mechanism that could satisfy a
  worker-count claim. See `documentation/decisions.md` and the "Parallel safety" section of
  `documentation/ci.md`.

### Why this was release-blocking

The reporter collects records in `onTestEnd` order — completion order, harmless at `workers: 1` and
a race at any higher count. Two engines already claim deterministic, reproducible output from that
evidence, and both inherited the race: `reporting/failures.ts` takes a cluster's first-encountered
observation as its **representative failure** and emits clusters in first-encounter order, and
`reporting/defect-export.ts` appends evidence in **manifest order**. So which member of a cluster
was shown as *the* failure, and the order of the tracker handoff, would have changed between runs
with no code change. Everything else audited parallel-ready (placeholder server stateless, auth
setup a single dependency-serialized writer, persistent stores not worker-owned), so the manifest
order was the one real defect.

### Baseline

| Fact | Value |
|---|---|
| Prior baseline | Phase 13 freeze commit `5018c9d`; `qa:all` 245/245; `verify` 70/59/11/59 |
| `playwright.config.ts` | **unchanged** — `fullyParallel: true`, `workers: 1`, `retries: 0` |
| Coverage after | catalog **71 entries / 60 automated / 11 not automated (2 manual, 9 blocked) / 60 spec files** |
| Expected `qa:all` | 248 (245 + 3 new INFRA-018 tests) — to be confirmed by the operator |

### Deliverables

| Deliverable | Where |
|---|---|
| Canonical total order over manifest records (`manifestRecordOrderKey`, `compareManifestRecords`, `sortManifestRecords`), applied once in `buildManifest` | `reporting/manifest.ts` |
| INFRA-018 spec: permutation-invariant order, clock-independent order, comparator totality/antisymmetry/transitivity, locale independence, numeric retry order, no duration dependence, input array not mutated, schema/totals/normalization unchanged | `tests/smoke/INFRA-018.spec.ts` |
| Catalog entry for INFRA-018 (automated, read-only, local-only, not productionSafe) | `test-cases/catalog/infra.ts` |
| Two-run local `--workers=2` integrity proof: run-id uniqueness, manifest validity/completeness/coverage/greenness/chromium-only, evidence containment and non-sharing, history validity/append-only/no-dangling/no-malformed/no-orphans, no unexpected history artifacts, byte-identical stable projections including order | `scripts/parallel-integrity-check.ts` (`npm run qa:parallel-check`) |
| npm script | `package.json` → `qa:parallel-check` |
| ADR-0040, CI parallel-safety section, this record | `documentation/decisions.md`, `documentation/ci.md`, `documentation/phase-status.md` |

### Verification record · implementation complete; verification execution pending

- `npm run typecheck` — **to be executed by the operator** (the authoring session's shell is wedged again; `node --version` hangs until timeout, as recorded for Phase 11 Builds 1–4 and Phase 12 Build 3)
- `npm run verify` — **to be executed** (expected: 71 entries / 60 automated / 11 not automated / 60 spec files)
- `npm run qa:smoke -- --grep "@INFRA-018"` — **to be executed** (expected: 3/3)
- `npm run qa:all` — **to be executed** (expected: 248)
- `npm run qa:parallel-check` — **to be executed**; appends exactly two gitignored history entries and prints both paths (ADR-0040 records where to paste them)
- `npm run audit:deps` — no dependencies changed by this build; expected unchanged
- `git diff --check` — **to be executed**

Until those are run and recorded green, this build must not be described as verified.

### Gates for Build 4 (raise the worker count)

Build 4.2 is this build. It raises the worker count in CI via a CLI override in
`.github/workflows/qa.yml` (`npm run qa:all -- --workers=2`); `playwright.config.ts` is
neither read for a worker policy nor modified, and no environment variable or config field
sets the count. Its two gates are now met, and the Build 3 parallel proof is inherited:

| Gate | Status | Requirement |
|---|---|---|
| **R1** — visual baselines exist for every browser the CI host enables | **MET** | Firefox and WebKit `*-linux` baselines are committed for `VISUAL-002` / `RESP-002` at commit `43d441a`. |
| **R2** — green three-browser CI run at `workers: 1` | **MET** | Recorded green three-browser CI run `36380511181` on commit `43d441a`. |
| Parallel integrity at `workers: 2` | **proof recorded** | `npm run qa:parallel-check` green with two generated history filenames; the projection comparison and the CI runs are recorded in ADR-0040. |

Both gates are met: R1 by committed Firefox/WebKit `*-linux` baselines at `43d441a`,
and R2 by recorded green three-browser CI run `36380511181` on the same commit.
`playwright.config.ts` is unchanged (`workers: 1`); the CLI flag is the only way the
count changes in CI, and no environment variable or config field sets it.

### Rules this phase respects

- No new dependencies; no lockfile change; no network, database, queue, lock or external service.
- `playwright.config.ts` is not modified. No worker environment variable is introduced, so the CLI
  flag is the only way to change the count.
- No CI worker wiring, no browser-policy change, no visual-baseline change, no `npm run ci` change.
- `qa:parallel-check` is local and operator-run; it is deliberately **not** added to `npm run ci`,
  and it fails closed under `CI`, outside `local`, or against a non-placeholder base URL.
- The proof writes only under the gitignored `artifacts/` tree, never invokes `ci:metrics` /
  `metrics:record` / `failures:cluster`, and reaches the history store only through
  `historyStoreForMaintenance()` — the surface typed without a writer. It prints the two history
  filenames it caused and deletes nothing.
- Deterministic: the ordering contract is pinned in memory (INFRA-018) with no browser, and the
  ordering key reads no clock, no locale and no duration.
- Nothing productionSafe here: this describes the QA Lab's evidence machinery, not the product.
- No commit, push, or git history rewrite.

### Deliberately not done (Build 3)

- **The worker count is locally unchanged** — `playwright.config.ts` still pins
  `workers: 1` for local development. CI runs at `workers: 2` through the sanctioned
  CLI override in `.github/workflows/qa.yml` (`npm run qa:all -- --workers=2`). No
  environment variable or config field sets the count; the flag is the only mechanism
  (ADR-0040 decision 5).
- **No narrowed proof invocation:** the script takes **no arguments**. `--grep` or `--project`
  selects a subset, and `findRunCoverageDefect` correctly reports a coverage gap for a subset run,
  so such a flag could only ever produce a red result that reads as a finding. Debugging one test is
  `npm run qa:smoke`; the full local chromium-only matrix runs.
- **Local proof remains intentionally local-only.** `CI=true` selects the `ci` host,
  which enables Firefox and WebKit — engines the authoring machine cannot launch. The local
  proof refuses to run under `CI` and asserts chromium-only output from the run itself rather than
  assuming it. Build 4.2 established the three-browser parallel execution on the pinned CI runner
  instead (see the Build 4.2 record below and the verification subsection in
  `documentation/ci.md`).
- **No per-worker run-id claim**: the run id is generated per *process* and handed to the manifest
  by the reporter, which runs in the Playwright runner process, so per-worker uniqueness is not
  observable from outside. The meaningful properties are checked instead (distinct run ids, each
  indexed exactly once, each run genuinely using >1 worker) and the limitation is recorded in
  ADR-0040 rather than papered over.
- **Firefox/WebKit baseline gap resolved** — committed baselines exist at `43d441a`.
- No non-automated coverage added, no manual checklist, no retires, no re-scoped blocked entries.

### Build 4.1 — pinned runner and baseline capture path (Step 2) · COMPLETE

Build 4.1 supplied the two prerequisites Build 4 needed without touching the gate: a runner
that can be named, and a way to obtain the missing baselines.

| Fact | Value |
|---|---|
| Observed runner image (Step 0) | **`ubuntu-24.04`**, image version **`20260920.314.1`**, GitHub-hosted Linux x64 |
| QA pipeline runner | `ubuntu-latest` → **`ubuntu-24.04`** (pin only; behaviour otherwise unchanged) |
| New workflow | `.github/workflows/visual-baselines.yml`, **dispatch-only** — no `push`, no `pull_request` |
| Capture job | `runs-on: ubuntu-24.04`, `permissions: contents: read`, same literal image |
| Steps | `npm ci` → `npx playwright install --with-deps` → `probe:browsers` → `preflight` → `visual:update` → `git status --short` → upload `tests/smoke/*-snapshots/**` |
| Commits | **none** — generated PNGs are uploaded for human review only (ADR-0033, ADR-0040) |
| Unchanged | `playwright.config.ts` (`workers: 1`), every visual spec, the catalog, dependencies |

**Build 4.1 prerequisites, now met.** The capture workflow produces the Firefox and WebKit
`*-linux` baselines that R1 required (R1 met — baselines committed at `43d441a`), and the
pinned image means the run recorded for R2 describes a fixed environment (R2 met — run
`36380511181` on `43d441a`, green). Both gates are closed.

### Build 4.2 — CI parallelism at `workers: 2` · COMPLETE

Build 4.2 is the completed CI parallelism change.

| Fact | Value |
|---|---|
| Change | `.github/workflows/qa.yml` suite step: `npm run qa:all` → `npm run qa:all -- --workers=2` |
| `playwright.config.ts` | Unchanged — `workers: 1` stands locally |
| Mechanism | CLI override only; no env var, no config field, no config change |
| R1 | MET — Firefox/WebKit `*-linux` baselines committed at `43d441a` |
| R2 serial baseline | MET — run `36380511181` on `43d441a`, green |
| Parallel A | run `36384075174` on `0b9e1d6` — 687/687 passed, 0 failed, 0 timed out, 0 skipped, 0 interrupted, 0 flaky, workers 0–9, 0 policy violations, only `qa-run-metadata` artifact |
| Parallel B | run `36384612149` on `0b9e1d6` — same results as A |
| A vs B | Projections identical |
| R2 vs A | Projections identical |

See ADR-0040 for the full amendment and the comparison mechanism (`reporting/run-projection.ts`,
`scripts/compare-run-manifests.ts`).

### Phase 14 · FROZEN

Phase 14 is complete and frozen. Final audit found no blockers.

| Criterion | Status |
|---|---|
| R1 — Firefox/WebKit `*-linux` baselines | MET at `43d441a` |
| R2 — serial three-browser CI run at `workers: 1` | MET — run `36380511181` on `43d441a` |
| Parallel A (commit `0b9e1d6`) | MET — run `36384075174`, 687/687 passed, workers 0–9, 0 policy violations, only `qa-run-metadata` artifact |
| Parallel B (commit `0b9e1d6`) | MET — run `36384612149`, same results as A |
| Projection comparison A vs B | Identical (including record order) |
| Projection comparison R2 vs A | Identical |
| CI worker count | `workers: 2` via sanctioned CLI override |
| Local `playwright.config.ts` | `workers: 1` preserved |
| Production-safety guarantees | No regressions |
| New dependencies / config / test changes | None |
| Baseline changes | None |
| Stale proof-script runtime message | Corrected in `scripts/parallel-integrity-check.ts` |
| Projection unit-test pin | Intentionally deferred (follow-up) |

**Verification available:** `npm run typecheck` PASS; `git diff --check` PASS. `npm run qa:parallel-check` was not rerun locally because the local environment cannot reproduce the three-browser CI matrix — this does not invalidate the already recorded CI evidence.

**Firefox/WebKit remain CI-host-only per ADR-0001.** The local proof continues to refuse under `CI` by design.

**Final state:** Phase 14 Build 4.2 is frozen. No further action required unless a new release blocker is identified.

### Phase 15 · Build 15.1 · Touch & API Surface QA — Touch Target QA

Build 15.1 extends the accessibility detection infrastructure with three new interactive-target checks: overlapping targets, `pointer-events: none` hazards, and physically covered enabled controls.

| Criterion | Status |
|---|---|
| A11Y-016 — overlapping touch targets | MET — `findOverlappingTargets()` added to `helpers/a11y-advanced.ts`; spec at `tests/smoke/A11Y-016.spec.ts` |
| A11Y-017 — `pointer-events: none` hazards | MET — `inspectPointerEventsHazards()` added; `touch-action` deferred per design |
| A11Y-018 — covered enabled controls | MET — `findCoveredControls()` added; disabled/aria-disabled/inert controls excluded |
| RESP-003 overlap assertion | MET — extended with `findOverlappingTargets()` check on both healthy and defective pages |
| Catalog | 74 total / 63 automated / 11 non-automated |
| New spec files | 3 (`A11Y-016.spec.ts`, `A11Y-017.spec.ts`, `A11Y-018.spec.ts`) |
| Defect plants | Added to `test-data/pages/a11y-advanced-defective.html` |
| Dependencies | None added |
| `playwright.config.ts` / worker count / CI | Unchanged |
| `touch-action` | Deferred; not treated as automatic hazard |

**Verification (executed locally, Phase 15.1 closeout):** A11Y-016 PASS; A11Y-017 PASS; A11Y-018 PASS; RESP-003 PASS 7/7; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 247 passed, 4 failed. The 4 failures are the known pre-existing Chromium visual-baseline mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence, not Phase 15.1 regressions (current local screenshot byte-for-byte identical to the pre-`43d441a` baseline). Visual snapshots were not updated and visual tests were not changed.

**Key design decisions:**
- `pointer-events: none` is flagged as a hazard because it definitively prevents pointer input. `touch-action: none` is deferred because it can be legitimate for intentional gesture behaviour and requires a fixture demonstrating a concrete machine-checkable interaction hazard.
- `findCoveredControls()` uses `document.elementFromPoint()` at the center of each target for deterministic coverage detection. Parent and ancestor elements are excluded from the cover calculation.
- Disabled, `aria-disabled="true"`, and inert controls are explicitly excluded from findings to avoid false positives on legitimate inaccessible controls.

**Final state:** Phase 15 Build 15.1 complete and verified.

### Phase 15 · Build 15.2 · Touch & API Surface QA — API Surface QA

Build 15.2 adds a deterministic read-only JSON API surface to the local placeholder server (`GET /api/health`, `GET /api/echo?msg=...`, JSON 404/405/400 envelopes, strictly `/api/*`-prefixed and stateless) plus a dependency-free contract helper and two automated catalog entries exercised with Playwright's built-in `request` fixture.

| Criterion | Status |
|---|---|
| API-002 — local JSON read contract | MET — `GET /api/health` returns 200, JSON content type, exact parsed shape `{ status: 'ok', version: 1 }`; spec at `tests/smoke/API-002.spec.ts` |
| API-003 — local API error contract | MET — unknown `/api/*` → 404, non-GET → 405, invalid `/api/echo` input → 400, valid echo → 200, no 5xx on happy paths; spec at `tests/smoke/API-003.spec.ts` |
| Catalog | 76 total / 65 automated / 11 non-automated |
| New helper | `helpers/api-contract.ts` (dependency-free) |
| Dependencies / `package.json` / `playwright.config.ts` / CI workflows / snapshots | Unchanged |
| API-001 | Remains blocked — the real Cohabit API schema/auth contract is still unavailable |

**Verification (executed locally, Phase 15.2 closeout):** API-002 PASS; API-003 PASS; targeted API run 2 passed; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: Playwright runner 249 passed, 4 failed; manifest summary 248 passed, 4 failed (both counts recorded as observed). The 4 failures in both counts are the already-known Chromium visual-baseline mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence against the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.2 regressions. Snapshots were not updated and visual tests were not modified. Firefox/WebKit remain CI-only per ADR-0001.

**Deliberate scope limits:** no auth/authz contract, no state-changing API tests (GET-only, read-only, side-effect-free), and no OpenAPI, pagination, rate-limit, fuzzing, or load testing.

**Final state:** Phase 15 Build 15.2 complete and verified.

### Phase 15 · Build 15.3 · Touch & API Surface QA — Form Error Association + Frame Naming

Build 15.3 adds two deterministic collector kinds to `helpers/a11y-advanced.ts`: `aria-invalid="true"` controls must reference a resolvable non-empty description (`input-without-error-association`), and every iframe must carry a title, `aria-label`, or resolving `aria-labelledby` (`frame-without-accessible-name`). Only `aria-invalid="true"` declares the error state; native constraint invalidity alone is not treated as an error.

| Criterion | Status |
|---|---|
| A11Y-019 — invalid controls expose their error association | MET — spec at `tests/smoke/A11Y-019.spec.ts`; wired positive and required-but-valid negative controls stay silent |
| A11Y-020 — frames carry accessible names | MET — spec at `tests/smoke/A11Y-020.spec.ts`; titled positive control stays silent |
| Catalog | 78 total / 67 automated / 11 non-automated |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.3 closeout):** A11Y-019 PASS; A11Y-020 PASS; targeted run 2 passed; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: Playwright runner 251 passed, 4 failed; run manifest 250 passed, 4 failed (both counts recorded as observed); 1 setup task passed. The 4 failures in both counts are exactly the already-known Chromium visual-baseline divergences (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence against the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.3 regressions. Snapshots were not updated and visual tests were not modified to hide these failures. Firefox/WebKit remain CI-only per ADR-0001.

**Deliberate scope limits:** error association structure only, no validation-message text assertions, no live validation timing, no `aria-live` announcement testing, no axe-core, and iframe naming only.

**Final state:** Phase 15 Build 15.3 complete and verified.

### Phase 15 · Build 15.4 · Touch & API Surface QA — Selection-State Consistency

Build 15.4 adds a deterministic selection-state check (`checkSelectionStateConsistency`) to `helpers/a11y-advanced.ts`: a selected tab must control a resolving, visible `tabpanel` with exactly one selection per `tablist`; `aria-checked` uses role-permitted tokens (mixed valid for checkbox, invalid for switch) and agrees with native `checked` state. A11Y-013 is untouched.

| Criterion | Status |
|---|---|
| A11Y-021 — selection states for tabs and checkboxes are consistent | MET — spec at `tests/smoke/A11Y-021.spec.ts`; correct tab, checkbox and switch positive controls stay silent |
| Catalog | 79 total / 68 automated / 11 non-automated; 68 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.4 closeout):** A11Y-021 PASS; targeted run 1 passed, 0 failed, 0 timed out, 0 skipped, 0 flaky, 0 policy violations; `npm run typecheck` PASS; `npm run verify` PASS (79 entries, 68 automated, 11 not automated, 68 spec files); `npm run preflight` PASS (68 planned tests, 79 non-retired catalog entries, 68 read-only, 0 mutating, 0 destructive); `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS with no output; full `npm run qa:all`: Playwright runner 252 passed, 4 failed; run manifest 251 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky; setup tasks 1/1; policy violations 0; failure evidence 4/4 (both counts recorded as observed). Findings: `#tab-hidden-panel`, `#tab-dangling`, `#settings-tablist`, `#notify-box`, `#alerts-switch`; silent: `#tab-profile`, `#terms-box`, `#sound-switch`, healthy placeholder `/`. The 4 failures in both counts are exactly the already-known Chromium visual-baseline divergences (`RESP-002` canonical placeholder visual snapshot, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence against the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.4 regressions. Snapshots were not updated and visual tests were not modified to hide these failures. Firefox/WebKit remain CI-only per ADR-0001.

**Deliberate scope limits:** local-only read-only DOM inspection, `productionSafe: false`, no navigation/state mutation/events/form submission, no dependencies/services/config/CI changes, no keyboard/focus behavior, no `aria-pressed`/`aria-current`/listbox/menu/activedescendant, no `aria-live`, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Final state:** Phase 15 Build 15.4 complete and verified.

### Phase 15 · Build 15.5 · Touch & API Surface QA — Error-Message Association

Build 15.5 adds one deterministic collector kind to `helpers/a11y-advanced.ts`: invalid controls carrying `aria-errormessage` must reference resolvable non-empty error elements (`input-without-error-message`). Controls without the attribute are A11Y-019 territory and are skipped, so the two kinds never double-report; A11Y-019 logic and semantics are unchanged.

| Criterion | Status |
|---|---|
| A11Y-022 — invalid controls using aria-errormessage expose a resolvable error element | MET — spec at `tests/smoke/A11Y-022.spec.ts`; wired and absent-attribute controls stay silent |
| Catalog | 80 total / 69 automated / 11 non-automated; 69 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.5 closeout):** A11Y-022 targeted test 1 passed; A11Y-019 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (80 entries, 69 automated, 11 non-automated, 69 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 257 tests, 253 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — known divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.5 regressions. No snapshots were updated. Firefox/WebKit remain CI-only under ADR-0001. Local placeholder URL remains `127.0.0.1:4173`.

**Deliberate scope limits:** local-only read-only DOM inspection, `productionSafe: false`, no submission/events/navigation/state mutation, no auth, no dependencies, no message-text assertions, live timing, `aria-live`, keyboard/focus behavior, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Final state:** Phase 15 Build 15.5 complete and verified.

### Phase 15 · Build 15.6 · Touch & API Surface QA — Current-Item Consistency

Build 15.6 adds one deterministic collector kind to `helpers/a11y-advanced.ts`: every `aria-current` value must be exactly one valid token (`page`/`step`/`location`/`date`/`time`/`true`/`false`), and each `nav`, `ol`, or `role="navigation"` set holds at most one truthy current item (`current-item-inconsistent`). Elements outside those containers receive token validation only.

| Criterion | Status |
|---|---|
| A11Y-023 — current-item markers (aria-current) are valid and unique per set | MET — spec at `tests/smoke/A11Y-023.spec.ts`; correct nav and false-valued link stay silent |
| Catalog | 81 total / 70 automated / 11 non-automated; 70 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.6 closeout):** A11Y-023 targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (81 entries, 70 automated, 11 not automated, 70 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 258 tests, 254 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new failures attributable to A11Y-023. The 4 failures are exactly the known visual-baseline divergences (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — pre-existing divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.6 regressions. No snapshots updated. No dependencies or services added. Firefox/WebKit remain CI-only under ADR-0001. Local target remains placeholder `http://127.0.0.1:4173`. A11Y-023 is local-only, read-only, `productionSafe: false`, `expectedSideEffects: none`.

**Deliberate scope limits:** `aria-current` token validity plus per-set uniqueness only; no `aria-pressed`, listbox/menu/`activedescendant`, native dialog, `touch-action`, message-text assertions, live timing, `aria-live`, keyboard/focus behavior, axe-core, API auth/pagination, or Cohabit-blocked coverage.

**Final state:** Phase 15 Build 15.6 complete and verified.

### Phase 15 · Build 15.7 · Touch & API Surface QA — Required-State Agreement

Build 15.7 adds one deterministic collector kind to `helpers/a11y-advanced.ts`: a natively `required` control carrying `aria-required` set to anything other than exactly `"true"` is a direct contradiction (`required-state-mismatch`). Disagreement-only: lone `required` (native mapping) and lone `aria-required="true"` (ARIA authoring) are both valid and stay silent.

| Criterion | Status |
|---|---|
| A11Y-024 — required controls do not contradict their required state | MET — spec at `tests/smoke/A11Y-024.spec.ts`; agreed, aria-only, and native-only controls stay silent |
| Catalog | 82 total / 71 automated / 11 non-automated; 71 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.7 closeout):** A11Y-024 targeted test 1 passed; A11Y-019 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (82 entries, 71 automated, 11 not automated, 71 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 259 tests, 255 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new A11Y-024-related failures. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — known divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.7 regressions. No snapshots updated. No dependencies/services/config/CI changes. Firefox/WebKit remain CI-only under ADR-0001. Local placeholder remains `http://127.0.0.1:4173`. A11Y-024 is local-only, read-only, `productionSafe: false`, `expectedSideEffects: none`.

**Deliberate scope limits:** required/`aria-required` disagreement only; no `autocomplete`, fieldset grouping, button-type, message-text, live timing, `aria-live`, keyboard/focus behavior, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Final state:** Phase 15 Build 15.7 complete and verified.

### Phase 15 · Build 15.8 · Touch & API Surface QA — Disabled-State Agreement

Build 15.8 adds one deterministic collector kind to `helpers/a11y-advanced.ts`: a natively `disabled` control carrying `aria-disabled` set to anything other than exactly `"true"` is a direct contradiction (`disabled-state-mismatch`). Disagreement-only: lone `disabled` (native mapping) and lone `aria-disabled="true"` (ARIA authoring, including the focusable-disabled pattern on enabled controls) are both valid and stay silent. A11Y-018 covered-control exclusions are unchanged.

| Criterion | Status |
|---|---|
| A11Y-025 — disabled controls do not contradict their disabled state | MET — spec at `tests/smoke/A11Y-025.spec.ts`; agreed, aria-only, and natively-disabled controls stay silent |
| Catalog | 83 total / 72 automated / 11 non-automated; 72 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.8 closeout):** A11Y-025 targeted test 1 passed; A11Y-018 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (83 entries, 72 automated, 11 not automated, 72 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 260 tests, 256 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new A11Y-025-related failures. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — established baseline/environment divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.8 regressions. No snapshots updated. No dependencies/services/config/CI changes. Firefox/WebKit remain CI-only under ADR-0001. Local placeholder remains `http://127.0.0.1:4173`. A11Y-025 is local-only, read-only, `productionSafe: false`, `expectedSideEffects: none`.

**Deliberate scope limits:** disabled/`aria-disabled` disagreement only; operability of enabled `aria-disabled` controls is never judged; no `aria-hidden` self-focusable, sliders, `aria-pressed`, native dialog, `touch-action`, autocomplete/fieldset/button-type, message-text, live timing, `aria-live`, keyboard/focus behavior, axe-core, API auth/pagination, or Cohabit-blocked coverage.

**Final state:** Phase 15 Build 15.8 complete and verified.

### Phase 15 · Build 15.9 · Touch & API Surface QA — Autocomplete Token Validity

Build 15.9 adds one deterministic collector kind to `helpers/a11y-advanced.ts`: a present `autocomplete` value outside the WHATWG token grammar is a finding (`autocomplete-token-invalid`). Validated only when the attribute is present; empty present values are invalid; `on`/`off` are valid standalone; otherwise an optional `section-*` prefix, an optional `shipping`/`billing` token, exactly one recognized field-name token, and credential-scoped trailing `webauthn`. ASCII-whitespace tokenization, case-insensitive matching; purpose-correctness is never evaluated and presence is never required. The grammar is a deterministic pure validator applied in Node, like contrast ratios.

| Criterion | Status |
|---|---|
| A11Y-026 — autocomplete tokens are syntactically valid | MET — spec at `tests/smoke/A11Y-026.spec.ts` plus in-memory grammar pins; valid and sectioned-token controls stay silent |
| Catalog | 84 total / 73 automated / 11 non-automated; 73 spec files |
| API-001 and all other manual/blocked entries | Unchanged |

**Verification (executed locally, Phase 15.9 closeout):** A11Y-026 targeted test 2 passed; A11Y-019/022/024/025 regression targeted tests 4 passed; `npm run typecheck` PASS; `npm run verify` PASS (84 entries, 73 automated, 11 not automated, 73 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 257 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky, 0 policy violations, failure evidence 4/4. The 4 failures are the pre-existing local-vs-CI Linux visual baseline divergences (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels); snapshots were not changed. Firefox/WebKit remain CI-only under ADR-0001. A11Y-026 is local-only, read-only, `productionSafe: false`, `expectedSideEffects: none`, with no events/navigation/state/auth/dependencies.

**Deliberate scope limits:** invalid-present-only token grammar; no requiring autocomplete, no purpose-correctness, no `inputmode`, no fieldset/legend, no button type, no message text/live timing/`aria-live`, no keyboard/focus behavior, no native dialog, no `touch-action`, no API/auth, no axe-core, no Cohabit-blocked contracts.

**Final state:** Phase 15 Build 15.9 complete and verified.

## Phase 16 — Guided First-Run & Safe-Run Trigger · COMPLETE / FROZEN

**Goal:** give the local dashboard one deliberate, tightly scoped run-control capability — a
guided first smoke run against the placeholder target — without weakening read-only defaults,
then harden its lifecycle (stale-lock recovery, terminal status retention, UI alignment),
pin its endpoint contract by test, correct the operator guide, and expose live status to
assistive technology. Standalone only; no Cohabit connection at any point.

**Baseline:** Phase 15 state. Frozen at commit `acf82b5`. No prior phase record is rewritten
by this section; the Phase 13 freeze and all preserved limitations stand.

### Builds

| Build | Content | Record |
|---|---|---|
| 16.1 | Guided First-Run section + safe-run trigger: `GET /api/readiness`, `POST /api/run/smoke`, `GET /api/run/status`; atomic `/tmp/qa_run.lock` owned by the dashboard for the run lifetime; dual-layer origin validation (dashboard + `global-setup` second layer); manifest-fallback status so completed outcomes survive metadata cleanup | commit `749fa77` |
| 16.2 BUILD 1 | Stale-lock detection and recovery: signal-0 liveness check, JSON lock contract with numeric pid written at acquisition, `lockStale` exposed in readiness and treated as runnable | implemented in-tree; frozen under `acf82b5` |
| 16.2 BUILD 2 | Terminal run status/metadata retention: first-terminal-write-wins, lock release separated from metadata retention, retained until the next run overwrites it; cancelled/timeout states recorded | commit `4b41e71` |
| 16.2 BUILD 3 | First-Run UI alignment: stale-aware trigger, cancel button, extended status polling matched to the 300s server timeout, terminal messages | commit `ec63782` |
| 16.2 BUILD 4 | Dashboard run-control endpoint contract tests: isolated child dashboard on 127.0.0.1, readiness shape, POST-only trigger, concurrent-rejection/route-ordering, cancel-404, retained-status, malformed-run-id handling | catalog `OPS-004`, commit `69e02b7` |
| 16.2 BUILD 5 | Operator-guide First-Run correction: the two false read-only statements fixed, First-Run subsection (readiness, fixed scope, cancel, 300s timeout, retained status, normal reporting path), two troubleshooting rows | commit `32fba67` |
| Final a11y micro-fixes | `role="status"` on the live `#firstrun-status` node; visually-hidden translated pass/fail state per readiness checklist item; no visual, i18n-key, or behaviour change | commit `acf82b5` (freeze) |

### Safety invariants preserved

- Fixed, non-parameterized trigger: `playwright test --project=chromium-desktop` only; request input is ignored (pinned by OPS-004).
- Local-only, placeholder-only; never a production execution path.
- Atomic single-owner lock, 300s server timeout with SIGTERM→SIGKILL, operator cancel.
- No new dependencies, no CI-workflow change, no snapshot change, no Cohabit contact.

### Architecturally closed (no build required)

- **Smoke-run history and evidence viewing.** Dashboard-triggered runs execute the standard Playwright configuration, so `run-manifest-reporter.ts` `onEnd` records them via `recordRunToHistory` and writes `artifacts/run-manifest.json`; finished smoke runs therefore surface in Latest-run, History, Trend, and Quality Intelligence through the existing reporter path. The earlier gap notes predated this path.

### Deliberately not implemented

- Configurable run options (projects/browsers/arguments) — rejected: parameterization would violate the tight-scope safety model the endpoint contract pins.
- Any new 16.3 scope — none is defined; none is invented here.
- Cohabit integration, AI providers, scheduling/notifications, external services, production execution.
- The four known local-vs-CI visual divergences (`RESP-002`, `VISUAL-002` ×3) were not touched; snapshots unchanged.

### Final verification record · COMPLETE (local release-candidate gate)

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 85 catalog entries, 74 automated, 11 not automated, 74 spec files |
| `npm run preflight` | PASS — 74 planned, 518 estimated, 74 read-only, 0 mutating, 0 destructive |
| `npm run qa:smoke -- --grep "@OPS-004"` | PASS — 9/9 |
| `npm run qa:all` | 271 total, 267 passed, 4 failed, 0 timeout/skipped — ONLY the four already-known visual divergences below |
| `npm run perf:measure` | PASS |
| `npm run perf:real-data` | PASS |
| `npm run perf:dashboard` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Manual dashboard pass | PASS — trigger, cancel, natural terminal failure, retained status after reload, keyboard focus preservation |
| Reproducibility | PASS — clean worktree, `npm ci`, `ci:static`, `preflight` |

The 4 `qa:all` failures are exactly the already-known, intentionally unresolved local-vs-CI
divergences: RESP-002 viewport, VISUAL-002 default, VISUAL-002 details-expanded,
VISUAL-002 echo-submitted. They remain documented as environment/baseline divergence, not new
regressions. No snapshots were altered and no visual tests were modified to hide these failures.

### Final release / freeze status

- v1.0.0 release-candidate gate locally VERIFIED as above.
- GitHub Actions: NOT YET RUN on the frozen tree — no CI green is claimed.
- Freeze proceeds only via candidate commit → push → successful Actions run → close-out run-id record.

### Phase 17.3 · Frozen-tree CI record reconciliation · DOCUMENTATION ONLY

This subsection reconciles two records that appeared to disagree about the frozen tree's CI state. It
adds evidence only: no code, test, snapshot, configuration, workflow, package file or tag was changed,
and no earlier phase record was rewritten.

**Verified directly from this repository's `.git` directory:**

| Fact | Value | Source |
|---|---|---|
| `v1.0.0` tag target | **`f36e57b2e04f58da450b7a151c7133abaac82074`** | `.git/refs/tags/v1.0.0` |
| Tag form | **lightweight** — the ref holds a commit SHA directly; no annotated tag object, no `packed-refs`, no `logs/refs/tags/` | `.git/refs/tags/v1.0.0`; `.git/packed-refs` absent; `.git/logs/refs/` |
| The tagged commit exists | yes — loose object `.git/objects/f3/6e57b2e04f58da450b7a151c7133abaac82074` | `.git/objects/f3/` |
| `master` | `9d288c1adde32d4d3a9d672d6a8baf893c5be63b` | `.git/refs/heads/master` |
| `origin/master` | `9d288c1adde32d4d3a9d672d6a8baf893c5be63b` — in sync with local | `.git/refs/remotes/origin/master` |
| Remote | `https://github.com/CyBerChaDo/Cohabit-QA-Lab.git` | `.git/config` |
| `efd6c67235bd5fd0b31aaa1c512344d46fb1c432` | on `master`, **three commits behind `HEAD`**; subject **"test: serialize OPS-004 across CI browsers"** | `.git/logs/refs/heads/master` entry 86; `.git/logs/HEAD` entry 88 |
| Its child | `fb9f243e21fe0137faf8e64dfa0184b16e181cdc`, subject **"docs: finalize v1.0.0 CI verification record"** | `.git/logs/refs/heads/master` entry 87 |
| `f36e57b2` in the reflogs | **absent** from all entries of both `.git/logs/HEAD` and `.git/logs/refs/heads/master` | both reflogs |
| `43d441ab4b1ddcb7a7860907309b70443672941f` | on `master` (entry 50), subject **"Add CI visual regression baselines"**; an **ancestor** of `efd6c672` | `.git/logs/refs/heads/master` |
| `0b9e1d672887bc23a3e23c9e5c74917a0e3f0389` | on `master` (entry 51), subject **"Complete Phase 14 Build 4.2 CI parallel execution"** | `.git/logs/refs/heads/master` |
| Tag creation time | **not recoverable** — no tag reflog exists | `.git/logs/refs/` |
| Most recent local run commit | `fb9f243e21fe0137faf8e64dfa0184b16e181cdc`, 252 expected, `status: "failed"` | `artifacts/run-manifest.json` |

**What this establishes.** `efd6c672…` and `f36e57b2…` are **different commits**. `CHANGELOG.md` records
GitHub Actions run `36979733180` against `efd6c672…`, while the `v1.0.0` tag points at `f36e57b2…`.
**That run therefore did not execute against the tagged commit**, and the CHANGELOG's description of
`efd6c672…` as "the freeze commit" is **not supported by the tag ref**.

**What this does not establish, and is deliberately not guessed.** The ancestry between `f36e57b2…`
and `efd6c672…` / `fb9f243e…` / `9d288c1a…` is **undetermined**. The tagged commit's message, date,
author and parent could not be read: its object is zlib-compressed and no shell was available in this
session to decompress it, and it appears in no reflog entry. This section therefore does **not** claim
that the Phase 16 "NOT YET RUN on the frozen tree" bullet was stale, and does **not** claim that the
run either post-dates or pre-dates the tag. Both remain open.

**Standing of the earlier records.** The Phase 16 bullet "GitHub Actions: NOT YET RUN on the frozen
tree — no CI green is claimed" is **preserved above verbatim** as the as-of Phase 16 statement.
`CHANGELOG.md` is **not modified by this phase**. What this section changes is only how the two records
relate to each other: they are no longer two mutually exclusive claims about the same commit, because
the tag evidence shows they concern **different** commits. Neither record is retracted.

**Unchanged and still true.** **No CI-green claim is valid for the `v1.0.0` tag**, and in fact no CI
verdict of any kind is recorded for the tagged commit: the one run that exists on this line
(`36979733180`) targeted a different commit. The four known visual divergences (`RESP-002`;
`VISUAL-002` `default`, `details-expanded`, `echo-submitted`) remain open and are registered in
`documentation/accepted-failures.md`.

**The green-baseline evidence is unaffected and keeps its distinct meaning.** Run `36380511181` at
`43d441a` remains the recorded green three-browser serial CI run that established the committed
`*-linux` baselines matched that CI environment **at that commit**. The reflog places `43d441a`
(entry 50) **before** `efd6c672` (entry 86) on `master`, so the two CI runs are genuinely ordered:
run `36979733180` is the **later** one, and it was **not green** because of the four known visual
divergences. This ordering is verified; the ordering of the tag relative to either commit is not.
Phase 17.3 merges, supersedes and recharacterises neither run.

**To close the remaining ancestry question**, run the following (none was executable in this session):

```
git cat-file -p f36e57b2e04f58da450b7a151c7133abaac82074
git log -1 --format='%H %ci %s' v1.0.0
git merge-base --is-ancestor f36e57b2e04f58da450b7a151c7133abaac82074 efd6c67235bd5fd0b31aaa1c512344d46fb1c432 && echo ANCESTOR || echo NOT_ANCESTOR
git merge-base --is-ancestor efd6c67235bd5fd0b31aaa1c512344d46fb1c432 f36e57b2e04f58da450b7a151c7133abaac82074 && echo ANCESTOR || echo NOT_ANCESTOR
git rev-list --count f36e57b2e04f58da450b7a151c7133abaac82074..master
```

---

## Phase 18 — Post-freeze engine unification

Phase 18 is a post-freeze quality-hardening effort under the release-blocking justification that the
Phase 13 freeze requires for post-freeze changes. It does not add features, change thresholds, or
alter the frozen v1.0.0 release. Its goal: establish exactly one authoritative deterministic engine
for each QI/reporting computation, so consumers cannot drift from the engines they present.

### Phase 18.1 — Deterministic recommendation identity

**Status:** COMPLETE
**Scope:** `reporting/recommendations.ts` — recommendation `id` derived from kind + capped-order
index; severity-then-kind sort; no clock, no randomness, no locale collation.
**Implementation:** `buildRecommendations()` returns byte-identical output for identical input.
Pinned by REC-001 (`byte-identical output for identical input`, `severity first, then kind
ascending by code unit`).
**Verification:** Verified during the Phase 18.4 closeout (see Phase 18.4 verification table below).

### Phase 18.2 — Dashboard alert evaluation delegates to the engine

**Status:** COMPLETE
**Scope:** `dashboard/server.ts` — deleted inline alert normalization/comparison; calls
`normalizeRules()` + `evaluateAlertRules()` from `reporting/metrics-alerts.ts`.
**Implementation:** One evaluator, two consumers (dashboard + CLI). Both evaluate the same latest
record from the same rules config. Pinned by METRICS-002 delegation test.
**Verification:** Verified during the Phase 18.4 closeout (see Phase 18.4 verification table below).

### Phase 18.3 — Fail-closed Signal<T> contract (F7)

**Status:** COMPLETE
**Scope:** `dashboard/signal.ts` — `Signal<T>` envelope (`ok`/`unseeded`/`failed`) replacing
bare `T | null` in QI assembly. Required signals: policy, failureGate, slo, trend. Advisory
signals degrade without clearing availability. Absent quarantine.json = empty registry.
**Implementation:** `buildQualityIntelligenceState()` wraps every signal; `assembleQi()` gates
`available` on required signals only; `resolveAdvisory()`/`derive()` preserve the three-state
discipline. Pinned by RISK-001 F7 matrix, REC-001, AF-001, METRICS-001, METRICS-002.
**Verification:** Verified during the Phase 18.4 closeout (see Phase 18.4 verification table below).

### Phase 18.4 — One Engine / One Truth

**Status:** IMPLEMENTED — VERIFIED
**Scope:** Eight slices (S1–S8) unifying duplicated QI/reporting logic into single engines.
**Implementation summary:**

| Slice | What | Files |
|---|---|---|
| S1 | SLO point-status engine | `reporting/slo.ts`, `dashboard/server.ts` |
| S2 | Single execution selector | `reporting/history.ts`, `dashboard/server.ts` |
| S3 | Catalog report engine + full-catalog `byStatus` | `reporting/catalog-report.ts` (new), `dashboard/server.ts`, `scripts/catalog-report.ts` |
| S4 | History summary delegation | `reporting/history.ts`, `dashboard/server.ts` |
| S5 | SLO/flake input assemblers | `reporting/slo.ts`, `reporting/flake.ts`, `scripts/slo-report.ts`, `scripts/flake-analytics.ts` |
| S6 | Render-only dashboard client | `dashboard/web/app.js` |
| S7 | Authoritative QI types | `dashboard/server.ts` |
| S8 | Centralized artifact loaders | `reporting/metrics-alerts.ts`, `reporting/flake.ts`, `reporting/history-boundary.ts`, `reporting/manifest.ts`, `dashboard/server.ts`, 5 CLI scripts |

**Verification status:**

| Command | Status |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| Targeted Phase 18.4 regression suite | 97 passed, 0 failed |
| Full suite | 309 passed, 4 accepted known visual divergences, 0 policy violations |
| `npm run preflight` | PASS |
| `git diff --check` | PASS |

**Commit:** `ff6ae89` (`refactor: centralize QA reporting engines`), pushed to `origin/master`.
`v1.0.0` tag remains untouched. No catalog entries added or changed. No snapshots updated. No
configuration changed.

---

## Phase 19 — Observatory Read-Only Service

**Status:** BUILD 1–3 COMPLETE
**ADR:** ADR-0042
**Scope:** Read-only HTTP projection over existing QA Lab evidence. Six GET endpoints under
`/api/observatory`: runs, catalog, metrics, baseline, quarantine, failure-clusters. Hosted as an
additive router branch in the existing `dashboard/server.ts`.

**Dependencies on Phase 18 work:**
- Phase 18.3 (F7): `Signal<T>` envelope is the response contract.
- Phase 18.4 (S1–S8): all six endpoints delegate to the unified engines; no endpoint reimplements
  any computation.

**Safety boundaries:**
- Read-only: every endpoint reads from existing artifacts. No writes of any kind.
- Fail-closed: absent or corrupt artifacts return `available: false` with an `error` string.
- Single source of truth: the API never caches or duplicates data.
- Existing API contracts unchanged: `/api/state`, `/api/quality-intelligence`, `/api/trend` are
  unaffected.
- v1.0.0 tag: untouched.

### Build 1 — Observatory Routes Implemented

**Scope:** All six `/api/observatory/*` GET endpoints added to `dashboard/server.ts`,
delegating to the unified Phase 18 engines. New catalog entries: `OBS-001`, `OBS-002` (OBS-003 remains planned).

| Endpoint | Engine |
|---|---|
| `GET /api/observatory/runs` | `wrapTrend(buildTrendState())` |
| `GET /api/observatory/catalog` | `buildCatalogReport()` wrapped in `ok()` |
| `GET /api/observatory/metrics` | `resolveAdvisory()` → `MetricsStore.loadRecords()` |
| `GET /api/observatory/baseline` | `buildTrendState()` + `buildSloPointStatus()` |
| `GET /api/observatory/quarantine` | `resolveAdvisory()` → `loadQuarantineRegistry()` |
| `GET /api/observatory/failure-clusters` | `resolveAdvisory()` → `FailuresStore.loadAllClusters()` |

**Verification record — Build 1:**

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `git diff --check` | PASS |
| `v1.0.0` tag | untouched |
| No commit/push | confirmed |

---

### Build 2 — OBS-001 + OBS-002 Implemented

**Scope:** Deterministic spec coverage for `OBS-001` (observatory runs endpoint) and `OBS-002`
(observatory catalog endpoint), pinned against the Phase 18 engines.

**Verification record — Build 2:**

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `OBS-001 + OBS-002` | 22/22 passed |
| `npm run qa:all` | 332 passed, 4 failures, 0 timed out, 0 skipped |
| `git diff --check` | PASS |
| `v1.0.0` tag | untouched |
| No commit/push | confirmed |

The 4 failures in `qa:all` are the already-accepted RESP-002/VISUAL-002 visual divergences
(RESP-002 viewport, VISUAL-002 default, VISUAL-002 details-expanded, VISUAL-002 echo-submitted).
No snapshots were updated and no visual tests were modified.

---

### Build 3 — OBS-003 + Full Contract Verification · COMPLETE

**Scope:** Spec coverage for `OBS-003` (observatory metrics/baseline/quarantine/failure-clusters
endpoints), plus full contract verification across all six endpoints including error-path
fail-closed tests. Implemented in `tests/smoke/OBS-003.spec.ts` (15 tests).

**Verification record — Build 3:**

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 88 entries / 77 automated / 11 not automated / 77 spec files |
| `npm run qa:smoke -- --grep @OBS-003` | 15 passed / 0 failed |
| `npm run qa:all` | 347 passed / 4 accepted known visual failures / 0 timed out / 0 skipped |
| `npm run preflight` | PASS |
| `git diff --check` | PASS |
| `npm run audit:deps` | 0 vulnerabilities |
| `v1.0.0` tag | untouched |
| No commit/push | confirmed |

The 4 failures in `qa:all` are the pre-existing accepted RESP-002/VISUAL-002 divergences
(RESP-002 viewport, VISUAL-002 default, VISUAL-002 details-expanded, VISUAL-002 echo-submitted)
and are not Build 3 regressions. No snapshots were updated and no visual tests were modified.

Build 3 initially exposed one real failure-clusters corrupt-index defect, which was fixed in
`dashboard/server.ts` and then verified by the 15/15 OBS-003 rerun.

**Out of scope:** No new datastore, no write surface, no external targets, no AI/ML, no production
execution, no modification to existing API contracts or frozen history. `v1.0.0` remains untouched.

---

## Phase 20 — Observatory Dashboard Surface · COMPLETE

**ADR:** ADR-0043
**Scope:** One read-only `#observatory` dashboard section projecting the existing six
`/api/observatory/*` endpoints (runs, catalog, metrics, baseline, quarantine, failure-clusters).
The client is projection/render-only: it renders endpoint `data` as-is and performs no
client-side recomputation of verdicts, thresholds, SLOs, risk, flake, or catalog math. Phase 18
`Signal<T>` three-state semantics are rendered per panel: `available` renders data,
`unseeded`/empty renders a muted empty state, and `failed` renders the server error naming the
artifact. New UI copy is EN/FR per ADR-0018; identifiers, run ids, and artifact names stay
untranslated.

**Contract test:** `tests/smoke/OBS-004.spec.ts` (`OBS-004` catalog entry, automated) — genuine
endpoint envelopes replayed to the page through request interception; rendered surface asserted
equal to the endpoint JSON (equivalence oracle); each signal state renders its correct node;
override-refusal and read-only evidence-hash checks following the OBS-003 pattern; EN/FR key
presence with identifier byte-identity.

**Verification record:**

| Gate | Result |
|---|---|
| OBS suite (`@OBS-`) | 45 passed |
| Full suite (`npm run qa:all`) | 354 passed / 4 accepted visual divergences / 0 timed out / 0 skipped / 0 policy violations |
| `npm run preflight` | PASS |
| `git diff --check` | PASS |
| `npm run audit:deps` | 0 vulnerabilities |
| `v1.0.0` tag | untouched |
| No commit/push | confirmed |

The 4 full-suite divergences are the pre-existing accepted RESP-002/VISUAL-002 visual
divergences and are not Phase 20 regressions. No snapshots or baselines were changed.

**Out of scope (preserved):** No new API endpoint, reporting engine, store, write operation,
threshold/policy change, snapshot/baseline change, CI/dependency/config change, production
execution, Cohabit integration, or external target was introduced. `v1.0.0` remains frozen and
untouched. No commit or push accompanies this close-out record.

---

## Phase 21.1A — Frozen-tree Git forensics · READ-ONLY

**Status:** EVIDENCE RECOVERED — tag object peels to the frozen commit; verdict **CONSISTENT** after live read-only gate verification.

Read directly from `.git` (no writes, tag untouched):

| Fact | Value | Source |
|---|---|---|
| `v1.0.0` tag object / peeled commit | tag ref contains **`f36e57b2e04f58da450b7a151c7133abaac82074`** (annotated tag object); `git rev-parse 'v1.0.0^{commit}'` peels it to **`fb9f243e21fe0137faf8e64dfa0184b16e181cdc`** | `.git/refs/tags/v1.0.0`; tag object; live git peel check |
| CI run `36979733180` commit | **`efd6c67235bd5fd0b31aaa1c512344d46fb1c432`** ("test: serialize OPS-004 across CI browsers") | `.git/logs/HEAD` entry 88, `.git/logs/refs/heads/master` entry 86 |
| Green run `36380511181` commit | **`43d441ab4b1ddcb7a7860907309b70443672941f`** ("Add CI visual regression baselines") | reflogs entries 50/52 |
| `master` / `origin/master` / `HEAD` | **`b8d7fffb08b501e3a3fbfa5920049b692876b9f3`** (Phase 20) | `.git/refs/heads/master`, `.git/refs/remotes/origin/master` |
| Ordering | `43d441a → … → efd6c67 → fb9f243e → … → b8d7fff` linear; `f36e57b2` in **zero** of 99 HEAD + 97 master reflog entries | both reflogs |

Rendering-path narrowing (from spec/catalog reads): all four divergences capture
`page.goto('/')` — the placeholder root page — **not** the dashboard, so the Phase 16
dashboard live-region changes are not in the rendering path. Suspect set narrows to
`test-data/pages/placeholder.html`, `scripts/serve-local-placeholder.ts`,
`helpers/visual-regression/`, `configuration/web-server.ts`, plus runner/engine/font
environment. No concrete rendering-affecting change identified; the `43d441a..efd6c67`
diff/stat could not run (shell wedged — even `echo hi` timed out). Stale-baseline
hypothesis: **neither proven nor disproven**.

## Phase 21.1B — Release-truth gate · IMPLEMENTED

**Scope:** pure engine `reporting/release-truth.ts` + thin read-only CLI
`scripts/release-truth.ts` (`npm run release:truth`) + contract spec
`tests/smoke/OPS-005.spec.ts` + catalog entry `OPS-005`. The gate checks that tag commit,
recorded CI run/commit, ancestry, and the four accepted pixel counts agree, and always
reports `causalityProven: false` — consistency only, never a visual-causality finding.
Fail-closed (non-zero) on any mismatch or unreadable evidence; no writes of any kind.

**Verification verdict: CONSISTENT (exit 0)** — the annotated `v1.0.0` tag object `f36e57b2…`
peels to the expected commit `fb9f243e…`; CHANGELOG CI run/commit evidence, ancestry, and
all four accepted pixel counts also match. The gate intentionally reports
`causalityProven: false`, so this consistency result does not prove the visual root cause.

**Out of scope (preserved):** tag, snapshots, baselines, thresholds, VISUAL-002/RESP-002
tests, Playwright config, CI workflows, dashboard/production code, Phase 20 code — all
untouched. No commit or push accompanies this record.

---

## Phase 21.1C — Visual-divergence environment correlation · READ-ONLY

**Finding:** current local reproduction confirms the four accepted divergence counts exactly, but
does **not** prove the historical CI container switch was the root cause.

**Local reproduction evidence:** on the current Debian/Chromium environment, the existing frozen
snapshots reproduced the exact recorded pixel counts without modifying snapshots or baselines:

| Spec/state | Current local differing pixels | Accepted register |
|---|---:|---:|
| RESP-002 canonical viewport | 12,715 | 12,715 |
| VISUAL-002 default | 12,715 | 12,715 |
| VISUAL-002 details-expanded | 13,786 | 13,786 |
| VISUAL-002 echo-submitted | 13,342 | 13,342 |

**Rendering-path evidence:** both RESP-002 and VISUAL-002 navigate to `/`, the placeholder root.
Between the known-green baseline commit `43d441a…` and known-failing commit `efd6c67…`,
`test-data/pages/placeholder.html`, `helpers/visual-regression/`, `configuration/web-server.ts`,
and `playwright.config.ts` have no diff. `scripts/serve-local-placeholder.ts` changed only to add
strict `/api/*` JSON routes; its non-API `/` static-file path remains unchanged.

**Environment transition:** CI changed from the Ubuntu-host browser installation flow to the
pinned `mcr.microsoft.com/playwright:v1.63.0-noble` container at commit `21a6ce8` on 2026-10-02.
The recorded failing commit `efd6c67…` followed on 2026-10-03. This is a strong temporal and
reproduction correlation, not a proof of causality. Historical CI job/artifact retrieval is not
available through the current GitHub connection, so no claim stronger than correlation is made.

**Decision:** do not regenerate snapshots, change visual thresholds, or alter CI solely from this
evidence. `causalityProven` remains **false** and the four accepted divergences remain explicitly
accepted rather than silently normalized.

