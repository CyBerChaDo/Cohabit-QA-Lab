# Decision log

Decisions that constrain the architecture, recorded so that future changes either respect them or
knowingly supersede them. Each entry is enforced by configuration or verification where possible —
a decision that lives only in prose drifts.

---

## ADR-0001 — Browser execution scope: chromium locally, Firefox and WebKit remotely

- **Status:** Accepted
- **Date:** 2026-09-13
- **Supersedes:** nothing
- **Enforced by:** `configuration/projects.ts` (`BROWSER_EXECUTION_DECISION`,
  `executionHosts`, `assertProjectMatrixCoherent()`), called from the run planner — so every
  preflight and every run checks it.

### Context

Phase 0 measured the real capabilities of the development machine (Debian 13 arm64 inside PRoot on
an Android tablet), rather than assuming them:

| Browser | Local verdict | Extra system packages required |
|---|---|---|
| chromium (headless shell) | **runs** — launch 1032 ms, 9/9 repeat runs green | 0 (installed) |
| firefox | fails — 22 missing shared libraries | **84** |
| webkit | fails — 71 missing shared libraries | **267** (GTK4, GStreamer and dependencies) |

Constraints: 2.24 GiB memory available, 27 GiB free disk, PRoot-mediated syscalls, and this tablet is
the only development environment. CI exists only as an intention — no provider is chosen yet
(open decision), and the repository has no remote.

Cross-browser testing is genuinely valuable for a mobile-heavy product: WebKit approximates
Safari on iOS, and Firefox catches standards differences that Chromium hides.

### Decision

1. **Local execution is limited to chromium.** Firefox and WebKit are not run on this machine.
2. **Firefox and WebKit are assigned to a remote/CI execution environment.** They are deferred, not
   dropped, and the project matrix records them as `executionHosts: ['ci']`.
3. **Nothing changes for CI yet either.** The enabled set stays `chromium-desktop` on both hosts
   until Firefox/WebKit launch verdicts are recorded *in that environment*. Enabling a browser
   before its verdict exists manufactures failures that describe the environment.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Install the remaining 84 + 267 packages locally now | WebKit's GTK4/GStreamer chain is exactly the heavyweight infrastructure the project brief warns against early; ~1 GiB and a large package surface land on the only development machine. |
| Install Firefox locally only (84 packages) | Halves the cost but not the core problem: it adds a second engine's runtime and flake surface while the system under test is still a placeholder page, so the coverage gained is approximately zero. |
| Run chromium only, forever | Rejected as a *permanent* position. WebKit/Safari behaviour is material for a mobile product; this is a sequencing decision, not a scope reduction. |
| Enable all three browsers and let the failures stand | Would produce a red suite that reports the machine's dependencies rather than Cohabit's behaviour, destroying the signal the QA Lab exists to provide. |

### Rationale

- **Cross-browser value is currently near zero and becomes real later.** Phase 1 targets a
  repo-owned placeholder page. Browser-engine differences matter once Cohabit is the system under
  test (Phase 2+) and during responsive and accessibility work (Phase 3).
- **A runner is the better home for a matrix.** A remote environment executes all three engines
  natively and in parallel, without consuming the developer's memory and disk — the architecture
  already externalises environment and projects precisely so this is a configuration change.
- **Signal quality on the only development machine matters more than engine count.** Every added
  engine multiplies runtime and flakiness, and a flaky test is treated in this project as a defect.
- **The decision is cheap to reverse**, and the reversal path is written down below.

### Consequences

- Local runs do not verify cross-browser behaviour; the run banner states this explicitly, and the
  planner adds a note on local runs listing the deferred browsers. A limitation that is reported is
  a known limitation rather than a silent one.
- The generated matrix contains 21 browser × viewport combinations (3 × 7); only one is enabled.
  The rest are visible with reasons.
- The run banner warns if an enabled project's browser is recorded as unable to launch locally
  (`helpers/browser-verdicts.ts`), so a future misconfiguration is loud.
- Firefox and WebKit cannot be considered "covered" in any report until a verdict is recorded in
  the remote environment. Reporting must not imply otherwise.

### Reversal path

If local Firefox is wanted — for example before Phase 3 responsive work:

