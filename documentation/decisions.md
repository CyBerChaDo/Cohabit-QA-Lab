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