1. `npx playwright install-deps firefox` (84 packages; `--dry-run` first to review them).
2. `npm run probe:browsers firefox` to record a verdict in
   `artifacts/env/browser-launch-report.json`.
3. Add `'firefox'` to `BROWSER_EXECUTION_DECISION.localBrowsers` and add the intended
   `firefox-*` project name to `ENABLED_PROJECT_NAMES` in `configuration/projects.ts`.
4. `npm run verify && npm run preflight` — the coherence invariant and the banner will confirm it.

If a decision is later made to run the matrix in CI, that requires the open provider decision to be
resolved first; `executionHosts` already models the `ci` host so no restructuring is needed.

### Amendment — 2026-09-13: enablement became per host

Original wording said "the enabled set stays `chromium-desktop` on both hosts until Firefox/WebKit
launch verdicts are recorded in that environment". Enablement is now modelled **per host**
(`enabledOn`), so CI runs chromium, Firefox and WebKit while local remains chromium-only.

The ADR's condition is not weakened, it is satisfied by the pipeline itself: the workflow runs
`probe:browsers` before the suite, which records launch verdicts *for that environment*, and each
run's `globalSetup` compares the matrix against that report and aborts before launching anything if an
enabled browser cannot start. A browser is therefore still enabled only where a verdict exists — the
verdict is simply produced by the same run that depends on it.

Two invariants keep this honest, both enforced in `assertProjectMatrixCoherent()`:

- `enabledOn` must be a **subset** of `executionHosts`, so a browser can never be enabled on a host the
decision did not assign it to;
- every browser must remain classified, and every browser excluded locally must still carry its
  recorded package cost.

See `documentation/ci.md` for the pipeline and its artifact rules.

### Open dependency

The CI *provider* is now assumed to be GitHub Actions — an assumption, not a recorded decision, since
the repository has no remote and no provider was chosen. The pipeline is deliberately
provider-agnostic: `npm run ci` composes the whole sequence as npm scripts, so a different provider
needs a thin wrapper rather than a rewrite.

Separately, two operational decisions — artifact retention and repository visibility — are tracked in
`documentation/open-decisions.md`. The third, whether mutable environments must always set
`COHABIT_ALLOWED_HOSTS`, has been resolved as yes — see ADR-0006.

---

## ADR-0003 — The auth adapter never fabricates a session

- **Status:** Accepted
- **Date:** 2026-09-15
- **Supersedes:** nothing
- **Enforced by:** `helpers/cohabit/auth-adapter.ts` (`REAL_LOGIN_IMPLEMENTED`, `createRealSession()`
  throwing), `configuration/auth.ts` (`isAuthReuseAvailable`), `configuration/env.ts`
  (`COHABIT_AUTH_REUSE` validation), pinned by `INFRA-009`.

### Context

Real Cohabit authentication has never been supplied. The most expensive kind of false confidence in a
QA system is a session that "succeeds" without authenticating anything: the suite reports green while
testing nothing.

### Decision

1. `createRealSession()` always throws `AuthNotImplementedError` until the real flow is implemented;
   it never returns a stub or a placeholder dressed up as authentication.
2. Non-local environments can only offer session reuse once `REAL_LOGIN_IMPLEMENTED` is true **and**
   the operator opted in via `COHABIT_AUTH_REUSE=true`. The opt-in alone never works.
3. Setting `REAL_LOGIN_IMPLEMENTED` without implementing the function body is a configuration error,
   called out by name rather than silently accepted.
4. The contract is pinned by a test (`INFRA-009`), so weakening it is a visible change, not a prose
   drift.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Return a placeholder session for non-local environments | The same "quiet fake" failure mode this ADR exists to prevent. |
| Rely only on documentation stating the login is not implemented | Documentation drifts; a test that asserts the throw makes the contract falsifiable. |

### Consequences

- Local harness plumbing is unaffected: placeholder session state is harness-owned furniture,
  explicitly labelled, and verified by the `INFRA-005` / `INFRA-001` pairing.
- When the real flow is supplied, the change is confined to the adapter (implement the function, set
  the flag), and `INFRA-009` plus the `loadConfig` warnings update accordingly.
- `COHABIT_AUTH_REUSE` in `.env.example` documents the future opt-in honestly rather than implying it
  works today.

---

## ADR-0002 — Accessibility scanner tooling is deferred to Phase 3

- **Status:** Accepted
- **Date:** 2026-09-15
- **Supersedes:** nothing
- **Enforced by:** documentation only; the A11Y-001 spec exercises dependency-free DOM heuristics rather than an external scanner, so the absence of axe-core is a recorded deliberate choice rather than an omission.

### Context

Phase 1.5 builds the first automated accessibility-checking entry (`A11Y-001`) and the mechanism for the future A11Y catalog. The logical next question is whether a real WCAG scanning library should be introduced now.

axe-core is the obvious candidate and is widely trusted. Introducing it now, against a placeholder page, would however:

1. **Fabricate coverage.** A scanner is only as useful as the rules it is run against and the real page it is run on; running it against harness furniture proves the library is installed, not that Cohabit is accessible.
2. **Lock the harness into a scanner API before there is a real page to validate against.** The integration surface (configuration, report parsing, finding classification) should be shaped by a real target, not a placeholder.
3. **Add weight to a development tablet that has 2.24 GiB available.** axe-core is small, but the integration and reporting layers it implies are non-trivial and are better sequenced once functional smoke coverage is stable.
4. **Misrepresent Phase 1.5's proven value.** Phase 1.5 proves the detector layer is *sharp* in both directions (clean page → no findings; deliberately defective page → every planted kind detected). Adding a scanner now would blur that proof with library integration work.

The dependency-free heuristic baseline (findings for unlabeled controls, unnamed buttons and heading-order jumps, collected inside the page) is not a replacement for a real scanner, and is not claiming to be. It exists so the two-direction sharpness proof exists now, before a real page does.

### Decision

1. **axe-core is not introduced in Phase 1.5.**
2. **The dependency-free heuristic baseline is the accessibility foundation for now.** It is exercised in both directions, proves the collector mechanism, and is the surface against which a real scanner will later be integrated.
3. **axe-core remains a Phase 3 entry-point.** When Cohabit is the system under test and real pages exist, a spec-bound axe-core integration is introduced against those pages, not against the placeholder.
4. **The decision is recorded here, not enforced mechanically.** There is no package-lock or configuration-level guard; the decision is understood to be a sequencing choice, not a safety invariant.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Introduce axe-core now against the placeholder | Fabricates coverage; integration surface shaped by nothing real; adds work without adding meaningful signal. |
| Defer accessibility entirely | Rejected: the two-direction sharpness proof and the detector layer have value now and prove the collection mechanism works before it is relied upon. |
| Build a thin adapter layer now and fill in axe-core later | Over-engineering for a page with zero accessibility issues; the adapter layer will be shaped by the real scanner API when it is introduced. |

### Consequences

- Phase 1.5's `A11Y-001` entry proves the mechanism is trustworthy in both directions, but does not claim WCAG coverage.
- When axe-core is introduced in Phase 3, it sits alongside the heuristic baseline rather than replacing it; the baseline has different cost characteristics (no external dependency, runs inside the page) and different signal (designed-for-test heuristics, not full WCAG rule sets).
- The A11Y catalog domain exists and is exercised, so Phase 3 expands it rather than creating it.

---

## ADR-0004 — A test may only run against environments it declares

- **Status:** Accepted
- **Date:** 2026-09-15
- **Supersedes:** nothing
- **Enforced by:** `configuration/risk.ts` (`evaluateEligibility`), `configuration/plan.ts`
  (run planning), `fixtures/safety-guard.ts` (runtime guard), `scripts/verify-catalog.ts`
  (`assertProductionEligibilityIsSafe(TEST_CATALOG.map(toRiskProfile))`), pinned by `INFRA-010`.

### Context

The catalog `environments` field existed as inert metadata: nothing consumed it, so a test written
and reviewed for `local` could silently run against another environment the first time a pipeline
aimed `TEST_ENVIRONMENT` somewhere else. Production eligibility was checked, but *which* environments
a test was valid for was not.

### Decision

1. `RiskProfile` carries `environments` (transcribed by `toRiskProfile`), and every eligibility
   decision requires the target environment to be in the declared set — in both the mutable branch
   and the production branch of `evaluateEligibility`.
2. A test that declares `production` is eligible in production **only if it is also productionSafe**
   (read-only, no side effects) and the verifier invariant holds; a `productionSafe` entry must
   explicitly declare `production` — implicit production is rejected by
   `assertProductionEligibilityIsSafe`.
3. The verifier now validates declared environments directly (non-empty, known names) in addition to
   the eligibility invariant.
4. Adversarial pure-logic coverage (`INFRA-010`) pins every direction of the contract, so weakening
   it is a visible change.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Leave `environments` as metadata and only enforce risk class | Non-local mutable environments (test/staging/beta) are exactly where a wrong assumption is cheapest to make and most costly to discover; the declared set is the reviewable statement of intent. |
| Enforce only in planning, not at runtime | The runtime guard exists because "should have been prevented" is not a guarantee; the same rule must be enforced at every layer. |

### Consequences

- Every catalog entry's `environments` is now load-bearing; the verifier refuses empty or unknown sets.
- A production-eligible entry must say so explicitly and correctly; entries today (HEALTH-001..003)
  already declare all five environments and remain production-eligible.

---

## ADR-0005 — The artifact-tracking guard fails closed

- **Status:** Accepted
- **Date:** 2026-09-15
- **Supersedes:** the previous warn-and-continue behaviour in `scripts/verify-catalog.ts`
- **Enforced by:** `scripts/verify-catalog.ts` (`checkTrackedFiles`).

### Context

The verifier's artifact-commit check ("no artifact, environment file or credential store tracked by
git") degraded to a warning when Git state could not be read. A warning is invisible to most
consumers of a gate, so a repository could be certified "OK" while sensitive evidence was committed —
the check effectively did not exist.

### Decision

When `git ls-files` cannot be read, catalog verification **fails** rather than warns: unreadable Git
state in this repository is a defect, not a mode. There is no by-design exception, because a working
tree without readable Git state cannot honestly certify that no sensitive artifact has been committed.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Keep the warning and document it | The guard is the thing that makes A3-secret evidence structurally impossible to commit; a check that can silently skip itself is not a guard. |
| Add an opt-out flag for non-git contexts | Any opt-out is a hole in a safety invariant, and no legitimate target context lacks Git (the repository is always a checkout). |

### Consequences

- `npm run verify` now requires a readable working tree; a git-less export cannot pass verification,
  which is the correct failure mode.
- The failure message names the remediation ("The verifier must run in a context where the git working
  tree is readable") so the failure is actionable rather than cryptic.

---

## ADR-0006 — The host allowlist is mandatory for every non-local environment

- **Status:** Accepted
- **Date:** 2026-09-15
- **Supersedes:** the production-only mandatory rule and the mutable-environment warning
- **Enforced by:** `configuration/env.ts` (`loadConfig`), pinned by `HEALTH-003`.

### Context

`COHABIT_ALLOWED_HOSTS` was mandatory only for production; a mutable environment with a mismatched
(or absent) allowlist produced a warning. Once pipelines target test/staging/beta Cohabit URLs
(references open-decision-3 in `documentation/open-decisions.md`), a typo there can aim the suite at
an unintended host with no hard stop — the same hazard the production rule already guards against.

### Decision

1. `COHABIT_ALLOWED_HOSTS` is **mandatory for every non-local environment** — test, staging, beta
   and production. Missing or mismatched is a `ConfigurationError`, never a silent default or a
   warning.
2. `local` is the single documented exception: a wrong value there cannot reach a real system, so it
   tolerates a missing or mismatched allowlist and reports a mismatch as a warning rather than refusing.
3. The contract is pinned by `HEALTH-003` for every environment name, both directions (valid resolves,
   missing/mismatched throws), and by `configuration/env.ts` as the enforcement point.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Extend the mandatory rule to CI runs only | The hazard is about targeting a real host, not about who runs it; the rule belongs in configuration, which is the single place every run goes through. |
| Keep the warning for mutable environments | The open decision was resolved to "yes — required"; a warning is the thing that was already shown to be easy to miss. |

### Consequences

- Any pipeline or developer targeting a non-local environment must now supply a matching allowlist; the
  failure names the missing or mismatched value and why.
- `.env.example` and `documentation/ci.md` document the mandatory rule with `local` as the stated
  exception.
