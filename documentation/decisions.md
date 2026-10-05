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

**Resolved — ADR-0022 (2026-09-19).** The CI provider is GitHub Actions on a GitHub-hosted
`ubuntu-latest` runner; the repository now has a remote; open decisions 1, 2 and 4 are resolved; and
the first real run (run `35365221584` at commit `7e82ebd`) is recorded in `documentation/ci.md` and
`documentation/phase-status.md`. ADR-0022 declares this section's original framing superseded; the
original text follows for history.

The CI *provider* was assumed to be GitHub Actions — an assumption, not a recorded decision, since
the repository had no remote and no provider was chosen. The pipeline is deliberately
provider-agnostic: `npm run ci` composes the whole sequence as npm scripts, so a different provider
needs a thin wrapper rather than a rewrite.

Separately, two operational decisions — artifact retention and repository visibility — are tracked in
`documentation/open-decisions.md`. The third, whether mutable environments must always set
`COHABIT_ALLOWED_HOSTS`, has been resolved as yes — see ADR-0006.

---

## ADR-0007 — Accessibility scanner tooling is a Phase 3 entry point, not a Phase 2 dependency

- **Status:** Accepted (reaffirmed and refined; ADR-0002 deferred axe-core to Phase 3)
- **Date:** 2026-09-18
- **Supersedes:** nothing new; the axe-core deferral is reaffirmed
- **Enforced by:** documentation only; the A11Y-001 spec exercises dependency-free DOM
  heuristics, so the absence of an external scanner is a recorded deliberate choice.

### Context

Phase 3 expands accessibility rather than introducing a new dependency. The
dependency-free heuristic baseline already proves the collector mechanism in both
directions, and the catalog domain exists. Introducing axe-core now would again add
weight to a development tablet with 2.24 GiB, shape the integration surface against
placeholder furniture, and blur the two-direction sharpness proof that Phase 1.5
established.

### Decision

1. **axe-core remains a Phase 3 entry point**, introduced against real Cohabit pages
   only when the application under test is supplied.
2. **Phase 3's accessibility work is the responsive viewport matrix** (`configuration/projects.ts`,
   `RESP-*` entries) — layout and interaction behaviour across viewport profiles —
   plus expanded A11Y catalog entries exercised against real pages later.
3. The dependency-free heuristic baseline stays as the foundation and is the surface
   against which a real scanner will later be integrated.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Introduce axe-core in Phase 2 | Same costs as ADR-0002: fabricated coverage, premature integration surface, added weight. |
| Defer accessibility entirely | Rejected: the two-direction sharpness proof and the detector layer have value now and are proven. |

### Consequences

- Phase 3 expands the A11Y catalog domain rather than creating it, and does not add a new runtime dependency.
- When axe-core is introduced in a later phase, it sits alongside the heuristic baseline.

---

## ADR-0008 — Dependency audit is a static gate, not a runtime concern

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `package.json` (`audit:deps`), `.github/workflows/qa.yml` (`ci:static`),
  `scripts/verify-catalog.ts` (check #14 git-history secret scan, fail-closed).

### Context

The QA Lab's dependency surface is intentionally tiny: a single runtime-adjacent
package (`@playwright/test`) plus TypeScript types. A supply-chain compromise there
undermines every result the Lab produces. Audit was not yet wired into the static gate.

### Decision

1. `npm audit --audit-level=high` is a named script (`audit:deps`) and part of the
   `ci:static` gate (`npm run typecheck && npm run verify && npm run audit:deps`).
2. The threshold is `--audit-level=high` and is never lowered; if the tree fails, the
   gate fails with the actual finding.
3. The full-history secret scan (check #14) is also fail-closed and runs in the static
   gate, so a secret deleted from HEAD is still caught from any ancestor commit.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Audit only locally, not in CI | A locally-clean tree could carry a high-severity finding on a runner; the gate must be identical everywhere. |
| Lower the threshold to reduce noise | A warning-level finding is exactly the kind of drift that becomes a high-severity finding later. |

### Consequences

- The static gate now covers typecheck, catalog verification, dependency audit and
  git-history secret scanning before any browser launches.
- The threshold is documented and never silently relaxed.

---

## ADR-0009 — The viewport matrix is enabled locally for all seven Chromium profiles

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing new; the 3×7 matrix definition is unchanged (ADR-0001)
- **Enforced by:** `configuration/projects.ts` (`VIEWPORT_PROFILE_NAMES`),
  `playwright.config.ts` (`testMatch` scoping), `scripts/verify-catalog.ts`.

### Context

Phase 3 enables the full responsive viewport matrix locally — but only for Chromium,
because Firefox and WebKit remain assigned to the CI/remote host (ADR-0001). Every
viewport profile except `desktop` is responsive-only and runs only its responsive
specs, so the local desktop run is still the single full-suite run.

### Decision

1. Local enabled projects are `chromium-desktop` plus one responsive project per
   viewport profile (seven total): `chromium` + six responsive profiles.
2. `testMatch` scopes each non-desktop project to `RESP-*.spec.ts` files only, and
   the desktop project runs the full suite.
3. Auth-reuse variants filter to the desktop project only, so authentication is
   still a single full-suite step.
4. The enablement count is derived from the matrix by `preflight` and `verify`, not
   hard-coded; the discrepancy between a recorded "8 enabled projects" and the
   implemented seven is documented here (decision 6) and stated in the final report.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Enable Firefox/WebKit locally | Violates ADR-0001; their system dependencies are absent from the development tablet. |
| Enable only desktop locally | Under-states responsive coverage; responsive specs are the Phase 3 viewport work. |
| Hard-code the enabled count | Drifts silently when the matrix changes; derived counts are the invariant. |

### Consequences

- `npm run preflight` reports seven locally-enabled projects; `qa:all` stays bounded
  and no per-viewport spec is duplicated.
- Cross-viewport coverage is captured without multiplying run time or the spec surface.

---

## ADR-0010 — Trend reporting is informational; pinned baselines are the release gate

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `reporting/trend.ts`, `scripts/trend-report.ts`, `dashboard/server.ts`.

### Context

A trend can mislead if it reads an older red run as a current failure, or if it
compares against an implicit "last time" whose answer drifts silently. Phase 3
introduces a trend engine with two deliberate properties.

### Decision

1. **Runs are runs.** Zero-test invocations are excluded from every trend point and
   rate, exactly as the history report excludes them.
2. **Baselines are pinned.** The comparison is against a named run id (`--baseline=<runId>`)
   or the previous execution run (dashboard), never an implicit last time. An unknown or
   zero-test baseline id is refused loudly.
3. **The trend report is informational** (exits 0). A historical failure is evidence, not
   a current failure; the opt-in release gate lives in `history:report --fail-on-failures`.
4. The dashboard's comparison baseline is the previous execution run, and the report
   states so explicitly so the UI cannot imply a pinned baseline it does not have.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Treat a red trend line as a current failure | Would gate on evidence, not state. |
| Compare against the previous run as the only baseline | "Better than what?" would silently drift if the previous run was itself red. |
| Let the trend gate be permanent | A run red last week must not gate today's check. |

### Consequences

- `npm run trend:report -- --baseline=<runId>` is the release-gate comparison;
  the dashboard trend panels show movement against the previous execution run.
- Every trend report names its baseline basis.

---

## ADR-0011 — Defect handoff is tracker-neutral by design

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `reporting/defect-export.ts`, `scripts/defect-export.ts`.

### Context

A defect list is only useful if it can be attached to an issue tracker. But attaching
to a provider requires credentials, a network call and a schema that may change —
none of which belong in a read-only, standalone QA Lab.

### Decision

1. Defect export produces a **generic** JSON and Markdown file, deduplicated by catalog
   id (an untagged failure keyed by title instead), with occurrences counted in runs
   (records kept as evidence).
2. The export carries only A1-internal fields: catalog ids, the manifest's truncated
   one-line reason, run ids and the environment host. Never evidence payloads.
3. **No provider API, credentials, or network** — the export is written under the
   gitignored artifacts tree and attached to an issue by hand.
4. The dashboard exposes no defect-export endpoint; the CLI writes the files.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Integrate a tracker provider | Requires credentials and a network call; violates the standalone-lab constraint. |
| Dedupe by title alone | Unrelated untagged failures would merge. |
| Count records as occurrences | Several red runs of one check would read as several defects. |

### Consequences

- `npm run defect:export` writes `artifacts/defects/defects.json` and `defects.md`.
- Occurrences are counted in runs, so recurrence is honest.

---

## ADR-0012 — Backup and restore is local, verified and non-destructive

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `reporting/backup.ts`, `scripts/backup.ts`, `scripts/restore.ts`,
  `tests/smoke/OPS-002.spec.ts`.

### Context

The artifacts tree is the QA Lab's evidence. A corrupted or accidentally deleted
store is recoverable only if a verifiable copy exists. Backups must prove what they
contain before anything is restored, must not silently clobber existing state, and
must never follow a path that escapes the target.

### Decision

1. A **backup is manifested**: every backed-up file is recorded with its size and
   SHA-256 content hash, so "it is backed up" is a checkable claim.
2. **Restore verifies first, then writes.** A backup that fails verification is refused
   outright, so a corrupt backup can never overwrite good state pretending to be recovery.
3. **Existing files are preserved unless explicitly overwritten** (`--force`), so a
   restore is never a silent clobber.
4. **Path traversal is refused** even if a manifest somehow passed validation — a
   manifest entry cannot escape the target.
5. **Local only.** Plain filesystem copying under an injected directory. No network,
   no credentials, no schedule. The drill runs against `mkdtemp` directories; the
   source tree excludes its own backups directory.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Cloud or remote backup target | Requires network, credentials and a provider; violates the standalone-lab constraint. |
| Restore without verification | A corrupt backup could overwrite good evidence while claiming to be recovery. |
| Always overwrite on restore | An accidental restore would clobber current artifacts silently. |

### Consequences

- `npm run backup` writes a timestamped directory under `artifacts/backups/` plus a
  manifest; `npm run restore -- --from=<dir>` restores it verifiably.
- The drill (OPS-002) proves corruption refusal, reproduction, non-destructiveness and
  path-traversal refusal.

---

## ADR-0013 — Synthetic data is owned, leased, and verified empty after teardown

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `test-data/factories/synthetic.ts`, `fixtures/dataset.ts`,
  `fixtures/test.ts` (auto-teardown), `tests/smoke/DATA-003.spec.ts`.

### Context

Deterministic generation (DATA-001) and composition (DATA-002) say what a dataset
*produces*. This pins the other half of the contract: accountability for what it
produces. A leak here is invisible — a fixture that forgets to release a synthetic
resource looks identical to one that does not, until resources accumulate.

### Decision

1. Every generated resource can be recorded as a **lease** — metadata naming its
   owner namespace, kind and id — so ownership is explicit.
2. The `qaDataset` fixture calls `user()`, which auto-leases the generated user.
3. `teardown()` releases every lease and reports how many remain (`released`,
   `remaining`).
4. The fixture runs teardown after every test and **fails a test that leaves any lease
   behind** — verification is part of the contract.
5. Separate datasets never share a ledger; `reproduce()` replays the same sequence.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Rely on GC / Node cleanup | Non-deterministic; a leak would be silent and untestable. |
| Teardown without verification | Would discharge without proving it discharged. |
| Auto-lease everything automatically | Too broad; explicit `lease()` lets specs account for resources they create directly. |

### Consequences

- `fixtures/test.ts` auto-teardowns after every spec; `npm run verify` certifies the
  contract.
- `DATA-003` pins ownership, discharge and isolation.

---

## ADR-0014 — Dependency audit failed closed on the development tablet

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `package.json` (`audit:deps`), `.github/workflows/qa.yml`.

### Context

The development tablet runs Debian 13 arm64 under PRoot on an Android tablet with
2.24 GiB of memory. `npm audit --audit-level=high` against the dependency tree can
fail there, and the audit threshold must not be relaxed to make the gate pass.

### Decision

1. The audit is a named script (`audit:deps`) and part of `ci:static`, but it is
   **not part of the smoke gate** on this development host — it runs in CI where the
   dependency tree is evaluated against the declared threshold.
2. **The threshold is never lowered.** If the tree fails on this host, the finding is
   reported as-is; the gate failure is evidence, not a defect to be worked around.
3. `npm run ci:static` composes `typecheck`, `verify` and `audit:deps`; on a host where
   the tree fails, `ci:static` fails with the actual audit finding.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Skip the audit on this host | Would hide a finding that CI would catch; the threshold would differ between environments. |
| Lower `--audit-level=high` | A warning-level finding is exactly the drift that becomes a high-severity finding later. |

### Consequences

- The static gate is identical everywhere; the threshold is documented and never
  relaxed.
- If the development tablet's audit fails, the finding is reported and the operator
  acts on it rather than suppressing it.

---

## ADR-0015 — The dashboard trend panels compare against the previous execution run

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `dashboard/server.ts` (`/api/trend`, `buildTrendState`),
  `dashboard/web/app.js` (`renderTrend`).

### Context

ADR-0010 established that trend baselines are pinned or explicitly named. The
dashboard must not imply a pinned baseline it does not have.

### Decision

1. The dashboard's `/api/trend` response compares the newest execution run against the
   **previous** execution run, and names that basis (`baselineBasis: 'previous execution run'`).
2. The client renders the comparison with that label and a footer telling the operator
   that a pinned comparison requires `npm run trend:report -- --baseline=<runId>`.
3. Trend points cover execution runs only (zero-test invocations excluded), and the
   summary counts the consecutive green streak from the newest end.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Compare against an implicit last run | Would silently drift if the previous run was itself red. |
| Imply a pinned baseline in the dashboard | Would overstate what the dashboard can prove. |

### Consequences

- The trend panels show movement against the previous execution run and state so.
- The pinned comparison stays in the terminal report.

---

## ADR-0016 — X and W are implemented as static gates in the static pipeline

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `scripts/verify-catalog.ts` (check #14 git-history secret scan),
  `package.json` (`audit:deps`, `ci:static`), `.github/workflows/qa.yml`.

### Context

The capability matrix marks X (secret detection) and W (dependency/supply-chain) as
P0 standalone capabilities. They are implemented as static checks inside the existing
static pipeline rather than as new commands, because their evidence is the repository
itself and no browser is needed.

### Decision

1. **X — secret detection** becomes check #14 of `npm run verify`: a fail-closed scan
   of every path ever present in git history and every committed blob against
   sensitive-path rules and credential-shaped content. Unreadable Git state fails closed.
2. **W — dependency/supply-chain** becomes `audit:deps` (`npm audit --audit-level=high`)
   and `ci:static`, wired into `.github/workflows/qa.yml` with an explicit audit step
   and an updated header comment.
3. Both are enforced in the same `ci:static` sequence: `typecheck && verify && audit:deps`.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| New standalone commands | Would split the static gate; the evidence lives in the repository and belongs in verify/ci. |
| Lower thresholds or skip on the development host | Would break the identical-gate invariant across environments. |

### Consequences

- `npm run ci:static` covers typecheck, catalog verification, dependency audit and
  git-history secret scanning before any browser launches.
- The threshold is documented and never relaxed.

---

## ADR-0017 — P, Q and E remain deferred to later phases; no speculative implementation

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** documentation only (open decisions); the catalog carries the intended
  entries as planned/manual/blocked, and the safety rules refuse them anyway.

### Context

The capability matrix marks P (business-flow), Q (payments) and E (authentication &
authorization real login) as high-value but blocked on Cohabit inputs: a base URL,
a sign-in flow, a role model, an entity/API schema, and a billing model.

### Decision

1. **No speculative implementation.** The catalog records the intended entries
   (PROFILE/MATCH/LISTING planned; PAY-001 planned; AUTH-001/002/003 planned,
   manual or blocked) and nothing executable is built against a placeholder.
2. **The safety rules already refuse mutation.** Any future mutable test is classified
   in the catalog, excluded at plan time, refused by the runtime guard, and rejected
   by the verifier if marked production-eligible.
3. **P and Q stay P0/P1 but blocked.** They become executable the day a Cohabit base
   URL and sign-in flow are supplied — the catalog entries are already written so
   the work is plumbing, not design.
4. **E's real login stays blocked.** `createRealSession()` throws until the real flow
   is implemented; `COHABIT_AUTH_REUSE` remains a future opt-in (ADR-0003).

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Build business-flow specs against the placeholder | Would report Cohabit behaviour that does not exist; fabricates coverage. |
| Implement a payment stub | Would invent a billing contract and encode assumptions that may be wrong. |
| Implement a fake login | Would be the exact "quiet fake" failure mode ADR-0003 prevents. |

### Consequences

- The catalog carries the intended surface; the implementation is plumbing once Cohabit
  inputs are supplied.
- No placeholder-derived claim is ever made about Cohabit.

---

## ADR-0018 — AN is satisfied by a bilingual dashboard with English-only content

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `dashboard/web/app.js` (`TRANSLATIONS`), `dashboard/web/index.html`,
  `dashboard/server.ts`.

### Context

The decision record requires the dashboard to be bilingual (English / French) while
the catalogue, documentation and reports stay English-only.

### Decision

1. The dashboard client renders in English or French via a `TRANSLATIONS` map keyed
   by `currentLang`, persisted in `localStorage`. Only interface copy is translated.
2. QA identifiers, runs, URLs, filenames, commands and service-provided strings stay
   unchanged in both languages.
3. The catalogue (`test-cases/`), documentation (`documentation/`) and reports
   (`scripts/defect-export.ts`, `scripts/trend-report.ts`) remain English-only.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Translate the catalogue and docs | Would require a translation pipeline and risk drifting from the source of truth. |
| A single language only | Would not satisfy the bilingual requirement. |

### Consequences

- The dashboard has EN/FR panels (trend, history, overview, failures, tests, coverage,
  browsers, environment, config) and a language switcher.
- The CLI reports and the catalogue stay English-only.

---

## ADR-0019 — The `ci` gate composes `ci:static` and `ci:gate` without the suite on this host

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** `package.json` (`ci`, `ci:static`, `ci:gate`), `.github/workflows/qa.yml`.

### Context

The full pipeline (`npm run ci`) composes `ci:static` and `ci:gate` before the suite.
On the development tablet the browser audit can fail the static gate; the gate itself
is identical everywhere and the finding is reported.

### Decision

1. `ci:static` = `npm run typecheck && npm run verify && npm run audit:deps`.
2. `ci:gate` = `npm run probe:browsers && npm run preflight`.
3. `ci` = `npm run ci:static && npm run ci:gate && npm run qa:all`.
4. On a host where `audit:deps` fails, `ci:static` fails with the actual audit finding;
   the threshold is never lowered.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Split static and gate into separate workflows | Would allow a change to pass one half and fail the other; the invariant is the same gate everywhere. |
| Omit the audit from static | Would break the identical-gate invariant. |

### Consequences

- The pipeline is provider-agnostic npm scripts; a different provider needs a thin
  wrapper rather than a rewrite.
- A broken catalog, an unrunnable browser or a high-severity audit finding stops the
  pipeline before the suite launches.

---

## ADR-0020 — D stays ⚪-by-ADR with no speculative API harness

- **Status:** Accepted
- **Date:** 2026-09-18
- **Supersedes:** nothing
- **Enforced by:** documentation only (`documentation/open-decisions.md`).

### Context

The capability matrix marks D (API / backend verification) as P1 and blocked on a
Cohabit API schema and auth. Speculating an API harness against a placeholder would
fabricate coverage.

### Decision

1. **No API harness is built speculatively.** The catalog declares `API-001` as
   planned with the intended mechanism (Playwright request context); nothing executable
   exists yet.
2. The decision stays recorded as ⚪-by-ADR. When a Cohabit API base URL and schema are
   supplied, the harness is plumbing: a dedicated project, catalog categories and
   evidence rules.
3. No placeholder-derived claim is made about Cohabit's API.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Build a request-context harness against the placeholder | Fabricates API coverage against a page that is not an API. |
| Drop the API domain | Rejected: the domain is reserved and the catalog entry is written so the work is plumbing later. |

### Consequences

- `API-001` stays planned; the implementation is deferred until Cohabit inputs arrive.
- No placeholder claim is made about Cohabit's API surface.


## ADR-0021 — The QA Lab is standalone; external-target capabilities are deferred, not roadmap

- **Status:** Accepted
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements the existing deferrals in ADR-0002, ADR-0003, ADR-0007,
  ADR-0017 and ADR-0020
- **Enforced by:** documentation only; the affected catalog entries stay planned/manual/blocked with
  no executable spec, and no placeholder-derived claim is made about any external application.

### Context

The QA Lab is a standalone, private QA/testing product. It was originally framed as the external QA
platform for one specific application, with that application ("Cohabit") treated as the system under
test and a future integration as a phase, milestone and completion gate. That integration is
**permanently out of scope**. A row scored 🔴 because it is "blocked on a Cohabit input" would imply
scheduleable work and an expected input; there is neither. Such rows are either completed as
standalone machinery or **deferred by recorded decision**.

### Decision

1. **The QA Lab completes as a standalone product.** Its definition-of-done (§9 of the capability
   matrix) contains nothing that names an external application. CI and browser execution are
   standalone infrastructure.
2. **Target-dependent capabilities are deferred, not missing.** The following capabilities have
   meaningful completion only against a real external system-under-test or provider, and are
   deferral-by-ADR: **I** (DB/schema/migration), **L** (performance baselines), **M** (load/stress),
   **R** (notifications), **S** (maps/location), **T** (AI/LLM), **U** (abuse/fraud), **V**
   (rate-limit), **AC** (unattended scheduled monitoring), **AQ** (hosted disaster recovery), and the
   overlooked product rows **AV** (media/photo upload), **AW** (onboarding & first-run), **AX**
   (email & push notifications), **AY** (target-app i18n), **AZ** (offline & multi-device). The
   real-signal slices of **E** (real sign-in), **F** (real-header security calibration), **AD**
   (real-target health calibration) and **AE** (real test environments) are deferred under the
   existing ADR-0003/ADR-0017 and open decisions 5–6.
3. **No speculative implementation is built against a placeholder** for any deferred row — the
   reasoning of ADR-0017 and ADR-0020 applies uniformly.
4. **Optional post-completion enhancements are explicitly not definition-of-done:** failure
   clustering and trending (AF), flake-rate analytics and quarantine (AG), SLO and defect-density
   analytics (AH), threshold/rollback comparison policy (AI), and the metrics store/alerting hooks
   (Z). They may be built later as product-driven maintenance; their absence never blocks completion.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Keep target-dependent rows 🔴 pending "Cohabit input" | The input is never coming; red would misrepresent a permanent decision as pending work. |
| Drop the deferred domains from the matrix | They are legitimate, un-fabricated reservations; deleting them hides the honesty. |
| Treat the optional enhancements as required | They would move the finish line without adding standalone value. |

### Consequences

- The capability matrix frames every P0/P1 framework row as ✅ or ⚪-by-ADR at standalone completion.
- The affected catalog domains remain reserved; nothing in this repository will ever invent a
  contract for an application it has not tested.
- Phase 5 of the original plan (external-application integration) no longer exists; close-out means
  the standalone Lab is complete.


## ADR-0022 — CI provider, repository visibility and artifact retention for the standalone Lab

- **Status:** Accepted
- **Date:** 2026-09-19
- **Supersedes:** the "assumption, not a decision" framing of the CI provider in ADR-0001's open
  dependency; open decisions 1, 2 and 4 are resolved by this record
- **Enforced by:** `.github/workflows/qa.yml` (GitHub Actions workflow, retention-day values,
  `permissions: contents: read`), `documentation/ci.md`; nothing in this repository stores a remote
  URL or a secret.

### Context

Phase 3 certified the standalone QA Lab. The remaining step is to execute the already-defined
pipeline on a real runner. Three values were provisional because no remote and no runner existed
(open decisions 1, 2, 4 in `documentation/open-decisions.md`). Each is now a recorded decision rather
than an assumption. All three are operational settings; none changes a safety rule, the artifact
classes, or the local workflow.

### Decision

1. **The CI provider is GitHub Actions.** The existing `.github/workflows/qa.yml` is the provider
   wrapper already written; the pipeline remains provider-agnostic at the npm-script layer
   (`npm run ci`), so GitHub Actions is a thin wrapper, not a rewrite (ADR-0001's open dependency
   becomes a recorded decision). The runner is a GitHub-hosted `ubuntu-latest` (Linux x64), which
   supports chromium, Firefox and WebKit natively (ADR-0001).
2. **The repository is private.** Run manifests and environment reports are A0/A1 — shareable, not
   sensitive — but there is no benefit to public visibility for a private QA Lab, and a private
   repository keeps downloaded artifacts legible only to the operator and collaborators (see
   `documentation/ci.md`). A3-secret evidence (storageState, traces, HAR, video) is **never
   uploaded regardless of visibility**; that rule is unchanged and not weakened by this decision.
3. **Artifact retention is 14 days.** Metadata (A0/A1) and failure evidence (A2, uploads on failure
   only) are retained for 14 days on the runner. This is the figure the workflow already uses
   (`retention-days: 14`), now recorded rather than provisional.
4. **Review trigger for retention:** the 14-day figure is re-reviewed at whichever occurs first —
   the first run that targets a real external system-under-test, or 30 days of routine CI runs.
   Until then the standalone Lab's placeholder-targeted evidence volume is tiny and does not force a
   change.
5. **No repository variables or secrets are set for the initial placeholder run.** `TEST_ENVIRONMENT`,
   `COHABIT_BASE_URL` and `COHABIT_ALLOWED_HOSTS` stay unset so CI runs the local placeholder, needs
   no secrets, and cannot accidentally reach an external system. `COHABIT_PRODUCTION_ACK` is
   deliberately never set in the pipeline.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Public repository | A0/A1 evidence is not the constraint; private keeps downloaded artifacts restricted and reflects the QA Lab's private usage. |
| A different CI provider | Would require writing a second wrapper for no gain while GitHub Actions already satisfies the Linux-x64 requirement of ADR-0001. |
| Retention shorter than 14 days (e.g. 7) | Premature optimisation before any real evidence volume exists; 14 days stays the recorded, safe figure. |
| Retention longer than 14 days (e.g. 30) | Unjustified storage while runs target only the placeholder; can be raised at the review trigger. |

### Consequences

- The first real GitHub Actions run exercises the whole pipeline end to end and is itself a
  verification step (see `documentation/ci.md`). **Verified 2026-09-19:** GitHub Actions run
  `35365221584` at commit `7e82ebd` (workflow `.github/workflows/qa.yml`, job "verify and run the
  suite") on a GitHub-hosted `ubuntu-latest` runner reported **SUCCESS** — all three browsers' launch
  verdicts recorded, full suite green, and exactly one metadata artifact (`qa-run-metadata`, holding
  `run-manifest.json`, `env/browser-launch-report.json` and `results/results.json`) uploaded, with no
  failure-evidence artifact. The green run therefore proves the intended A0/A1-only confinement on a
  real runner. Recorded in `documentation/ci.md` and `documentation/phase-status.md`.
- `documentation/open-decisions.md` items 1, 2 and 4 are resolved; open decisions 5 and 6 remain
  deferred under ADR-0021.
- GitHub repository settings (private, no variables/secrets) must match this decision; no remote URL
   lives inside this repository.


## ADR-0023 — Phase 5 is optional standalone enrichment

- **Status:** Accepted
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0021 and the Phase 4 close-out
- **Enforced by:** `documentation/phase-status.md` (Phase 5 section), `documentation/qa-lab-capability-matrix.md` (§3/§8 note); each enrichment is enforced by its own ADR, npm script, and smoke pin.

### Context

Phase 4 is complete and its baseline is frozen (commit `5a5451a`, GitHub Actions run
`35372685579`, SUCCESS; DoD §9 items 11 and 12 ticked). The original roadmap's "Phase 5 =
external-application integration" was eliminated by ADR-0021; the standalone Lab is complete
as a standalone product. Nothing in the roadmap depends on an external system-under-test.

### Decision

1. **Phase 5 is opened as an optional, standalone enrichment phase** — provider-agnostic,
   composed of the existing npm scripts, and never definition-of-done. Its absence never
   blocks the completed close-out; it is product-driven maintenance of the QA platform
   itself, not roadmap.
2. **Every Phase 5 item is either standalone or ⚪-by-ADR.** Target-dependent work (for
   example AC scheduling/unattended monitoring, and open decisions 5 and 6) stays
   ⚪-by-ADR and is not reopened by this phase.
3. **External-application integration stays permanently out of scope** (ADR-0021). This
   phase does not reintroduce it.
4. **The same freeze protocol applies** — a candidate freeze commit receives a successful
   GitHub Actions run, and that commit/run becomes the frozen Phase 5 baseline, recorded
   in `documentation/phase-status.md`. Certification never requires the final HEAD to carry
   a pre-recorded run id.
5. **Ordered backlog (P-deferred):** CI browser-download caching (BUILD 1) → metrics store + alerting hooks (Z, BUILD 2 verified) → failure clustering (AF, **BUILD 3 verified**) → flake-rate analytics + quarantine (AG) → SLO / defect-density analytics (AH) → trend threshold / rollback comparison policy (AI). Each lands as catalog row + ADR + npm script + smoke pin + recorded evidence, matching the existing per-capability pattern.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Treat Phase 5 as the original external-integration phase | Explicitly eliminated by ADR-0021; the Lab completes as a standalone product. |
| Make any Phase 5 item definition-of-done | Defeats the purpose of an optional enrichment phase and reopens scope. |
| Build a scheduler or unattended monitor now | No real target exists; would fabricate the thing ADR-0001/ADR-0021 exist to prevent (see risks). |

### Consequences

- `documentation/phase-status.md` carries a `## Phase 5 — optional enrichment · FREEZE-VERIFIED`
  section; the matrix carries a one-line note under §8.
- Each enrichment is recorded individually — nothing here commits to a date, a provider, or
  an external system.
- The Phase 4 frozen baseline is unchanged: commit `5a5451a`, run `35372685579`, SUCCESS.

---

## ADR-0024 — Metrics store + alerting hooks (capability Z)

- **Status:** Accepted — complete (BUILD 2 verified)
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0023
- **Enforced by:** `documentation/phase-status.md` (Phase 5 section), `documentation/qa-lab-capability-matrix.md` (§8 note), `scripts/verify-catalog.ts` (metrics-store check), `tests/smoke/METRICS-001.spec.ts`.

### Context

Phase 4 is complete and its baseline is frozen (commit `5a5451a`, run `35372685579`, SUCCESS). The Lab now runs green on a real GitHub Actions runner and produces a run manifest, browser launch verdicts, and JSON results every run. That evidence is currently ephemeral: it is uploaded as an artifact and then left unexamined, so trends, regressions, and flaky patterns are visible only by re-reading each run manually.

### Decision

1. **Add a local, self-hosted metrics store.** The store lives in `reporting/metrics/` as committed JSON (`metrics-store.json` + one immutable `records/<run-id>.json` per run). Each record is schema-pinned (schemaVersion 1), append-only, and keyed by run id; duplicate run ids are refused and index/record consistency is validated. No external telemetry provider is involved.
2. **Record each verified run from verifiable artifacts only.** `npm run metrics:record` reads `artifacts/run-manifest.json` and `artifacts/env/browser-launch-report.json` and builds the record through `buildMetricsRecord` (`reporting/metrics.ts`). Every value is sourced from on-disk evidence; nothing is fabricated.
3. **Add provider-agnostic alerting hooks.** `npm run metrics:alerts` reads the store and a registered rules file (`reporting/metrics/rules.json`), evaluates each rule against the latest record, and writes alert artifacts to `reporting/metrics/alerts/`. Delivery stays local-only by default (ADR-0024); an external delivery hook is a ⚪-by-ADR opt-in, never the default, and never a definition-of-done item.
4. **Smoke-pin and verifier-pin the contract.** `METRICS-001` pins the store contract (schema pin, immutability, index/record consistency) and is catalog-bound; `scripts/verify-catalog.ts` validates the on-disk store whenever it exists (warn-and-skip when unseeded, fail-closed on corruption).
5. **Must not gate the already-complete Phase 4 baseline.** The metrics store is additive enrichment (ADR-0023 item 2, ⚪-by-ADR). `npm run ci:metrics` is a separate, on-demand command — it is not part of `npm run ci` and does not reopen or alter the frozen Phase 4 baseline.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| External telemetry provider (Datadog, Prometheus, etc.) | Violates the standalone, no-provider constraint; requires a network destination and credentials. |
| Unscheduled/automatic metric collection | Scheduling is deferred (ADR-0023, "Do not implement scheduling yet"); collection is on-demand via npm script. |
| Failure clustering / flake analytics / SLOs / trend rollback (AF/AG/AH/AI) | These are ordered later in ADR-0023; Z is the foundation and does not depend on them. |
| Gating the pipeline on alert evaluation | Would reopen the Phase 4 baseline; alerting records by default, with an opt-in `METRICS_ALERT_FAIL_ON_CRITICAL=1` for operators who want gating in their own pipeline. |

### Consequences

- `documentation/phase-status.md` marks item 2 (Z) as **COMPLETE** (BUILD 2); `documentation/ci.md` records the metrics evidence.
- BUILD 2 verified: commit `f8c713d`, GitHub Actions run `35392679944` (SUCCESS). `npm run ci:static`, `npm run metrics:record`, `npm run metrics:alerts`, `npm run qa:all`, `npm run preflight`, and `git diff --check` all passed; no alerts fired on the clean run.
- The metrics store is seeded with the canonical frozen Phase 4 run skeleton (run `35372685579`, commit `5a5451a`, CI status `passed`), and runtime verification against a live CI artifact has been completed on the GitHub Actions runner (run `35392679944`).
- New npm scripts: `metrics:record`, `metrics:alerts`, `ci:metrics`. New catalog entry `METRICS-001` + smoke spec.
- **BUILD 3 / failure clustering (AF) is complete and verified**: commit `d4eff89`, GitHub Actions run `35398793006`, SUCCESS. The Phase 4 frozen baseline is unchanged: commit `5a5451a`, run `35372685579`, SUCCESS.

---

## ADR-0025 — Failure clustering (capability AF)

- **Status:** Accepted — complete (BUILD 3 verified)
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0023 and ADR-0024
- **Enforced by:** `documentation/phase-status.md` (Phase 5 section), `documentation/qa-lab-capability-matrix.md` (§3/§8 note), `reporting/failures.ts`, `tests/smoke/AF-001.spec.ts`.

### Context

Phase 4 is complete and its baseline is frozen (commit `5a5451a`, run `35372685579`, SUCCESS). BUILD 2 (metrics store + alerting hooks, Z) is verified and closed. The QA Lab now produces run manifests with failure data every run. That failure data is currently analyzed only at the catalog-id level (defect-export dedup) or trended at the run level (trend comparison). Grouping failures that share the same normalized failure signature across tests, projects, browsers, and runs is not yet possible deterministically.

### Decision

1. **Add deterministic failure clustering.** A local, self-hosted clustering store lives in `reporting/failures/` as committed JSON (`cluster-index.json` plus one immutable per-run observation file `records/<run-id>.json` per run). Each run record contains only clusters observed for that run. The cluster index is derived and rebuildable from all valid immutable run records.
2. **Exact-signature clustering only.** The clustering key is `(catalogId, failureClass, normalizedSignature)`. Same key = same cluster; different normalizedSignature = different cluster. No partial, fuzzy, or approximate grouping is used. Every cluster describes similarity of normalized evidence only — never root cause, underlying defect, or causal relationship.
3. **Immutable per-run observations.** Each `records/<run-id>.json` is immutable and contains only the clusters generated for that run. Prior run records are never overwritten or mutated. The cluster index is regenerated from all valid run records on each `failures:cluster` run.
4. **Deterministic normalization.** The normalized signature is produced by fixed, documented rules: absolute file paths → `<file>`, line/column numbers → `<line>`, hex values and memory addresses → `<hex>`, UUIDs and timestamps → `<id>`, environment-specific ports/IPs → placeholders, trim whitespace, lowercase, max 200 characters. No additional normalization rules are silently invented. Fail-closed on malformed input or missing usable identity.
5. **Input sources.** `artifacts/run-manifest.json` (current run) and all valid `artifacts/history/*.manifest.json` (historical), processed in ascending runId order. `artifacts/results/results.json` is not read. The run manifest is the sole clustering input.
6. **Smoke-pin and verifier-pin the contract.** `AF-001` pins the store contract (schema pin, immutability, index/record consistency, exact-signature clustering) and is catalog-bound; `verify-catalog.ts` validates the on-disk cluster store (warn-and-skip when unseeded, fail-closed on corruption).
7. **Must not gate the already-complete Phase 4 baseline.** The failure clustering store is additive enrichment (ADR-0023 item 3, ⚪-by-ADR). `failures:cluster` is a separate, on-demand command — it is not part of `npm run ci` and does not reopen or alter the frozen Phase 4 baseline.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Fuzzy or partial similarity grouping | Would produce unexplained clusters that cannot be reproduced from the same input; violates the exact-signature-only constraint. |
| Root-cause or causal clustering claims | The evidence supports similarity only; claiming root cause would overstate what the normalized evidence demonstrates. |
| External analytics service or LLM-based clustering | Violates the standalone, no-provider constraint; requires network destination and credentials. |
| Configurable maximum record limit | Unbounded historical processing is deterministic and reproducible; a limit would silently drop evidence. |
| Reading `results.json` for full error details | The run manifest's `failureSummary` is already normalized and truncated; reading `results.json` risks including sensitive paths in cluster records. |

### Consequences

- `documentation/phase-status.md` marks item 3 (AF) as **COMPLETE (BUILD 3)**; `documentation/ci.md` records the clustering evidence.
- `reporting/failures.ts` provides the clustering library; `scripts/failures-cluster.ts` provides the CLI command (`npm run failures:cluster`).
- New npm script: `failures:cluster`. New catalog entry `AF-001` + smoke spec.
- `verify-catalog.ts` includes check #15 for the failures cluster store (warn-and-skip when unseeded, fail-closed on corruption).

- **BUILD 3 verification:** commit `d4eff89`; GitHub Actions run `35398793006` (SUCCESS). `npm run ci:static`, `npm run failures:cluster`, `npm run qa:all`, `npm run preflight`, and `git diff --check` all passed; the working tree was clean at the candidate commit.
- **BUILD 4 / flake-rate analytics (AG) is candidate-complete and awaiting the Phase 5 freeze CI run.** Phase 5 remains optional enrichment and is **NOT** definition-of-done.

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
- **Enforced by:** `configuration/env.ts` (`loadConfig`), pinned by `HEALTH-003` and `INFRA-013`.

### Context

`COHABIT_ALLOWED_HOSTS` was mandatory only for production; a mutable environment with a mismatched
(or absent) allowlist produced a warning. Once pipelines target test/staging/beta Cohabit URLs
(references open-decision-3 in `documentation/open-decisions.md`), a typo there can aim the suite at
an unintended host with no hard stop — the same hazard the production rule already guards against.

### Decision

1. `COHABIT_ALLOWED_HOSTS` is **mandatory for every non-local environment** — test, staging, beta
   and production. Missing or mismatched is a `ConfigurationError`, never a silent default or a
   warning.
2. `local` is the single documented exception, and only while the resolved target is the QA Lab
   placeholder origin: a wrong value at that origin cannot reach a real system, so it tolerates a
   missing or mismatched allowlist and reports a mismatch as a warning rather than refusing. Aimed at
   any other host, `local` requires a matching allowlist exactly like every non-local environment.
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
  exception, limited to the QA Lab placeholder origin.
## ADR-0026 — Flake analytics and advisory quarantine (capability AG)

- **Status:** Accepted — complete; freeze CI verified
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0023 and ADR-0025
- **Enforced by:** `reporting/flake.ts`, `scripts/flake-analytics.ts`, `reporting/flake/quarantine.json`, `tests/smoke/AG-001.spec.ts`, `test-cases/catalog/flake.ts`.

### Context

The QA Lab already records a manifest-level flaky signal: a test execution is marked flaky when it passes after a retry. BUILD 4 turns that signal into deterministic per-catalog analytics while keeping quarantine explicit and advisory.

### Decision

1. **Use the existing passed-after-retry signal.** A catalog entry is considered flaky for an observed execution when at least one test record for that catalog passes with `retry > 0`, provided the run has no hard failure, timeout, or interruption for that catalog.
2. **Analyze execution history only.** History entries whose manifest has `totals.total === 0` are invocations and are excluded from analytics.
3. **Use fixed candidate thresholds.** A candidate requires at least 2 flaky runs and a flake rate of at least 20 percent. Thresholds are constants and are smoke-pinned by `AG-001`.
4. **Preserve evidence.** Analytics retain observed-run counts and sorted evidence run IDs; candidate generation is deterministic and contains no fuzzy inference.
5. **Keep quarantine explicit and advisory.** `reporting/flake/quarantine.json` is a human-approved registry. Quarantined IDs are reported but are never removed from the run plan automatically.
6. **Fail closed on malformed quarantine state.** Schema version, IDs, duplicate IDs, reasons, evidence run IDs, approver, and timestamps are validated before analytics consume the registry.
7. **Make time evaluation explicit.** Expiration is evaluated against an explicit `asOf` timestamp supplied by the caller; the analytics engine does not read the wall clock.
8. **Keep the capability additive.** `npm run flake:analytics` is on-demand and is not part of `npm run ci`; AG does not reopen or alter the frozen Phase 4 baseline.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Automatically quarantine candidates | Would hide flaky evidence and could manufacture green runs by changing execution eligibility. |
| Remove quarantined tests from the run plan | Quarantine is an operational signal, not evidence that a test should disappear from regression coverage. |
| Use the current wall clock for expiry | Makes identical evidence produce different results depending on execution time. |
| Count invocation-only history entries | Those entries contain no execution evidence and would distort run-level rates. |
| External telemetry or provider-backed analytics | Violates the standalone, provider-agnostic Phase 5 constraint. |

### Consequences

- `AG-001` pins thresholds, flaky-signal semantics, deterministic candidate generation, and advisory quarantine expiry.
- The current repository quarantine registry is empty; no test is quarantined.
- The Phase 5 freeze was verified by GitHub Actions run 35405892257 (job 105795459009) for commit f39d18d.

## ADR-0027 — SLO and observed defect-density analytics (capability AH)

- **Status:** Accepted — freeze-verified by GitHub Actions run 35408665229 (job 105803625786)
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0023, ADR-0025 and ADR-0026
- **Enforced by:** `reporting/slo.ts`, `scripts/slo-report.ts`, `tests/smoke/AH-001.spec.ts`, `test-cases/catalog/slo.ts`.

### Decision

1. Use a fixed **99% advisory pass-rate SLO** for QA Lab test executions.
2. Use a fixed **1% error budget** derived from hard failure observations.
3. Count logical run totals from manifests; retries must not inflate the denominator.
4. Report failure density as an **observed defect-density proxy**, not proof of product defects.
5. Surface AF evidence coverage explicitly so missing failure-store history cannot be mistaken for zero failures.
6. Reuse AG flake analytics as a reliability signal and expose quarantined IDs without changing the run plan.
7. Keep AH deterministic, read-only, provider-agnostic and on-demand. No scheduling, automatic gating, external telemetry, or production claims are introduced.
8. Analyze execution history only; invocation-only history entries are excluded.

### Consequences

- `npm run slo:report` produces reproducible SLO, error-budget, observed defect-density proxy and flake summaries.
- AH adds no persistent store and does not mutate AF, AG or history evidence.
- `AH-001` smoke-pins the schema, thresholds, denominator semantics, error budget and catalog binding.

## ADR-0028 — Trend threshold and rollback-review comparison policy (capability AI)

- **Status:** Accepted — freeze-verified by GitHub Actions run 35463894172 (job 105952496113)
- **Date:** 2026-09-19
- **Supersedes:** nothing; complements ADR-0023, ADR-0010 and ADR-0027
- **Enforced by:** `reporting/trend-policy.ts`, `scripts/trend-policy-report.ts`, `tests/smoke/AI-001.spec.ts`, `test-cases/catalog/ai.ts`

### Decision

1. Require an **explicit, named execution run** as the baseline; an unknown or zero-test invocation is refused.
2. Require the selected baseline to be **older than the current latest execution run**.
3. Reuse the existing deterministic catalog-level trend comparison rather than introducing a second comparison model.
4. Use the fixed **99% advisory pass-rate SLO** inherited from AH.
5. Treat any pass-rate drop greater than **1 percentage point** as a threshold breach.
6. Allow **zero regressions**, **zero introduced failures** and **zero dropped checks**.
7. Set `rollbackReviewRequired` whenever any threshold is breached.
8. Keep rollback review **advisory only**. AI never performs a rollback, mutates a run, changes a baseline, changes the run plan, or contacts an external system.
9. Keep AI deterministic, read-only, provider-agnostic and on-demand. No scheduling, autonomous remediation, external telemetry or production mutation is introduced.

### Consequences

- `npm run ai:policy -- --baseline=<runId>` produces a reproducible comparison between the pinned baseline and the latest execution run.
- A clean comparison returns no threshold breaches and `rollbackReviewRequired: false`.
- Regressions, introduced failures, dropped checks or excessive pass-rate loss produce explicit breach reasons and `rollbackReviewRequired: true`.
- AI adds no persistent store and does not mutate history or other evidence.
- `AI-001` smoke-pins the schema, SLO, thresholds, breach semantics and catalog binding.

---

## ADR-0029 — Quality Intelligence dashboard section

- **Status:** Accepted
- **Date:** 2026-09-21
- **Supersedes:** nothing
- **Enforced by:** `dashboard/server.ts` (`/api/quality-intelligence`), `dashboard/web/app.js` (`renderQualityIntelligence`, `qualityIntelligenceNode`), `dashboard/web/index.html` (`#quality-intelligence`).

### Context

The AI domain (ADR-0028) produces deterministic trend-policy signals — baseline vs current pass rate, threshold breaches, and advisory rollback-review state — but these signals were only accessible through the `ai:policy` CLI command and the `/api/trend` endpoint. Operators opening the dashboard had no dedicated view of whether the quality trajectory was healthy, whether thresholds were breached, or whether a rollback review was warranted.

### Decision

1. Expose a dedicated read-only **Quality Intelligence** dashboard section that consumes the existing `buildQualityIntelligenceState()` function — no new policy engine, no new data store, no new comparison model.
2. The section displays: current SLO status, pass-rate change (baseline → current), threshold status and breaches, rollback-review state, catalog comparison counts (regressions, introduced, fixed, still failing, dropped, unchanged), failure gate status, and policy health explanation.
3. Reuse the existing `TrendPolicyReport`, `HistoryFailureGate`, and `SLO_TARGET_PASS_RATE_PERCENT` types and values. The dashboard is a read-only view layer over data already produced by the AI domain.
4. Bilingual EN/FR via the existing `TRANSLATIONS` object in `app.js`.
5. The section fetches `/api/quality-intelligence` on load and renders a loading → data/error state. Zero-dependency, local-first, consistent with all other dashboard panels.

### Consequences

- `GET /api/quality-intelligence` returns `QualityIntelligenceState` combining `buildTrendPolicy`, `evaluateHistoryFailureGate`, `SLO_TARGET_PASS_RATE_PERCENT`, and `historyStoreForMaintenance`.
- The dashboard renders a new `#quality-intelligence` section with SLO cards, policy health banners, comparison stats, threshold tables, and failure gate details.
- `AI-001` covers the engine; the dashboard is a new presentation layer. No new smoke test is required for the dashboard view itself beyond the existing `AI-001` spec which pins the engine contract.
- No scheduling, autonomous remediation, external telemetry, or production mutation is introduced.

**Build 6.1 amendment — Panel De-clutter (2026-09-22):** the existing QI panel is split visually into **A. SLO / Error Budget** and **B. Policy / Rollback** subsections via `dashboard/web/app.js` (`quality.section.slo` / `quality.section.policy`, `section-subhead` `EN: "A. SLO / Error Budget" / "B. Policy / Rollback"`, `FR: "A. SLO / Budget d’erreur" / "B. Politique / Repli"`). Trend, flake, clusters and alerts remain available, no separate page, no new engine/store, no `reporting/*` change. Fail-closed for `0`, `1`, `2+` execution runs (`dashboard/server.ts:650` `<2` early return + `dashboard/server.ts:666` `undefined` guard) and malformed optional data (`defectDensity`/`failureClusters`/`alerts` best-effort `try/catch`, outer `catch` → `available:false`) is explicitly verified by `tests/smoke/AI-001.spec.ts` Build 6.1 tests.

**Build 6.2 amendment — Metrics Store Visibility (2026-09-22):** the existing `GET /api/quality-intelligence` is extended with `metrics: {points: Array<{runId,passed,failed,evaluated}>} | null` derived read-only from `reporting/metrics.ts` `MetricsStore` (`METRICS_DIR` `reporting/metrics`, `loadRecords()` `records/<runId>.json` `metrics-store.json`). `dashboard/server.ts:61,72,604,660,780` imports `MetricsStore`, extends `QualityIntelligenceState`, loads fail-closed (`try/catch`, empty/unseeded → `null`). Dashboard renders inside QI a `Metrics History` subsection (`quality.metrics.label` `EN: "Metrics History"` / `FR: "Historique des métriques"`) with recent 10 `tableWrap` `runId/evaluated/passed/failed` and `quality.metrics.empty` muted warning when `null`. No `reporting/metrics.ts` change, no threshold/policy change, no dependencies, A/B intact. Verified by `tests/smoke/AI-001.spec.ts` metrics assertion.

---

## ADR-0030 — Deterministic QA Recommendations (AI-Ready, Safety-Controlled)

- **Status:** Accepted
- **Date:** 2026-09-22
- **Supersedes:** nothing; complements ADR-0023, ADR-0028, ADR-0029
- **Enforced by:** `reporting/recommendations.ts` (`buildRecommendations`), `dashboard/server.ts` (`QualityIntelligenceState.recommendations`), `dashboard/web/app.js` (`quality.recommendations.*`, Recommendations subsection), `tests/smoke/REC-001.spec.ts`, `test-cases/catalog/recommendations.ts`

### Context

Step 5 provides deterministic analytics (trend `reporting/trend.ts`, policy `reporting/trend-policy.ts`, SLO `reporting/slo.ts`, failure clustering `reporting/failures.ts`, flake `reporting/flake.ts`, metrics `reporting/metrics.ts`) and Step 6 BUILD 6.2 exposes `metrics` in `GET /api/quality-intelligence`, but there is no synthesis into actionable, prioritized QA recommendations. An AI-assisted layer must be safety-controlled, deterministic by default, and degrade gracefully when no provider is configured — no paid/cloud, no production mutation, no new store.

### Decision

1. **Add deterministic recommendations engine** `reporting/recommendations.ts` — pure `buildRecommendations(QI)` reusing existing `QualityIntelligenceState` evidence (`policy`, `failureGate`, `slo`, `failureClusters`, `alerts`, `metrics`, `trend`) with no new analytics engine or store.
2. **Separate observed facts vs generated interpretation:** every `Recommendation` carries `observedFacts: Record<string,unknown>` (runIds, rates, counts from evidence) and `interpretation: string` (generated), plus `evidence: {runIds,catalogIds,clusterIds}`. Facts are never generated.
3. **Deterministic, evidence-backed:** `rollback-review` when `policy.rollbackReviewRequired`, `fix-regression` when `regressions>0`, `investigate-introduced` when `introduced>0`, `address-dropped` when `dropped>0`, `slo-breach` when `slo.met===false`, `incomplete-run` when `gate.incomplete||coverageGap`, `quarantine-flake` when `flakeRate>0`, `investigate-cluster` for top `failureClusters[0]`; severity `critical/warn/info` + `MAX_RECOMMENDATIONS=5` sorted deterministic, `costCents=0`.
4. **Safety/cost controls:** `RECOMMENDATIONS_ENABLED=true` (kill-switch), `AI_ASSIST_ENABLED=false` default, `AI_COST_CENTS_LIMIT=0`, no network, no production mutation, no scheduling, no notifications, local-first/read-only, `read` only. When `AI_ASSIST_ENABLED` true but no provider, degrades gracefully to deterministic `aiAssisted=false, costCents=0`.
5. **Dashboard:** extend existing `GET /api/quality-intelligence` with `recommendations: Recommendation[]|null` fail-closed (`try/catch` → `null`), render inside QI `Recommendations` subsection (`section-subhead` `EN: "QA Recommendations"` / `FR: "Recommandations QA"`) with `grid` `card-tone-bad/warn/info` showing `title/description` + `observedFacts` vs `interpretation` + `cost/aiOff`, empty `muted` warning when `null/[]`.
6. **Tests/docs:** new catalog `REC-001` + `tests/smoke/REC-001.spec.ts` pins deterministic behavior, `AI-001` extended for `metrics`+`recommendations` smoke, `phase-status.md` Build 6.3, no `reporting/*` engine change.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| LLM-first recommendations | Non-deterministic, cost, requires paid/cloud, violates safety/determinism. |
| New analytics engine/store for recommendations | Duplicates existing evidence; violates reuse. |
| Auto-quarantine/rollback | Production mutation + violates advisory-only. |

### Consequences

- `GET /api/quality-intelligence` returns `recommendations` deterministic, `cost 0`, `aiAssisted false` by default.
- Dashboard QI shows prioritized Recommendations with facts vs interpretation clearly separated.
- Safety: AI off by default, cost-capped, no network, degrades gracefully.
- No dependencies, no `reporting/*` engine change, no threshold/policy change.

---

## ADR-0031 — Per-Test Risk Scoring and Anomaly Detection

- **Status:** Accepted
- **Date:** 2026-09-22
- **Supersedes:** nothing; complements ADR-0028, ADR-0029, ADR-0030
- **Enforced by:** `reporting/risk.ts` (`buildRiskScores`, `detectAnomalies`), `dashboard/server.ts` (`QualityIntelligenceState.risks/anomalies`), `dashboard/web/app.js` (`quality.risk.*`, `quality.anomaly.*`), `tests/smoke/RISK-001.spec.ts`, `test-cases/catalog/risk.ts`

### Context

Step 5 analytics (`trend` `reporting/trend.ts`, `trend-policy` `reporting/trend-policy.ts`, `slo` `reporting/slo.ts`, `flake` `reporting/flake.ts`, `metrics` `reporting/metrics.ts`) and Step 6 `recommendations` `reporting/recommendations.ts` expose pass rates, regressions, defect density, and flake, but there is no per-test risk score or deterministic anomaly signal to prioritize investigation. Visual dashboard intelligence alone re-visualizes existing data without new evidence.

### Decision

1. **Add deterministic risk/anomaly engine** `reporting/risk.ts` — pure `buildRiskScores(history)` + `detectAnomalies(trendPoints, metricsPoints)` reusing existing evidence (`flakeRate` `reporting/flake.ts:80`, `regressionCount` `reporting/trend.ts:126`, `defectDensity` `reporting/slo.ts:103`, `trendSlope` `reporting/trend.ts:138`, `evaluated` variance `reporting/metrics.ts:54`).
2. **Risk score 0–100** `RISK_SCHEMA_VERSION=1`, `MAX_RISK=100`, `severity low/medium/high` `severityForScore`, factors `flake*0.4 + regression*0.3 + defect-density*0.2 + trend-anomaly*0.1` capped 100, `observedFacts {flakeRate, regressionCount, defectDensity, trendSlope, evaluatedCount}` vs `interpretation` separated, `evidence {runIds,flakeEvidenceRunIds,regressionRunIds}`, `costCents=0`, `aiAssisted=false`, deterministic sort `riskScore desc` + `catalogId`.
3. **Anomaly detection** deterministic `z-score >2` on `trend.points[].passRate` and `metrics.points[].evaluated` (last point vs history mean/stdev), `expectedRange [mean±2*stdev]`, `severity medium/high`, `observedFacts {runId,kind,observedValue,mean,stdev}` vs `interpretation`, `cost 0`, sorted `runId/kind`.
4. **Dashboard:** extend existing `GET /api/quality-intelligence` with `risks: PerTestRisk[]|null, anomalies: Anomaly[]|null` fail-closed (`try/catch` → `null`, `slice(0,20)`), render inside QI top 3 `risks` `card-tone-bad/warn/info` `quality.risk.label` `EN: "Top Risks"` / `FR: "Risques principaux"` + `anomalies` `tableWrap` `kind/runId/observed/expected`, reuse `section-subhead`/`grid`/`card`, empty `muted` warnings.
5. **Safety/cost:** no I/O, no network, no AI provider, no paid/cloud, no new store, `cost 0`, `aiAssisted false`, local-first/read-only, `read` only, degrades gracefully `[]` when history `<1` or `null` when `trend`/`metrics` insufficient.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Visual-only sparklines first | Re-visualizes existing `passRate` already `bar` `dashboard/web/app.css:742` without new evidence; risk data is foundation for visual and AI. |
| New store for risk/anomaly | Duplicates existing `history`/`trend`/`metrics` evidence; derived scores are computed, not stored. |
| LLM anomaly detection | Non-deterministic, cost, requires paid/cloud. |

### Consequences

- `GET /api/quality-intelligence` returns `risks`/`anomalies` deterministic, `cost 0`.
- Dashboard QI shows top 3 risks and anomalies with facts vs interpretation.
- No dependencies, no `reporting/*` engine change, no threshold change.

---

## ADR-0032 — Cross-run failure recurrence is a derived, read-only report (capability AF, BUILD 8.1)

- **Status:** Accepted
- **Date:** 2026-09-23
- **Supersedes:** nothing; complements ADR-0023, ADR-0025 and ADR-0029
- **Enforced by:** `reporting/failure-recurrence.ts` (`buildFailureRecurrence`,
  `renderRecurrenceReportText`), `scripts/failure-recurrence-report.ts`
  (`npm run failures:recurrence`), `dashboard/server.ts`
  (`QualityIntelligenceState.recurrence`), `dashboard/web/app.js`
  (`quality.recurrence.*`), `tests/smoke/AF-002.spec.ts`, `test-cases/catalog/failures.ts` (AF-002)

### Context

ADR-0025 records immutable per-run failure clusters (`reporting/failures/records/<run-id>.json`).
Those records already answer "which clusters were observed in which runs", but nothing derives the
cross-run view an operator actually needs: is a failure new, is it recurring across runs, or has it
recovered? The dashboard's `failureClusters` view shows per-run occurrence counts only (ADR-0029),
and defect export counts occurrences in runs (ADR-0011) without classifying state against the latest
run. Recurrence is a pure function of records that already exist — it needs no new store.

### Decision

1. **Recurrence is a derived report, never a new store.** `buildFailureRecurrence` computes the
   report directly from the immutable `FailureRunRecord[]` (`FailuresStore.loadAllRecords()`). No new
   files are written; the record files, `registry.json`-style indexes and `cluster-index.json` are
   never mutated (ADR-0025). The `failures:recurrence` CLI validates the store first
   (`FailuresStore.validateStore()`, exit 1 on corruption), then prints to **stdout only** — no
   artifacts — and exits 0 even on an empty/unseeded store.
2. **Schema-pinned and capped.** `RECURRENCE_SCHEMA_VERSION = 1`; the report carries at most
   `RECURRENCE_MAX_ROWS = 20` entries. Both constants are smoke-pinned by `AF-002`.
3. **Occurrence means observed run.** A cluster present in a run is observed once for that run,
   regardless of how many individual failures it aggregated (ADR-0011 semantics). `recurrenceCount` =
   distinct observed runs; `occurrenceTotal` = sum of per-run `occurrenceCount` values.
4. **Classification is against the latest recorded run** (the store's own last record, so the report
   is self-contained and reproducible): NEW = observed in the latest run with `recurrenceCount === 1`;
   RECURRING = observed in the latest run with `recurrenceCount >= 2`; RECOVERED = previously observed
   but absent from the latest run.
5. **Deterministic ordering.** NEW → RECURRING → RECOVERED, then `recurrenceCount` desc, then
   `lastSeen` desc (ISO parse), then `clusterId` asc.
6. **Fail closed on corrupt records.** A record with a wrong `schemaVersion`, empty/invalid `runId`
   or `generatedAt`, a cluster whose `runId` mismatches its record, a duplicate `clusterId` record,
   or inconsistent cluster attributes across runs throws `RecurrenceStoreError` — a corrupt record
   never silently produces a misleading report. An empty record set is *valid* and yields an empty
   report (unseeded store), matching ADR-0025's warn-and-skip treatment.
7. **Advisory, similarity-only and value-neutral about root cause.** Classification describes
   evidence similarity (ADR-0025) — never defect, cause or fix. Recurrence never gates anything: it
   is not part of `npm run ci`, and it changes the run plan, quarantine, thresholds and production
   behaviour not at all (ADR-0021/ADR-0026/ADR-0028).
8. **Dashboard exposure is additive and fail-closed.** `GET /api/quality-intelligence` gains
   `recurrence: { available, ...report } | null`, derived inside `buildQualityIntelligenceState` with
   a `try/catch` that omits it (`null`) on failure; the EN/FR QI panel renders a recurrence
   subsection reusing the existing `section-subhead`/`tableWrap`/`chip`/`muted` visual language.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Recurrence as its own persistent store (`reporting/recurrence/*`) | Duplicates evidence already in the immutable cluster records; derived reports recompute deterministically and cannot drift from source (ADR-0027/ADR-0028 precedent: no new store). |
| Count `occurrenceCount` as recurrence | Would read one red run's repeated failures as recurrence, which is a per-run aggregation not a cross-run state (ADR-0011 rejected the same conflation). |
| Auto-quarantine or gate on RECURRING clusters | Advisory-only is the AF/AG contract; recurrence must never change eligibility or run plans. |
| Base classification on the history store's latest run | The failures store already records every run (including empty ones); using its own last record keeps the report self-contained and order-stable. |

### Consequences

- `npm run failures:recurrence` prints a stable determinism report (schema, generated-at, latest run,
  run/cluster counts, per-cluster rows with NEW/RECURRING/RECOVERED, first/last seen, occurrence
  totals); exit 0 on a valid store, 1 on corruption.
- The dashboard QI panel shows the recurrence table EN/FR, fail-closed to suppressed on error; empty
  stores render the explicit empty notice.
- `AF-002` pins the schema, cap, classification rules, run-counting semantics, deterministic ordering,
  fail-closed behaviour and byte-immutability of the source records; `AI-001` is extended to pin the
   dashboard wiring.
- The immutable failure records, cluster index, `npm run ci`, the frozen Phase 7 baseline and all
   other stored evidence are untouched.

---

## ADR-0033 — Committed visual reference snapshots under Playwright -snapshots/

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** the "baselines never committed" clause of ADR-0022 / decision K
  for the narrow case of reviewed reference images inside Playwright snapshot directories.

### Context

Phase 9 adds `expect(page).toHaveScreenshot()` comparisons (thresholded, with `-actual/-expected/-diff.png`
artifacts) to the visual-regression capability. These comparisons need a committed,
versioned, reviewable reference image for every (spec × viewport-project) pair. The existing
engine stored baselines under `artifacts/baselines/` (gitignored) and compared by SHA-256
hash — sufficient for the engine, but a gitignored baseline gives a fresh checkout nothing
to compare against, and a hash-only record provides no threshold and no triage diff image.

### Decision

1. **Reviewed reference PNGs may be committed, but only under `tests/**/*-snapshots/`
   directories** (Playwright's default layout). Filenames already encode the spec and the
   project (e.g. `VISUAL-002.chromium-desktop.png`), so the same committed file is shared
   by the development tablet and every CI browser project by construction.
2. **Reference snapshots are committed only after operator review.** They are not
   auto-generated by CI, never regenerated in CI (that would be self-comparison and
   green would be meaningless), and an update is an explicit `npm run visual:update`
   commit whose PR image diff is the review surface.
3. **Runtime failure artifacts remain gitignored and A2-sensitive** exactly as before
   (`artifacts/test-results/`, `.gitignore`). A mismatch PNG produced by a red run is
   failure evidence, not a reference image; it is never committed, and the existing
   `qa-failure-evidence` upload path is unchanged.
4. **Thresholds are measured, not guessed.** The BUILD operator captures repeat variance
   on the development tablet, sets `threshold`/`maxDiffPixels` just above the observed
   noise floor, and documents the values in this ADR. The first CI run validates them.
5. **Cross-host variance contingency (documented, not built yet):** if CI variance
   exceeds the measured tablet budget (e.g. font rasterization differences between the
   tablet's arm64/PRoot Debian and a CI x64 ubuntu runner with full Chromium), the
   fallback is arch-suffixed snapshot paths (`snapshotPathTemplate`) or a chromium-only
   comparison, decided in a follow-up ADR. This is not implemented in Phase 9.
6. **Production remains structurally excluded:** visual specs declare `environments: ['local']`,
   `productionSafe: false`; the restricted artifact policy sets `screenshot: 'off'`; and
   `visual-baseline.ts` refuses production capture. Triple-guarded by construction.

### Why committed references are required

A baseline that lives only inside a run's artifacts is independent of the run by design
(the engine's rule), but it is also unavailable to a fresh checkout. For `expect`
comparisons to gate on "has the QA Lab's own layout changed since a reviewed point in
time," the reference must be versioned alongside the code that renders it. Committing
reference images under `tests/**/*-snapshots/` makes the comparison reproducible by any
operator or CI run without bootstrapping from a prior run, and makes baseline changes
visible in PR image diffs.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Regenerate baselines in CI | Circular: a run comparing against its own freshly-captured images always passes; green means nothing. |
| Chain prior-run CI artifacts as baselines | 14-day retention makes the target ephemeral; bootstrap problem (first run has nothing); couples cross-run history into a single comparison. |
| Hash-only committed records (no images) | No pixel threshold, no `actual/expected/diff` triage artifacts, and SHA-256 across CPU architectures is fragile for perceptual intent. |
| Keep everything gitignored | A fresh checkout cannot run visual specs; the capability is unusable until a baseline exists. |

### Consequences

- `tests/**/*-snapshots/` PNGs are committed (reviewed); `artifacts/test-results/` mismatch
  PNGs stay gitignored A2 evidence (uploaded on red runs via the existing `qa-failure-evidence` step).
- The existing engine (`helpers/visual-regression/{hash,capture,baseline,index}.ts`,
  `scripts/visual-baseline.ts`, VISUAL-001) is untouched; decision K stays in force for it.
- `npm run verify` gains a check (check #15) that no tracked `.png` exists outside
  `tests/**/*-snapshots/`, fail-closed.
- A green visual run means "the QA Lab's layout is unchanged since the last reviewed
  snapshot"; a red run produces `-diff.png` evidence attached to the manifest and
  reachable from the dashboard's existing `/evidence/<path>` allowlist.

### Open dependency

**Cross-host variance (item 4/5 above)** is tracked as a contingency, not a Phase 9
deliverable. The tablet thresholds are measured at BUILD time and validated on the first
GitHub Actions run; if CI variance exceeds budget, a follow-up ADR decides between
arch-suffixed snapshot paths and a chromium-only comparison. No code change is made
now.

---

## ADR-0032 — Cross-run failure recurrence · NEW / RECURRING / RECOVERED

---

## ADR-0034 — Metrics alert evaluation is a pure engine pinned by an automated test (capability METRICS, Phase 10)

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** nothing; complements ADR-0021, ADR-0024 and ADR-0027
- **Enforced by:** `reporting/metrics-alerts.ts` (pure engine), `scripts/eval-alerts.ts` (thin CLI),
  `tests/smoke/METRICS-002.spec.ts`, `test-cases/catalog/metrics.ts` (METRICS-002).

### Context

The metrics alert hook was CLI-only: `scripts/eval-alerts.ts` inlined its schema handling, field
resolution and comparison logic into the script. As a result, the alert decision (which rules fire,
and whether they gate the process exit code) was executed only when the CLI ran — it was not pinned
by any catalog test, so a refactor could silently change alert semantics with no signal. Phase 10
automated coverage expansion adds METRICS-002 to pin the decision as a reproducible contract.

### Decision

1. **The alert engine is a pure module.** `reporting/metrics-alerts.ts` exports
   `normalizeRules`, `resolveField`, `compare`, `evaluateAlertRules` and `decideExitCode`
   with no file access, no environment access and no wall clock.
2. **The CLI delegates.** `scripts/eval-alerts.ts` loads the real rule file and the real store,
   validates the store first, and hands the pure functions the data; it adds only the committed-at
   timestamp and artifact writing.
3. **Semantics are copied verbatim, not redesigned.** Rule shape (`schema_version`, `rule_id`,
   `description`, `severity`, `field`, `op`, `threshold`), rule ordering in output, severity
   ordering (critical, warn, info), the redundant reported-value (the sum of `rules[].threshold` in
   rule order), NaN-safe numeric comparison across all six operators, and the exit-code rule
   (failures in the store, or a critical alert with `METRICS_ALERT_FAIL_ON_CRITICAL=1`) are
   unchanged from the CLI contract.
4. **No alert-policy change.** Real rules (`reporting/metrics/rules.json`), the store, records and
   thresholds are untouched; alert delivery stays local-only (ADR-0024) and on-demand.
5. **METRICS-002 pins the contract.** The new smoke test exercises schema normalization, deep field
   resolution, all operators in both directions, the three production rule shapes, and the exit-code
   matrix — including negative control over a fully green record — entirely in memory.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Keep the logic in the script and add a test around the process | The CLI needs the real store and writes artifacts; a process-level test cannot pin the pure decision deterministically or run without touching runtime evidence. |
| New threshold or alert-policy redesign | Out of scope for Phase 10; the pinned contract is behavioural capture, not a policy change (ADR-0021/ADR-0024 unchanged). |

### Consequences

- `npm run metrics:alerts` behaves identically (same messages, same exit codes, same artifacts) but
  now exercises the shared engine; `reporting/metrics` data is not modified by either the CLI or the
  test.
- `METRICS-002` is an automated regression test: a refactor that changes alert decision semantics
  fails CI before it can reach the dashboard or the gate.
- The alert engine is now a documented, testable seam for future on-demand extensions (ADR-0024
  keeps delivery local-only; ADR-0027 keeps everything advisory and read-only).

### ADR-0034-amend-1 · Phase 18 Build 18.2 — The dashboard is the engine's second consumer · 2026-10-03

The engine above was the single source of truth for the CLI, but not for the dashboard, which carried
a private copy of the same logic.

#### The defect this found

`dashboard/server.ts` duplicated rule normalization, dot-path field resolution and the six-operator
numeric comparison inline. The copy was faithful in isolation but was pointed at the wrong subject: it
resolved rule field paths against `current.manifest.totals`, while the rules address `suite.failed`,
`suite.timedOut` and `suite.passed`. `buildMetricsRecord` assigns `suite` *from* `manifest.totals`
(`reporting/metrics.ts`), so `totals` is the *content* of `suite`, not the wrapper. The walk therefore
hit `totals['suite']` → `undefined`, `Number(undefined)` → `NaN`, and the non-numeric guard skipped
the comparison, leaving `triggered` `false` for every rule. **With the shipped rules config the
dashboard could never report a fired alert**; it always rendered the all-passing state. Duplication
had not merely cost a second definition, it had cost the feature.

#### Decision

1. **One evaluator, two consumers.** `reporting/metrics-alerts.ts` is the only place a rule is
   normalized, resolved or compared. `dashboard/server.ts` calls `normalizeRules` and
   `evaluateAlertRules` and deletes its inline copy; the dashboard gains no filesystem output and no
   exit-code decision, both of which remain the CLI's (`decideExitCode`, artifact writing).
2. **Both consumers evaluate the same record.** The dashboard takes the last record from
   `MetricsStore.loadRecords()` — the identical selection `scripts/eval-alerts.ts` performs — and the
   identical `reporting/metrics/rules.json`. The fired set and its config order are therefore
   identical by construction rather than by agreement. One store read now serves both the alerts and
   the metrics panel. The trade-off is deliberate: dashboard alerts describe the last *recorded*
   run, so they lag the displayed run when `metrics:record` has not yet run, and parity is worth more
   than freshness here.
3. **The QI payload carries the schema version and the fired records verbatim.**
   `alerts` becomes `{ available: true, schemaVersion, checked, fired } | null` rather than a
   per-rule array. Versioning at the top level means the empty and all-passing cases still declare
   `METRICS_ALERT_SCHEMA_VERSION`, which a fired-records array alone could not express; the shape
   mirrors `recurrence`, which already uses `{ available, schemaVersion, … }`. `fired` holds the
   engine's `MetricsAlertRecord[]` unmodified, in rule order.
4. **`action` is typed as rule metadata only.** `MetricsAlertRule` gains
   `action?: 'record'`. Previously the field existed in `rules.json` but in neither type, surviving
   only as an unvalidated runtime extra through `normalizeRules`' unchecked cast. It is deliberately
   **not** carried into `MetricsAlertRecord`: `METRICS_ALERT_SCHEMA_VERSION` stays 1 and the
   persisted `reporting/metrics/alerts/*.json` artifact shape is unchanged. The literal union rather
   than `string` states that `record` is the only supported action, which ADR-0024 already implies —
   delivery is local-only, so a fired alert is written to an artifact and printed, never posted.
5. **The renderer no longer judges anything.** `dashboard/web/app.js` reads `fired` and the existing
   `quality.alerts.label` / `.passed` / `.fired` keys are reused unchanged — no new i18n. Because only
   fired alerts render, the operator no longer sees a per-rule pass/fail card for rules that were
   checked and passed; `checked` is retained in the payload so that count stays observable and
   testable.
6. **Fail-soft is preserved.** A missing rules file, an unparseable config, a corrupt or unseeded
   store, or any throw leaves `alerts: null` and the panel hidden, exactly as before. The dashboard
   remains local-first, read-only and non-gating (ADR-0024, ADR-0027).
7. **METRICS-002 gains the delegation pin.** New coverage asserts that `action` survives
   normalization but does not leak into the record, that the shipped `rules.json` fires exactly
   `['METRICS-ALERT-001', 'METRICS-ALERT-002']` for a failing-and-timing-out record,
   `['METRICS-ALERT-003']` for a zero-pass record and `[]` for a green one, and that the dashboard's
   payload carries the engine's records verbatim. The negative assertions `'triggered' in alert` and
   `'description' in alert` are false, and the renderer must not contain `a.triggered`: together these
   are the regression guard against a private third evaluator reappearing.
8. **No policy, threshold, store, dependency or production change.** The rules file is untouched, the
   `metrics:alerts` command behaves identically, and nothing targets production. `REC-001` needed no
   change: `RecommendationsInput.alerts` is declared but never read by any recommendation rule, so
   only its type was updated.

**Behaviour change, stated plainly.** The dashboard alert panel will now fire. Where it previously
always showed all-passing, a run with failures, timeouts, or zero passes renders the fired state.
This is the defect above being fixed, not a policy change, but it is operator-visible.

**Verification status: NOT YET EXECUTED.** This amendment was recorded from source inspection only;
the shell was unavailable throughout, so `npm run typecheck`, the focused METRICS-002 and RISK-001
runs, `npm run metrics:alerts`, `npm run verify` and `git diff --check` have not been run against
these edits. The claims above are design intent and must not be read as a green suite. Verification
is the open item on this build.

---

## ADR-0035 — Synthetic performance measurement of the QA Lab's own engines (capability PERF, Phase 11)

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** nothing; complements ADR-0021 (quantitative/timing evidence) and ADR-0024
- **Enforced by:** `reporting/performance.ts` (pure engine), `scripts/perf-measure.ts` (thin CLI),
  `tests/smoke/PERF-001.spec.ts`, `tests/smoke/PERF-002.spec.ts`,
  `test-cases/catalog/performance.ts` (PERF-001, PERF-002).

### Context

The QA Lab's analytics engines had no quantitative-timing evidence layer: recurrence, clustering and
alert evaluation ran at unknown cost, so a regression in their scaling could pass unnoticed. Timing
evidence about an external product (e.g. Cohabit) would require a deployed target, controlled
load and production signatures that this lab does not fabricate; the lab's own engines, however,
are always available to measure. Phase 11 introduces a per-smoke, synthetic, per-size timing baseline
of the lab's own machinery, following ADR-0024's local-and-on-demand pattern.

### Decision

1. **The target is the QA Lab itself, synthetic and in-process.** `npm run perf:measure` times three
   deterministic engines (`buildFailureRecurrence`, `clusterRunManifest`, `evaluateAlertRules`) over
   generated inputs at sizes 50/200/800 (4x steps), five samples plus a warm-up per size, in one
   process, writing no other files. Nothing here claims anything about Cohabit's or any server's
   performance.
2. **Sample analysis is a pure, tested module.** `reporting/performance.ts` owns
   `analyzeSamples` (median, nearest-rank p95, max), `compareToBaseline` (default ratio limit 8,
   strict `>` regression boundary), and `buildPerfEvidence` (evidence schema version 1). All are
   I/O-free, wall-clock-free and fail-closed on malformed input; PERF-001 and PERF-002 pin them.
3. **A metric's verdicts are relative to its own earlier size, not to any product claim.** The
   first size is `no-baseline`; each later size compares its median against the previous size's
   median. A growth strictly past the 8x ratio limit across the synthetic sizes is a `regression`
   early warning, advisory only.
4. **Evidence is local, on-demand and versioned by schema.** The CLI writes
   `artifacts/perf/evidence-<timestamp>.json` (gitignored along with `artifacts/`) with schema
   version, recordedAt, an environment fingerprint (node/platform/arch/cpus/host/commit) and the
   per-metric results. `--baseline=<path>` compares against a prior evidence file at the last
   common size. Exit code is 1 only on a regression signal or invalid evidence, like
   `failures:cluster`; it is not part of `npm run ci`.
5. **No store is touched.** The benchmarks run against generated in-memory data; the metrics store,
   rule files, failure store and history are read-only or untouched, matching the read-only
   risk class and ADR-0024/ADR-0027.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Load-testing framework or profile tooling | New external dependency and heavyweight; the engines are pure and single-process, so `perf_hooks` over deterministic inputs is sufficient. |
| Measure a real target (Cohabit) or real captured store data | No production signatures exist here; timing a fabricated target or fabricating load would be invented evidence (Phase 11 Build 2/3 can add real-data and dashboard timing later). |
| Wall-clock evidence only, no verdicts | A CLI that only prints timings gives no regression gate; the ratio verdict is the whole point of the evidence contract. |
| Commit or serve perf evidence | Evidence is A2 local runtime output, not a reviewed contract; only the schema and math are pinned by tests (ADR base principle: tests pin contracts, artifacts stay out of the tree). |

### Consequences

- `npm run perf:measure` produces reproducible synthetic timing evidence and exits 0 on nominal
  scaling; CI does not run it, per Build 1 scope.
- PERF-001/PERF-002 are automated regression tests: any refactor changing the evidence schema, the
  median/percentile math, the ratio boundary, or fail-closed construction fails `npm run verify`
  (catalog/spec binding) and `npm run qa:all`.
- The capability matrix marks the synthetic harness dimension as IMPLEMENTED (F ✅) while the
  target-measurement dimension stays DEFERRED (T ⚪) pending C2/C3 follow-ups.
- Not productionSafe by design: it describes the QA Lab's measurement harness, not the product.

---

## ADR-0036 — Real-data regression timing of the QA Lab's own reporting operations (capability PERF, Phase 11 Build 2, C2)

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** nothing; complements ADR-0035 (synthetic harness), ADR-0021 (quantitative/timing
  evidence), ADR-0024 (local and on-demand), ADR-0027 (advisory and read-only)
- **Enforced by:** `reporting/perf-real-data.ts` (pure contract), `scripts/perf-real-data.ts` (thin
  CLI), `tests/smoke/PERF-003.spec.ts`, `test-cases/catalog/performance.ts` (PERF-003).

### Context

ADR-0035 introduced a synthetic, in-process performance harness (C1) but deliberately left real-data
timing for a follow-up build. The reporting operations the QA Lab runs on its own recorded evidence
(history store load + report, trend points, failure clustering, metrics alert evaluation, and the
static verifier) run at an unknown, uninterleaved cost against the actual local data population, so a
regression in that read path could pass unnoticed. C2 adds an advisory wall-clock evidence layer over
those real operations, on the real data the repository already holds — without fabricating data, and
without any claim about an external target.

### Decision

1. **The target is the QA Lab's own reporting operations, measured read-only on the current real
   local data population.** `npm run perf:real-data` times exactly five metrics, each at the single
   real-data size `[1]`: `history-report` (loadHistory + buildHistoryReport; store/index JSON parsing
   dominates), `trend-points` (buildTrendPoints over loaded entries), `failure-clustering` (pure
   `clusterAllManifests` — the store-writing CLI is never invoked), `metrics-alerts` (validateStore +
   loadRecords + evaluateAlertRules over the real rules), and `verify` (end-to-end subprocess timing
   of `node scripts/verify-catalog.ts`, advisory only: it measures git + static scan + verification
   overhead, not an analytics engine). Each metric is warmed up once and sampled `REAL_DATA_READS = 8`
   times in one process.
2. **Dataset identity makes comparisons fair.** The evidence environment records a deterministic
   `dataset` fingerprint (additive optional field; schema v1 and all existing assertions unchanged)
   from the real population counts. A `--baseline=<path>` comparison returns verdicts at the common
   size ONLY when fingerprints match; otherwise it prints the exact semantic outcome
   `dataset differs — skipped` and never manufactures a regression/no-regression verdict, so a timing
   change caused by a changed data population can never be read as a code regression.
3. **Verdicts are advisory by default (ADR-0027).** The command exits 0 and prints per-metric
   median/p95/max with `no-baseline` verdicts on the first run (which writes the local reference
   evidence). `--fail-on-regression` is opt-in: exit 1 when a returned comparison verdict is a
   regression. The real-data regression ratio limit is pinned to `REAL_DATA_RATIO_LIMIT = 2`,
   deliberately lax enough to absorb machine/cache variance while still flagging clearly
   disproportionate growth.
4. **Evidence and safety follow the C1 pattern.** Evidence is written to the gitignored
   `artifacts/perf/evidence-real-<timestamp>.json`; the CLI never references the history write
   boundary (`recordRunToHistory` / `defaultHistoryStore` / `HISTORY_STORE_DIR`), never writes a
   history, metrics or failures store, and fails loudly (non-zero) when a required real-data input is
   absent, empty or corrupt rather than fabricating a population. `perf:real-data` is on-demand and
   is not part of `npm run ci`.
5. **C1 is untouched.** `scripts/perf-measure.ts` stays byte-identical; `analyzeSamples`,
   `compareToBaseline` and `buildPerfEvidence` are reused verbatim; the evidence schema version stays 1.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Extend `perf:measure` with a real-data mode | Keeps a single entry point but touches C1's pinned CLI; a separate thin CLI keeps C1 byte-identical and the advisory contract separately documented. |
| Commit or serve real-data evidence or baselines | Evidence is A2/A0 local runtime output, gitignored with `artifacts/`; only the schema and the pure contract are pinned by tests (ADR base principle). |
| Gate real-data verdicts in `npm run ci` | Advisory by default matches ADR-0027 and the local variance of this one tablet host; a gate is opt-in and operator-run. |
| Fabricate a population when real data is absent | The whole point of C2 is real data; missing/empty inputs fail loudly instead. |
| Load-testing framework or profiling tooling | New external dependency and heavyweight; `perf_hooks` over the real read-only operations is sufficient (ADR-0035 rationale applies). |

### Consequences

- `npm run perf:real-data` produces advisory real-data timing evidence over the current local
  population and exits 0 by default; `--baseline`/`--fail-on-regression` give an opt-in operator
  gate that is safe on mismatched populations (refused, never compared).
- PERF-003 is an automated regression test: any refactor changing the fingerprinting, the refusal
  semantics, the metric set/descriptors, or the advisory constants fails `npm run verify` (catalog/spec
  binding) and `npm run qa:all`.
- The capability matrix marks the real-data harness dimension as IMPLEMENTED (F ✅ stays) alongside
  the synthetic harness; the target-measurement dimension stays DEFERRED (T ⚪, ADR-0021).
- Not productionSafe by design: it describes the QA Lab's measurement harness, not the product.

---

## ADR-0037 — Dashboard-route latency timing of the QA Lab's own read-only dashboard (capability PERF, Phase 11 Build 3, C3)

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** nothing; complements ADR-0035 (synthetic harness) and ADR-0036 (real-data harness)
- **Enforced by:** `reporting/perf-dashboard.ts` (pure contract), `scripts/perf-dashboard.ts` (thin
  CLI), `tests/smoke/PERF-004.spec.ts`, `test-cases/catalog/performance.ts` (PERF-004).

### Context

ADR-0035 and ADR-0036 timed the QA Lab's own analytics engines, both in-process. The one
operator-visible surface that had no timing evidence is the dashboard itself: when an operator opens
the Lab's read-only page, the cost they experience is document + static assets + client bootstrap +
the `/api/state` round-trip + the synchronous aggregate render. That readiness cost is standalone,
local and read-only — the dashboard only reads artifacts — so it can be measured without any external
target, following ADR-0024's local-and-on-demand pattern. A wall-clock dashboard assertion cannot
live inside `qa:all` itself: it would require the suite to boot the dashboard server and a real
browser mid-run, adding cross-run flake to a deterministic suite.

### Decision

1. **The target is the dashboard's operator-visible route readiness.** `npm run perf:dashboard`
   navigates a real Chromium page to `GET /` at `http://127.0.0.1:${DASHBOARD_PORT}` (default 4180),
   warming up once and then taking `DASHBOARD_READS = 5` measured navigations (30s timeout each). The
   measured window is document + `/app.js` + `/app.css` + client bootstrap + the `/api/state`
   round-trip + the synchronous aggregate render; readiness is the client's own signature — `#loading`
   removed, `#overview` populated, no fatal alert. There is exactly one metric, `dashboard-route`, at
   the single size `[1]`. This is NOT analytics-engine timing (C1/C2 own that), NOT aggregate HTTP
   timing alone, and never a claim about an external application.
2. **A running repo dashboard is a required input, and a foreign listener is refused.** Before any
   navigation the CLI probes `GET /api/state` and requires 200 + a JSON object carrying a string
   `generatedAt` — the repo dashboard's own shape. Unreachable, non-200, malformed, or
   foreign-shaped responses fail loudly (non-zero) instead of being timed.
3. **Dataset identity and refusal semantics are reused verbatim from C2.** The environment records
   the same deterministic dataset fingerprint, a `--baseline=<path>` comparison runs at the common
   size only when fingerprints match, and otherwise prints exactly `dataset differs — skipped` and
   never manufactures a verdict.
4. **Verdicts are advisory by default (ADR-0027), reusing the real-data ratio limit.** The command
   exits 0 and prints per-read median/p95/max with a documented browser/system-variance caveat;
   `--fail-on-regression` is opt-in (exit 1 on a returned regression verdict). The regression boundary
   is the same `REAL_DATA_RATIO_LIMIT = 2` as C2, so every Phase 11 timing verdict shares one limit.
5. **The quality-intelligence panel is deliberately excluded.** The client starts the secondary
   `/api/quality-intelligence` fetch during bootstrap but renders it on a later promise, AFTER the
   readiness point; counting it would make the measurement depend on enrichment scheduling. The
   descriptor and the CLI output state this explicitly.
6. **Evidence and safety follow the C1/C2 pattern.** Evidence is written only to the gitignored
   `artifacts/perf/evidence-dashboard-<stamp>.json` (schema v1, tool `perf-measure`, no new evidence
   fields); the CLI never references the history write boundary, never writes a history, metrics or
   failures store, never runs the QA suite or the Playwright test runner, never contacts Cohabit, and
   is not part of `npm run ci`. C1 and C2 are untouched.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Time `/api/state` with a plain HTTP/curl probe | Measures only the aggregate endpoint; the operator-visible cost includes static assets, bootstrap and the synchronous render, which only a real page navigation captures. |
| Add a wall-clock dashboard timing spec to `qa:all` | Would make CI flake on real browser/server variance and inject a non-deterministic timing assertion into a reproducible suite; C3 is on-demand and operator-run like C1/C2. |
| Include the quality-intelligence fetch in readiness | It resolves after the synchronous render by design; including it would measure enrichment scheduling, not route readiness. |
| Boot the dashboard if not running | Starting a server mutates the operator's environment; like C2's "real data must exist", the dashboard must already be running and its absence fails loudly. |
| Load-testing framework or profiling tooling | New external dependency and heavyweight; a Playwright navigation over the already-required chromium is sufficient (ADR-0035 rationale applies). |

### Consequences

- `npm run perf:dashboard` produces advisory dashboard-route timing evidence over the current local
  real data and exits 0 by default; `--baseline`/`--fail-on-regression` give an opt-in operator gate
  that is safe on mismatched populations (refused, never compared).
- PERF-004 is an automated regression test: any refactor changing the metric identity, the route, the
  descriptor's truthfulness (what is measured vs. excluded), the fail-closed shape, or the advisory
  constants fails `npm run verify` (catalog/spec binding) and `npm run qa:all`.
- The capability matrix marks the dashboard-route harness dimension as IMPLEMENTED (F ✅ stays)
  alongside the synthetic and real-data harnesses; the real-target timing dimension stays DEFERRED
  (T ⚪, ADR-0021).
- Not productionSafe by design: it describes the QA Lab's measurement harness, not the product.

---

## ADR-0038 — the perf regression decision and gating layer is hardened as a pinned contract (capability PERF, Phase 11 Build 4)

- **Status:** Accepted
- **Date:** 2026-09-24
- **Supersedes:** nothing; hardens the decision semantics already recorded in ADR-0035, ADR-0036 and ADR-0037
- **Enforced by:** `tests/smoke/PERF-005.spec.ts`, `test-cases/catalog/performance.ts` (PERF-005)

### Context

ADR-0035, ADR-0036 and ADR-0037 introduced three on-demand perf harnesses (synthetic C1, real-data C2,
dashboard-route C3) whose pure engines (`reporting/performance.ts`, `reporting/perf-real-data.ts`,
`reporting/perf-dashboard.ts`) are pinned by PERF-001..004. What those specs do NOT pin is the DECISION
layer the thin CLIs compose on top of the engines: the strict-`>` boundary when a current median is
exactly `ratioLimit`, the refusal path for mismatched or unproven dataset baselines, the no-baseline
guarantee, the fail-closed handling of malformed baseline evidence, and the opt-in `--fail-on-regression`
exit decision (`regression && failOnRegression` → exit 1, otherwise advisory exit 0). A refactor could
weaken any of these without the existing PERF specs noticing. Phase 11 Build 4 pins the decision layer
deterministically in memory, with no engine and no CLI touched.

### Decision

1. **The regression boundary is strict `>` at every Phase 11 ratio limit.** A ratio exactly equal to
   `ratioLimit` (default 8, real-data 2) is `nominal`; only a ratio strictly greater than the limit is a
   `regression`. Pinned at the function and the evidence level for both pinned limits.
2. **A dataset mismatch or an unproven baseline refuses the comparison and never manufactures a
   verdict.** `decideBaselineMode` yields `dataset-differs` for a differing or missing baseline
   fingerprint; the CLIs print exactly `dataset differs — skipped` and produce no verdict, so a change in
   the data population can never be read as a code regression.
3. **No baseline means no-baseline, never a false regression.** A single/first size has no predecessor;
   its verdict is always `no-baseline` with `ratio: null`, so missing evidence can never flag.
4. **Malformed evidence or baselines fail closed.** On the pure engine, an empty/non-finite/negative
   sample list, an invalid current median, a non-positive ratio limit, or an evidence record with no
   metrics raises PerfError, and a non-positive or non-finite baseline median yields `no-baseline`,
   never `nominal`; PERF-005 pins this malformed-numeric behavior. The CLIs themselves additionally
   reject any baseline record whose schemaVersion is not the pinned v1 (verified in the inspected
   implementation), so a corrupt baseline can never read as nominal; PERF-005's pin here is the v1
   schema-version contract constant those CLIs compare against, not the CLI refusal code path.
5. **The gate is opt-in and fires only on a returned regression verdict.** C2/C3 stay advisory (exit 0,
   ADR-0027). `--fail-on-regression` exits 1 exactly when a comparison returned a `regression` verdict
   AND the operator passed the flag; no-baseline, nominal, skipped and dataset-differs outcomes never
   trip it. The gate is implemented INLINE in the two opt-in CLIs — `if (regression && failOnRegression)
   return 1; return 0;` in `scripts/perf-real-data.ts` and `scripts/perf-dashboard.ts` (C1 has no opt-in
   flag); it is not a shared engine function. PERF-005 pins the gate by DOCUMENTED COMPOSITION: its
   test-local `gateExit` helper mirrors that inline code and asserts the same `regression &&
   failOnRegression` contract on the engine's own verdict/flag data, but it does not call the CLIs'
   inline decision code (importing the CLIs would launch their wall-clock measurement).
6. **No CLI, engine, schema, ratio-limit or store changes.** `scripts/perf-measure.ts`,
   `scripts/perf-real-data.ts` and `scripts/perf-dashboard.ts` stay byte-identical; PERF-001..004 are
   unchanged; the evidence schema stays v1; verdicts stay advisory; `perf:measure`, `perf:real-data` and
   `perf:dashboard` stay on-demand and outside `npm run ci`.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Extract the exit decision into a shared pure module that the CLIs also call | Behavior-preserving, but it edits three pinned, operator-verified CLIs during a verification-pending window and re-risks their byte-identical guarantee; the decision contract can be pinned entirely from the already-pure engine outputs, so the refactor buys nothing. |
| Add a wall-clock or CLI-launching test for the `--fail-on-regression` exit | Violates the deterministic-suite rule: booting the CLIs, browser or dashboard mid-run adds cross-run flake; the exit decision is a deterministic function of the engine's verdicts, so it is pinned in memory. |
| Introduce a new ratio limit or change the advisory default | Both ratio limits and the advisory default are deliberately pinned contracts (ADR-0035/0036/0037); hardening changes nothing about them. |
| Relax the strict boundary so "at the limit" regresses | Would change C1/C2/C3 verdict semantics and rewrite how existing evidence is interpreted; the strict-`>` boundary is the recorded behaviour and stays. |

### Consequences

- PERF-005 is an automated regression test: any refactor that relaxes the strict boundary, manufactures
  a regression from a refusal/no-baseline/malformed input, or weakens the engine's malformed-numeric
  fail-closed construction fails `npm run verify` (catalog/spec binding) and `npm run qa:all`. The CLIs'
  own refusal of a non-v1 baseline schema is not exercised by PERF-005 (doing so would launch the CLI or
  read its evidence files); it is verified directly in the inspected scripts, and the pin PERF-005
  provides is the v1 schema-version contract constant itself.
- The decision layer is now pinned end to end deterministically: engines (PERF-001..004) plus the
  decision/gating semantics (PERF-005), over the unchanged thin CLIs.
- The catalog grows to 55 entries / 46 automated / 9 not automated / 46 spec files; the capability
  matrix keeps the harness dimension as IMPLEMENTED (F ✅) and the real-target timing dimension DEFERRED
  (T ⚪, ADR-0021).
- Not productionSafe by design: it describes the QA Lab's measurement decision layer, not the product.

---

## ADR-0039 — Phase 12 advanced accessibility is dependency-free, two-directionally sharp, and keeps axe-core deferred (capability A11Y, Phase 12 Build 1)

- **Status:** Accepted
- **Date:** 2026-09-25
- **Supersedes:** nothing; extends ADR-0002's deferral decision into a concrete Phase 12 scope
- **Enforced by:** `helpers/a11y-advanced.ts`, `tests/smoke/A11Y-002.spec.ts` through `A11Y-008.spec.ts`,
  `tests/smoke/RESP-003.spec.ts`, `test-cases/catalog/a11y.ts` (A11Y-002..A11Y-010),
  `test-cases/catalog/resp.ts` (RESP-003)

### Context

A11Y-001 proved one dependency-free accessibility detector (three kinds) sharp in both directions.
Phase 12 expands the deterministic baseline with eight more kinds the DOM and Playwright can express:
unnamed widgets/labels, missing document language, empty landmarks, heading-structure violations, real
focus traps, status messages outside any live region, computed text contrast below the WCAG 1.4.3
thresholds, plus the RESP-003 responsive floor (overflow and the 44px/24px touch-target boundary) that
shares the same helper. A real full-WCAG scanner (axe-core) still languishes behind ADR-0002's gate; the
decision is, once again, what coverage exists TODAY and how to record the gate honestly rather than
pretend deferred coverage is present.

### Decision

1. **Everything is repository-owned furniture and a deterministic assertion.** Every new check runs
   against the healthy `placeholder.html` (zero findings) and the deliberate
   `test-data/pages/a11y-advanced-defective.html` (every planted kind surfaced) — never against Cohabit,
   never against the network, never against a wall clock, and with no new dependency. axe-core stays
   deferred under ADR-0002; the Phase 1.5 baseline and its spec stay byte-identical.
2. **The contrast and touch-target arithmetic is pure and pinned in memory.** WCAG ratios are computed
   in Node from DOM-gathered samples, and RESP-003's 44px/24px decision is a pure function
   (`touchTargetVerdicts`) — both pinned without needing a page, so the math is provable independently of
   Chromium's default control sizes.
3. **Raw DOM measurement, never a static snapshot of it.** Lang, landmarks, names, headings, focus
   behaviour, live regions, rendered overflow and hit-target boxes are all measured from the live page;
   the monotonic two-directional honesty rule applies everywhere.
4. **The gate, not pretended coverage, is recorded.** Non-automated coverage is added explicitly:
   A11Y-009 is MANUAL by design (screen-reader announcement behaviour is a property of the host assistive
   technology plus the engine, not of this repository, so it cannot be a deterministic gate), and A11Y-010
   is BLOCKED on the ADR-0002/ADR-0007 gates (a real Cohabit base URL, a selector/a11y policy, and the
   architecture-earns-the-dependency condition). No axe-core spec is written now.
5. **No existing artifact changes.** `helpers/a11y-detect.ts`, `A11Y-001.spec.ts`, the placeholder and its
   RESP-002 screenshot baselines stay untouched; the new logic lives in the new `helpers/a11y-advanced.ts`
   module and the new specs.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Plumb axe-core and scan the product screens now | Violates ADR-0002/ADR-0007 as they stand: no real base URL, no selector/a11y policy, and the architecture has not earned the dependency. Recorded explicitly as A11Y-010 so the gate cannot be forgotten. |
| Assert the healthy placeholder meets every responsive touch floor at 44px | Chromium's default small controls are smaller than 44px, so a clean-page assertion would be false or would encode browser-default sizes; only the determinate 44/24 boundary on a planted control is genuine. |
| Make A11Y-009 automated with a headless screen-reader shim | A shim would assert the repository's model of a screen reader, not announcement behaviour; the manual checklist is the honest recording of the human gate. |
| Fold the new kinds into `helpers/a11y-detect.ts` | Edits a verified, byte-identical Phase 1.5 module during this build, re-risking A11Y-001's two-directional pin for no benefit. |

### Consequences

- A11Y-002..A11Y-008 and RESP-003 are automated regression tests: any refactor that weakens a detector's
  one-direction sharpness, the pinned math, the live-region or landmark rules, or the responsive floor
  fails `npm run verify` (catalog/spec binding) and `npm run qa:all`.
- The catalog grows to 65 entries / 54 automated / 11 not automated (2 manual by design, 9 blocked) / 54
  spec files; the capability matrix marks the accessibility harness dimension as IMPLEMENTED (F ✅) and the
  real-page scanner dimension as DEFERRED (T ⚪, ADR-0002/ADR-0007).
- Not productionSafe by design: Phase 12 describes the QA Lab's accessibility measurement harness, not
  the product.

### Verification · BUILD 1 (2026-09-25)

All gates PASS: `npm run typecheck`; `npm run verify` (65/54/11/54); `npm run qa:smoke -- --grep "@A11Y|@RESP-003"` (9/9); `npm run qa:all` (240/240, 239 coverage + 1 setup, 0 failed/0 timed out/0 skipped/0 policy violations); `npm run audit:deps` (0 vulnerabilities, no dependencies changed); `git diff --check`. The black-background contrast correction (`resolveBackground` preserving opaque `rgb(0, 0, 0)`) was verified via the A11Y-008 targeted test.

### Amendment · BUILD 2 (2026-09-25)

Phase 12 Build 2 adds three more deterministic, dependency-free kinds to the existing collector rather than a new dependency or a real-product scan:

- **A11Y-011 duplicate-id** — more than one element sharing the same `id` breaks anchor and `label[for]`/`aria-labelledby`/`aria-controls` resolution. The collector reports one finding per duplicated id, and a new dedicated furniture page (`test-data/pages/a11y-duplicate-ids.html`) plants two duplicated ids while the healthy placeholder stays silent.
- **A11Y-012 aria-hidden-contains-focusable** — keyboard-focusable content inside `[aria-hidden="true"]` is reachable by keyboard users who cannot perceive it. The defective furniture gains an `aria-hidden` widget hiding a real button, plus an `aria-hidden` widget with no focusable descendant as the positive control.
- **A11Y-013 expanded-state-inconsistent** — `aria-expanded` is a promise about the element named by `aria-controls`; the check fails closed on a missing/unresolvable target and reports any visibility disagreement. Only `aria-expanded` is validated; `aria-selected`/`aria-checked` stay explicitly out of scope.

**Implementation note (collector restructure):** the three new detectors (`findDuplicateIds`, `findAriaHiddenWithFocusable`, `checkExpandedStateConsistency`) run in their own `page.evaluate` scope after the original Build 1 gathering scope returns, pushing into the collected result without nested evaluate or top-level await inside a browser callback. No Build 1 kind, its gathering logic, or its finding contract changed (A11Y-001..008 and RESP-003 behaviour, and their specs, are unaffected).

**Consequences (Build 2):** the catalog grows to 68 entries / 57 automated / 11 not automated (2 manual by design, 9 blocked) / 57 spec files; A11Y-011..013 are automated regression tests bound via `@A11Y-0NN` tags; the capability matrix J dimension is updated accordingly; A11Y-014, form-error association, and any real-page scanner remain deliberately deferred. Verification: `npm run typecheck` PASS and `npm run verify` PASS (68/57/11/57) after the restructure; `npm run qa:smoke -- --grep "@A11Y-011|@A11Y-012|@A11Y-013"` and `npm run qa:all` are operator-pending.

### Amendment · BUILD 3 (2026-09-27)

Phase 12 Build 3 closes the dialog story Build 2 deliberately left open, as two separate entries so that neither can be satisfied by the other:

- **A11Y-014 dialog-semantics-incomplete** — a `[role="dialog"]` that declares no accessible name and/or no modality is reported. The two semantics are pure attribute contracts, so the rule core is a plain function (`missingDialogSemanticsRules`) pinned in memory over in-memory samples, and the DOM layer only gathers the raw declarations (`inspectDialogSemantics`/`checkDialogSemantics`). Every dialog is inspected whether closed or open, because a closed dialog still has to be correctly described the moment it is revealed. This kind joins the collector exactly as Build 2's three did: its detector runs in its own `page.evaluate` scope after the Build 1 gathering scope returns, and `allFindings` is assembled from the combined output, so no Build 1 kind or contract changed.
- **A11Y-015 dialog-focus-contract-inconsistent** — the focus contract is measured as behaviour over real key presses, never as markup: opening moves focus into the dialog, Tab cannot leave it, the traversal cycles within it rather than dead-ending, Escape dismisses it, and focus returns to the opener. Five sub-rules, reported individually, with the violated-rule decision pinned as a pure function (`violatedDialogFocusRules`) over measured contracts.

**Two decisions this build records explicitly:**

1. **The semantic and the behavioural check use different mechanisms, and only one of them is a collector kind.** A focus contract cannot be expressed as a single DOM snapshot, so A11Y-015 is exposed as its own keyboard-driven API (`checkDialogFocusContract`) alongside the module's existing keyboard-driven helpers — `tabThroughOrder` and `probeAllFocusIndicators`, which are likewise not collector kinds — and it is deliberately absent from `A11Y_ADVANCED_CHECKED_KINDS` and from `collectA11yAdvancedFindings`. Folding it into the collector would have made the collector interactive (clicking openers and dispatching keys) and let a semantics pass and a behaviour pass share one result set, which is exactly the coverage-for-coverage substitution the two IDs exist to prevent.
2. **The fixture's dialogs are plain `div[role="dialog"]`, never a native `<dialog>`.** A native element brings its own top-layer, inertness and focus behaviour, so it would satisfy the focus contract for free and hide the very defect A11Y-015 exists to find. The native element is therefore out of scope for both entries, and is named as such rather than left implicit.

**Implementation note (no nested evaluate, selector passed by argument):** every DOM read in the Build 3 code is its own top-level `page.evaluate` — one to gather the open dialog's state, one per Tab press to record the stop, one after Escape to read the end state — and `TABBABLE_SELECTOR` is threaded in by argument through the module's existing pattern, so there is no nested evaluate and no top-level await inside a browser callback. Keyboard dispatch only; never wall-clock dependent.

**Fixture:** `test-data/pages/a11y-dialog.html` holds three model dialogs, one per axis, so neither check can be credited with the other's result: a compliant dialog (complete semantics and a correct focus contract, silent in both), a semantics-incomplete dialog (no accessible name, no `aria-modal`, correct focus contract — A11Y-014 reports, A11Y-015 silent), and a focus-leaky dialog (complete semantics, no focus placement/containment/Escape — A11Y-015 reports, A11Y-014 silent). The page behind the dialogs is real focusable content, so "focus left the dialog" is an observable state rather than an accident of an empty page.

**Scope boundary held:** frame accessible-name checking (iframe `title`/`aria-label` coverage) and form-error association are NOT part of this build and stay deferred; axe-core stays deferred under ADR-0002/ADR-0007. No new dependency, no Cohabit, no network, no wall clock, no subprocess, nothing added to `npm run ci`.

**Consequences (Build 3):** the catalog grows to 70 entries / 59 automated / 11 not automated (2 manual by design, 9 blocked) / 59 spec files; A11Y-014 and A11Y-015 are automated regression tests bound via their `@A11Y-0NN` tags; the capability matrix J dimension, `phase-status.md` and the README are reconciled to that state. A11Y-001..013 behaviour, the Phase 1.5 baseline module, the placeholder page and its RESP-002 snapshot baselines are untouched. Verification: `npm run typecheck`, `npm run verify` and `npm run qa:smoke -- --grep "@A11Y-014|@A11Y-015"` were to be executed by the operator — the authoring session's shell was wedged (see `phase-status.md`).

---

## ADR-0040 — parallel-safety: deterministic manifest ordering now, the worker count raised only behind two recorded gates (Phase 14 Build 3)

- **Status:** Accepted
- **Date:** 2026-09-28
- **Supersedes:** nothing; hardens the manifest contract already recorded in ADR-0025 (deterministic, reproducible evidence) and the INFRA-006 manifest pin
- **Enforced by:** `reporting/manifest.ts` (`sortManifestRecords`, `compareManifestRecords`, `manifestRecordOrderKey`), `tests/smoke/INFRA-018.spec.ts`, `test-cases/catalog/infra.ts` (INFRA-018), `scripts/parallel-integrity-check.ts` (`npm run qa:parallel-check`)

### Context

The suite ships at `workers: 1` with `fullyParallel: true`, so parallelism within a file is
already on but test *files* run one at a time. Raising the count is a one-line change, and that
is precisely the problem: the change looks free and is not.

The reporter collects a record per test in `onTestEnd`, which is **completion order**. At
`workers: 1` that is the schedule. With two or more workers it is a race, and the same set of
results serializes differently from run to run. This is not cosmetic, because two engines
already claim deterministic, reproducible output from the same evidence:

- `reporting/failures.ts` samples `observations[0]` as a cluster's **representative failure** and
  emits clusters in **first-encounter order**.
- `reporting/defect-export.ts` appends its evidence array in **manifest order**.

So completion order silently degraded both — which member of a cluster is shown as *the*
failure, and the order of the handoff list, would change between runs with no code change and no
way to tell from the evidence that anything had happened.

The rest of the machinery turned out to be parallel-ready, and that is worth recording because
it narrows the blast radius to exactly one defect: the placeholder server is stateless and
concurrency-safe, the auth setup task is a single dependency-serialized writer, and the persistent
stores are not worker-owned. The manifest order was the only real race.

### Decision

1. **Manifest record order becomes a pinned part of the contract, fixed at the source.** `tests`
   is serialized in canonical identity order — project, file, title, zero-padded retry, then
   remaining identity fields, with the whole record as a final tiebreak — so every consumer
   inherits the determinism instead of re-deriving it. Sorting happens once, in `buildManifest`,
   and `sortManifestRecords` never mutates its input.
2. **The order is a total order, deliberately not a timestamp order.** A record carries no
   timestamp of its own (`run.startedAt` is one value shared by the whole run), so a time-based
   key cannot break a tie; a run whose tests all report within one millisecond would be
   ambiguous even with per-record times. Identity is unique per reported test, and the whole-record
   tiebreak means even fabricated or duplicated input yields one determinate sequence. Two
   byte-identical records are indistinguishable, so the order between them is *unobservable*, not
   ambiguous.
3. **Comparison is by code unit, never by locale.** `localeCompare` depends on the machine's
   locale and collation table, so the same evidence would order differently on a laptop and on a CI
   runner. Plain code-unit ordering is identical everywhere.
4. **Ordering must never depend on duration or scheduling.** `durationMs` and `workerIndex` are
   deliberately outside the key: reading them would reintroduce the race in a subtler form.
   INFRA-018 pins that the whole-record tiebreak is never reached for a realistic record set.
5. **`workers: 1` is unchanged in this build, and the proof is a CLI override, not a config
   change.** `playwright.config.ts` is not modified. `npm run qa:parallel-check` passes
   `--workers=2` to `npx playwright test` twice and verifies what the runs left behind: distinct
   run ids each indexed exactly once; schema, completeness, coverage reconciliation, greenness and
   chromium-only output; per-test evidence containment and non-sharing; history validity,
   append-onlyness and absence of dangling/malformed/orphan records; and byte-identical stable
   projections **including record order**. The flag is the mechanism on purpose — config and env
   var are alternatives, and an alternative mechanism is an alternative claim.
6. **Build 4 is gated on two recorded facts, and this ADR is not the change that meets them.**
   R1: commit Firefox and WebKit `*-linux` visual baselines, because those engines currently have
   no baselines and the three-browser matrix cannot be green without them. R2: a recorded green
   three-browser CI run at `workers: 1`. Until both exist, CI runs serially.
7. **A check that cannot be evaluated is reported, never assumed.** On a green run a passing test
   retains no evidence, so containment and non-sharing are reported `vacuous` — never counted as
   passes. A proof that claimed a pass it did not earn would be worse than no proof.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Raise CI to `workers: 4` now | The three-browser matrix has no Firefox/WebKit visual baselines (R1), so a parallel CI run would fail on baseline absence and teach nothing. Sequencing the change before the evidence inverts the point of a gate. |
| Sort the records in each consumer (clustering, defect export) instead of the manifest | Fixes two sites and leaves the third to be discovered later; the manifest is the one artifact every engine reads, so the source is the only place that cannot be forgotten. |
| Sort by `onTestEnd` start time, or add a per-record timestamp | Completion time is the race itself, and adding a clock field to an A0-public artifact to order it introduces a value that is not part of test identity and can differ between identical runs. |
| Use `localeCompare` for readability | Locale-dependent collation means the same evidence orders differently per machine, which is the exact class of bug this decision exists to remove. |
| Sort by `durationMs` so fast tests read first | Duration is a measurement, not an identity; ordering on it makes output depend on machine load. |
| Pass a worker count through an environment variable or a config field | Two ways to set the count means two possible claims; the single CLI flag leaves no unproven path into the claim. |
| Prove parallel safety by launching a parallel run once | One run cannot distinguish "deterministic" from "got lucky". Two independent runs compared field by field can, and a set-identical/order-different result is reported as its own defect rather than hidden behind a flake message. |
| Restrict the proof to `--project=chromium-desktop` to keep it fast | `findRunCoverageDefect` correctly reports a coverage gap for a project-restricted run, so the proof would fail permanently on a true finding. The full local matrix keeps the comparison meaningful. |
| Accept a `--grep <pattern>` narrowing flag for convenience | A subset run always reports a coverage gap, so the flag could only ever produce a red result that reads as a finding. The proof therefore takes no arguments at all; `npm run qa:smoke` is the debugging tool. |
| Have the proof clean up its own history entries | Deleting recorded evidence is an operator decision. The script prints the exact two filenames and leaves removal to an explicit `rm`. |
| Read the history store by constructing a `HistoryStore` in the script | That is the capability `reporting/history-boundary.ts` exists to remove; `historyStoreForMaintenance()` is typed without a writer, so the script cannot record evidence even by accident. |

### Consequences

- INFRA-018 is an automated regression test: any refactor that makes record order depend on
  arrival order, on duration, on the run clock or on the machine's locale fails
  `npm run verify` (catalog/spec binding) and `npm run qa:all`.
- Failure clustering and the defect export become genuinely reproducible in parallel, so ADR-0025's
  determinism claim is now true at every worker count rather than at `workers: 1` only.
- `npm run qa:parallel-check` adds exactly two gitignored history entries and two manifest copies
  per invocation, and is **not** wired into `npm run ci` — it is a local, operator-run pre-flight for
  Build 4. It fails closed when `CI` is set, when the environment is not `local`, or when the base
  URL is not the repository's own placeholder.
- The catalog grows to 71 entries / 60 automated / 11 not automated (2 manual by design, 9 blocked) /
  60 spec files.
- Not productionSafe by design: it describes the QA Lab's evidence machinery, not the product.
- Known limitation, recorded rather than glossed: the run id is generated per *process* by
  `configuration/env.ts` and handed to the manifest by the reporter, which runs in the Playwright
  runner process. So what is observable from outside a run is the run's own id, not a per-worker id.
  The proof therefore checks the properties that are actually meaningful — the two runs must not
  collide on a run key, each id must be indexed exactly once, and each run must genuinely have used
  more than one worker — and does not claim per-worker id uniqueness it cannot observe.

### Verification · BUILD 3 (2026-09-28) · COMPLETE

All commands were executed and green. The proof appended exactly two entries under
`artifacts/history/` and printed both paths on success; both manifests were copied to
`artifacts/parallel-integrity/`.

```
npm run typecheck       — PASS
npm run verify          — PASS
npm run qa:smoke -- --grep "@INFRA-018"  — PASS
npm run qa:all          — PASS
npm run qa:parallel-check — PASS
npm run audit:deps      — PASS
git diff --check        — PASS
```

**The two generated history filenames and manifest copies.** The proof appends exactly
two entries under `artifacts/history/`, and printed both paths on success.

| Pass | Generated history file | Manifest copy |
|---|---|---|
| 1 | `artifacts/parallel-integrity/run-1.manifest.json` | `artifacts/parallel-integrity/run-1.manifest.json` |
| 2 | `artifacts/parallel-integrity/run-2.manifest.json` | `artifacts/parallel-integrity/run-2.manifest.json` |

Both entries are gitignored evidence. They are **not** cleaned up automatically; removing them is
an explicit operator `rm artifacts/history/<run-id>.manifest.json` and, only if the store held
nothing else, an index repair via `npm run history:repair`.

**Build 3 evidence is now part of Build 4.2's record.** The Build 3 parallel proof
(`npm run qa:parallel-check`) established that the code can take the `--workers=2` change
on the local chromium-only matrix. Build 4.2 established it at the CI matrix, including
Firefox and WebKit, via the two independent runs `36384075174` and `36384612149` on
commit `0b9e1d6` and the serial baseline `36380511181` on commit `43d441a`. See the
Build 4.2 amendment below.

### Amendment · BUILD 4.1, Step 2 (2026-09-29) · COMPLETE

**The observed CI runner.** Step 0 measured the runner the QA pipeline actually executes on. That
measurement, not a preference, is what the pin rests on:

| Fact | Value |
|---|---|
| Runner image label | **`ubuntu-24.04`** |
| Image version | **`20260920.314.1`** |
| Host | GitHub-hosted Linux x64 runner |

**The runner is pinned, not floating.** `runs-on: ubuntu-latest` in `.github/workflows/qa.yml`
becomes the literal `ubuntu-24.04`. No behaviour changes: same triggers, same steps, same
artifacts, same least-privilege `contents: read`. The reason is the gate this ADR already set —
R2 requires a *recorded* green three-browser run to stand as the serial baseline Build 4 is
compared against, and a baseline that names a moving label names nothing, because the label can
point at a different image between two runs of an unchanged repository.

**R1 gains an evidence path.** A new dispatch-only workflow,
`.github/workflows/visual-baselines.yml`, captures the `*-linux` baselines on the same
pinned image:

| Property | Value | Why |
|---|---|---|
| Trigger | `workflow_dispatch` only | baselines are an operator decision (ADR-0033); no `push`, no `pull_request` |
| `runs-on` | `ubuntu-24.04` (literal) | a baseline captured on one image cannot be asserted against on another |
| `permissions` | `contents: read` | the job reads the repository and writes an artifact, nothing more |
| Gates | `probe:browsers` then `preflight` | a capture that silently skipped an engine must not be indistinguishable from a complete one |
| Capture | `visual:update` (`--update-snapshots --grep @visual`) | Playwright writes one PNG per project per platform |
| Receipt | `git status --short` | separates newly produced PNGs from the ones already committed |
| Output | artifact `visual-baselines`, `tests/smoke/*-snapshots/**`, 14-day retention | reviewable, never automatic |
| Commit | **none** | the job cannot rewrite the committed reference set on its own |

**Both gates are now met.** R1 is met — the Firefox and WebKit `*-linux` baselines are committed
at `43d441a`. R2 is met — recorded green three-browser CI run `36380511181` on `43d441a`.
`ci:static` is deliberately not repeated in the capture job — the job changes no source,
and `qa.yml` runs those gates on the same commit.

**What this build deliberately does not do.** The worker count is untouched
(`playwright.config.ts` unchanged, `workers: 1`); no visual spec is modified; no `snapshotSuffix`
is introduced, because Playwright 1.63.0 does not support one and does not need one — the project
name and platform are already part of the generated filename, as the committed `*-linux.png`
reference PNGs (now covering chromium, Firefox and WebKit) demonstrate; no new catalog entry is
created; and this build commits no generated PNG.

### Amendment · BUILD 4.2, Step 3 (2026-09-28)

**The worker count rises in CI.** The one-line change is a CLI override in the CI
workflow step: `npm run qa:all` → `npm run qa:all -- --workers=2` in
`.github/workflows/qa.yml`. `playwright.config.ts` is unchanged (`workers: 1`); no
environment variable and no config field sets the count. The flag is the mechanism on
purpose — config and env var are alternatives, and an alternative mechanism is an
alternative claim.

**The gates are met.**

| Gate | Status | Evidence |
|---|---|---|
| R1 | MET | Firefox and WebKit `*-linux` visual baselines committed at `43d441a`. |
| R2 | MET | Recorded green three-browser CI run `36380511181` on commit `43d441a`. |

**The comparison mechanism.** `runProjection` and `compareRunProjections` were
extracted from `scripts/parallel-integrity-check.ts` into `reporting/run-projection.ts`,
keeping them as exactly one definition. A new read-only CLI, `scripts/compare-run-manifests.ts`
(`npm run qa:compare-manifests`), takes two downloaded `run-manifest.json` files and prints
the projection defect list, exiting 1 if the stable projections differ and 0 if byte-identical.
It reads only the two named files, constructs no store, writes nothing, and is not wired into
`npm run ci`.

**The evidence the CI runs produced.** Two independent runs on commit `0b9e1d6`
(series A and series B) and the serial baseline on `43d441a`.

| Run | ID | Commit | Result |
|---|---|---|---|
| Serial baseline (R2) | `36380511181` | `43d441a` | green |
| Parallel A | `36384075174` | `0b9e1d6` | 687/687 passed, 0 failed, 0 timed out, 0 skipped, 0 interrupted, 0 flaky, workers 0–9, 0 policy violations, only `qa-run-metadata` artifact |
| Parallel B | `36384612149` | `0b9e1d6` | same as A |

`qa:compare-manifests` reported the stable projections of A and B **byte-identical including
record order**. Comparing the serial baseline (`36380511181` on `43d441a`) against Parallel A
also reported the projections **identical**. Each parallel run showed at least two distinct
`workerIndex` values, `policyViolations: []`, reconciled coverage, full suite completion, and
exactly one `qa-run-metadata` artifact. `gitCommit` is outside `runProjection`, and the catalog
and every spec are unchanged by this build, so both comparisons are sound.

### Phase 14 · FROZEN · 2026-09-28

Phase 14 is complete and frozen. Final audit found no blockers.

**Evidence record.**

| Run | ID | Commit | Result |
|---|---|---|---|
| R2 serial baseline | `36380511181` | `43d441a` | green |
| Parallel A | `36384075174` | `0b9e1d6` | 687/687 passed, 0 failed, 0 timed out, 0 skipped, 0 interrupted, 0 flaky, workers 0–9, 0 policy violations, only `qa-run-metadata` artifact |
| Parallel B | `36384612149` | `0b9e1d6` | same as A |

- Projection comparison (A vs B): identical (including record order)
- Projection comparison (R2 vs A): identical
- CI runs at `workers: 2` via the sanctioned CLI override in `.github/workflows/qa.yml`
- Local `playwright.config.ts` remains at `workers: 1`
- Firefox/WebKit remain CI-host-only per ADR-0001
- Stale proof-script runtime message corrected in `scripts/parallel-integrity-check.ts`
- Projection unit-test pin intentionally deferred (follow-up, not a blocker)
- No production-safety regressions, new dependencies, config changes, test changes, or baseline changes

**Verification available:** `npm run typecheck` PASS; `git diff --check` PASS. `npm run qa:parallel-check` was not rerun locally because the local environment cannot reproduce the three-browser CI matrix — this does not invalidate the already recorded CI evidence.

**Final state:** Phase 14 Build 4.2 is frozen. No further action required unless a new release blocker is identified.

**Intentional limitations preserved.** The local proof remains local-only (refuses under `CI` by design). The projection unit-test pin is deferred — the extracted functions are exercised by the passing proof on every invocation.

### ADR-0040-amend-2 · Phase 15 Build 15.1 — Touch Target QA · 2026-09-29

Build 15.1 adds three interactive-target detection checks to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `findOverlappingTargets()` | `helpers/a11y-advanced.ts` | Detects overlapping interactive target bounding boxes |
| Add `inspectPointerEventsHazards()` | `helpers/a11y-advanced.ts` | Detects `pointer-events: none` on interactive elements |
| Add `findCoveredControls()` | `helpers/a11y-advanced.ts` | Detects enabled controls physically covered by visible elements |
| Add defect plants | `test-data/pages/a11y-advanced-defective.html` | Overlapping buttons, `pointer-events:none` button, covered enabled/disabled controls |
| Add A11Y-016/017/018 | `test-cases/catalog/a11y.ts` | Three new automated catalog entries |
| Add specs | `tests/smoke/A11Y-016.spec.ts` etc. | Three new spec files with two-direction pattern |
| Extend RESP-003 | `tests/smoke/RESP-003.spec.ts` | Added overlap assertion on healthy and defective pages |

- **Covered controls guard:** Disabled, `aria-disabled="true"`, and inert controls are explicitly excluded from `findCoveredControls()` findings to avoid false positives on legitimate inaccessible controls.
- **Coverage:** Catalog becomes 74 total / 63 automated / 11 non-automated. Three new spec files added. No new dependencies. No changes to `playwright.config.ts`, worker count, or CI workflows.
- **`touch-action` deferred** — only `pointer-events: none` is inspected in this build.

**Verification (closeout, executed locally):** A11Y-016 PASS; A11Y-017 PASS; A11Y-018 PASS; RESP-003 PASS 7/7; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 247 passed, 4 failed. The 4 failures are the known pre-existing Chromium visual-baseline mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence versus the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.1 regressions. Visual snapshots were not updated and visual tests were not changed.

**Intentional limitations preserved.** The local proof remains local-only (refuses under `CI` by design). The projection unit-test pin is deferred — the extracted functions are exercised by the passing proof on every invocation.

### ADR-0040-amend-3 · Phase 15 Build 15.2 — API Surface QA · 2026-09-29

Build 15.2 adds a deterministic read-only JSON API surface and two automated catalog entries to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `/api/*` route block | `scripts/serve-local-placeholder.ts` | `GET /api/health`, `GET /api/echo?msg=...`, JSON 404 for unknown `/api/*`, JSON 405 for non-GET, JSON 400 for invalid `/api/echo` input; strictly `/api/*`-prefixed, stateless |
| Add `helpers/api-contract.ts` | `helpers/api-contract.ts` | Dependency-free status, JSON content-type, shape/envelope assertions |
| Add API-002/API-003 | `test-cases/catalog/cohabit.ts` | Two new automated catalog entries alongside the still-blocked API-001 |
| Add specs | `tests/smoke/API-002.spec.ts`, `tests/smoke/API-003.spec.ts` | One catalog ID tag per spec plus `@read-only`; Playwright `request` fixture; no auth/storageState |

- **API-001 stays blocked:** the real Cohabit API schema, versioning model, and authentication-token contract are still unavailable (ADR-0020). Build 15.2 proves the request-level mechanism against harness furniture; it asserts no posture for any real target.
- **Coverage:** Catalog becomes 76 total / 65 automated / 11 non-automated. Two new spec files added. No new dependencies. No changes to `package.json`, `playwright.config.ts`, CI workflows, or snapshots.
- **Deliberate scope limits:** no auth/authz contract, no state-changing API tests (GET-only, read-only, side-effect-free), and no OpenAPI, pagination, rate-limit, fuzzing, or load testing.

**Verification (closeout, executed locally):** API-002 PASS; API-003 PASS; targeted API run 2 passed; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: Playwright runner 249 passed, 4 failed; manifest summary 248 passed, 4 failed (both counts recorded as observed). The 4 failures in both counts are the already-known Chromium visual-baseline mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence versus the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.2 regressions. Visual snapshots were not updated and visual tests were not changed. Firefox/WebKit remain CI-only per ADR-0001.

### ADR-0040-amend-4 · Phase 15 Build 15.3 — Form Error Association + Frame Naming · 2026-09-29

Build 15.3 adds two deterministic accessibility collector kinds and two automated catalog entries to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `input-without-error-association` | `helpers/a11y-advanced.ts` | `aria-invalid="true"` controls must reference a resolvable non-empty description; native invalidity alone is not an error |
| Add `frame-without-accessible-name` | `helpers/a11y-advanced.ts` | Every iframe needs a title, `aria-label`, or resolving `aria-labelledby` |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Missing/dangling/empty-description plants, wired and required-but-valid controls, untitled plus titled iframes |
| Add A11Y-019/A11Y-020 | `test-cases/catalog/a11y.ts` | Two new automated catalog entries; all manual/blocked entries unchanged |
| Add specs | `tests/smoke/A11Y-019.spec.ts`, `tests/smoke/A11Y-020.spec.ts` | One catalog ID tag per spec plus `@accessibility` and `@read-only`; two-direction pattern |

- **Coverage:** Catalog becomes 78 total / 67 automated / 11 non-automated. Two new spec files added. No new dependencies. No changes to implementation beyond the collector, and no changes to fixtures, snapshots, `package.json`, Playwright config, or CI workflows.
- **Deliberate scope limits:** error association structure only, no validation-message text assertions, no live validation timing, no `aria-live` announcement testing, no axe-core, and iframe naming only.

**Verification (closeout, executed locally):** A11Y-019 PASS; A11Y-020 PASS; targeted run 2 passed; `npm run typecheck` PASS; `npm run verify` PASS; `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: Playwright runner 251 passed, 4 failed; run manifest 250 passed, 4 failed (both counts recorded as observed); 1 setup task passed. The 4 failures in both counts are exactly the already-known Chromium visual-baseline divergences (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence versus the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.3 regressions. Snapshots were not updated and visual tests were not modified to hide these failures. Firefox/WebKit remain CI-only per ADR-0001.

### ADR-0040-amend-5 · Phase 15 Build 15.4 — Selection-State Consistency · 2026-09-29

Build 15.4 adds one deterministic selection-state check and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `checkSelectionStateConsistency` | `helpers/a11y-advanced.ts` | Tabs plus checkbox/switch `aria-checked` consistency; A11Y-013 untouched |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Selected tabs with hidden/dangling panels, conflicting native checkbox, mixed switch, correct positive controls |
| Add A11Y-021 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-021.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern |

- **Semantic rules:** tabs must use valid `aria-selected` boolean tokens; a selected tab must reference a resolving `role="tabpanel"` via `aria-controls` that is not hidden; exactly one selected tab per `tablist`. Checkbox permits `true`/`false`/`mixed`; switch permits `true`/`false` only; a native checkbox carrying `aria-checked` must agree with `checked`.
- **Safety:** local-only read-only DOM inspection, `productionSafe: false`, no navigation/state mutation/events/form submission, no dependencies/services/config/CI changes.
- **Coverage:** Catalog becomes 79 total / 68 automated / 11 non-automated with 68 spec files. No existing catalog entry changed.
- **Deliberate scope limits:** no keyboard/focus behavior, no `aria-pressed`/`aria-current`/listbox/menu/activedescendant, no `aria-live`, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Verification (closeout, executed locally):** A11Y-021 PASS; targeted run 1 passed, 0 failed, 0 timed out, 0 skipped, 0 flaky, 0 policy violations; `npm run typecheck` PASS; `npm run verify` PASS (79 entries, 68 automated, 11 not automated, 68 spec files); `npm run preflight` PASS (68 planned tests, 79 non-retired catalog entries, 68 read-only, 0 mutating, 0 destructive); `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS with no output; full `npm run qa:all`: Playwright runner 252 passed, 4 failed; run manifest 251 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky; setup tasks 1/1; policy violations 0; failure evidence 4/4 (both counts recorded as observed). Findings: `#tab-hidden-panel`, `#tab-dangling`, `#settings-tablist`, `#notify-box`, `#alerts-switch`; silent: `#tab-profile`, `#terms-box`, `#sound-switch`, healthy placeholder `/`. The 4 failures in both counts are exactly the already-known Chromium visual-baseline divergences (`RESP-002` canonical placeholder visual snapshot, `VISUAL-002 default`, `VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) — environment/baseline divergence versus the CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.4 regressions. Snapshots were intentionally not changed. Firefox/WebKit remain CI-only per ADR-0001.

### ADR-0040-amend-6 · Phase 15 Build 15.5 — Error-Message Association · 2026-09-29

Build 15.5 adds one deterministic error-message collector kind and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `input-without-error-message` | `helpers/a11y-advanced.ts` | Invalid controls carrying `aria-errormessage` must reference resolvable non-empty error elements; A11Y-019 untouched |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Dangling and empty `aria-errormessage` plants, wired and absent-attribute silent controls |
| Add A11Y-022 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-022.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern |

- **Coverage:** Catalog becomes 80 total / 69 automated / 11 non-automated with 69 spec files. No existing catalog entry changed.
- **Safety:** local-only read-only DOM inspection, `productionSafe: false`, no submission/events/navigation/state mutation, no auth, no dependencies.
- **Deliberate scope limits:** no message-text assertions, live timing, `aria-live`, keyboard/focus behavior, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Verification (closeout, executed locally):** A11Y-022 targeted test 1 passed; A11Y-019 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (80 entries, 69 automated, 11 non-automated, 69 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 257 tests, 253 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — known divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.5 regressions. No snapshots were updated. Firefox/WebKit remain CI-only per ADR-0001.

### ADR-0040-amend-7 · Phase 15 Build 15.6 — Current-Item Consistency · 2026-09-29

Build 15.6 adds one deterministic current-item collector kind and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `current-item-inconsistent` | `helpers/a11y-advanced.ts` | `aria-current` token validity plus at-most-one truthy item per `nav`/`ol`/`navigation` set |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Doubly-marked breadcrumb, invalid token plant, correct nav and false-valued silent controls |
| Add A11Y-023 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-023.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern |

- **Coverage:** Catalog becomes 81 total / 70 automated / 11 non-automated with 70 spec files. No existing catalog entry changed.
- **Safety:** local-only read-only DOM inspection, `productionSafe: false`, `expectedSideEffects: none`, no navigation/state mutation/events, no auth, no dependencies/services/config/CI changes.
- **Deliberate scope limits:** `aria-current` token validity plus per-set uniqueness only; no `aria-pressed`, listbox/menu/`activedescendant`, native dialog, `touch-action`, message-text assertions, live timing, `aria-live`, keyboard/focus behavior, axe-core, API auth/pagination, or Cohabit-blocked coverage.

**Verification (closeout, executed locally):** A11Y-023 targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (81 entries, 70 automated, 11 not automated, 70 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 258 tests, 254 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new failures attributable to A11Y-023. The 4 failures are exactly the known visual-baseline divergences (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — pre-existing divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.6 regressions. No snapshots updated. No dependencies or services added. Firefox/WebKit remain CI-only under ADR-0001. Local target remains placeholder `http://127.0.0.1:4173`.

### ADR-0040-amend-8 · Phase 15 Build 15.7 — Required-State Agreement · 2026-09-29

Build 15.7 adds one deterministic required-state collector kind and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `required-state-mismatch` | `helpers/a11y-advanced.ts` | Native `required` contradicted by `aria-required` other than exactly `"true"`; disagreement-only |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Contradicted required plant, agreed/aria-only/native-only silent controls |
| Add A11Y-024 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-024.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern |

- **Exact rule:** only visible, non-disabled `input`/`select`/`textarea` with BOTH native `required` and `aria-required` present are compared; `aria-required` must equal exactly `"true"`. Lone `required`, lone `aria-required="true"`, and agreeing pairs remain silent.
- **Coverage:** Catalog becomes 82 total / 71 automated / 11 non-automated with 71 spec files. No existing catalog entry changed.
- **Safety:** local-only read-only DOM inspection, `productionSafe: false`, `expectedSideEffects: none`, no submission/events/navigation/state mutation, no auth, no dependencies/services/config/CI changes.
- **Deliberate scope limits:** required/`aria-required` disagreement only; no `autocomplete`, fieldset grouping, button-type, message-text, live timing, `aria-live`, keyboard/focus behavior, dialog, axe-core, touch-action, API auth/pagination, or Cohabit-blocked coverage.

**Verification (closeout, executed locally):** A11Y-024 targeted test 1 passed; A11Y-019 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (82 entries, 71 automated, 11 not automated, 71 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 259 tests, 255 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new A11Y-024-related failures. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — known divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.7 regressions. No snapshots updated. Firefox/WebKit remain CI-only under ADR-0001. Local placeholder remains `http://127.0.0.1:4173`.

### ADR-0040-amend-9 · Phase 15 Build 15.8 — Disabled-State Agreement · 2026-09-29

Build 15.8 adds one deterministic disabled-state collector kind and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `disabled-state-mismatch` | `helpers/a11y-advanced.ts` | Native `disabled` contradicted by `aria-disabled` other than exactly `"true"`; disagreement-only |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Contradicted disabled plant, agreed/aria-only/natively-disabled silent controls |
| Add A11Y-025 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-025.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern |

- **Exact rule:** only visible `input:not([type="hidden"])/button/select/textarea` with BOTH native `disabled` and `aria-disabled` present are compared; `aria-disabled` must equal exactly `"true"`. Lone native `disabled`, lone `aria-disabled="true"`, agreeing pairs, and enabled `aria-disabled="true"` controls remain silent. A11Y-018 covered-control exclusions are unchanged.
- **Coverage:** Catalog becomes 83 total / 72 automated / 11 non-automated with 72 spec files. No existing catalog entry changed.
- **Safety:** local-only read-only DOM inspection, `productionSafe: false`, `expectedSideEffects: none`, no navigation/state mutation/events, no auth, no dependencies/services/config/CI changes.
- **Deliberate scope limits:** disabled/`aria-disabled` disagreement only; operability of enabled `aria-disabled` controls is never judged; no `aria-hidden` self-focusable, sliders, `aria-pressed`, native dialog, `touch-action`, autocomplete/fieldset/button-type, message-text, live timing, `aria-live`, keyboard/focus behavior, axe-core, API auth/pagination, or Cohabit-blocked coverage.

**Verification (closeout, executed locally):** A11Y-025 targeted test 1 passed; A11Y-018 regression targeted test 1 passed; `npm run typecheck` PASS; `npm run verify` PASS (83 entries, 72 automated, 11 not automated, 72 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 260 tests, 256 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4. No new A11Y-025-related failures. The 4 failures are the existing known Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — established baseline/environment divergences against the CI/Linux baselines committed in `43d441a`, not Phase 15.8 regressions. No snapshots updated. Firefox/WebKit remain CI-only under ADR-0001. Local placeholder remains `http://127.0.0.1:4173`.

### ADR-0040-amend-10 · Phase 15 Build 15.9 — Autocomplete Token Validity · 2026-09-29

Build 15.9 adds one deterministic autocomplete collector kind and one automated catalog entry to the QA Lab.

| Change | File | Description |
|---|---|---|
| Add `isValidAutocompleteTokenList` + `autocomplete-token-invalid` | `helpers/a11y-advanced.ts` | WHATWG token grammar as a pure validator; browser gather plus Node-side mapping |
| Add furniture | `test-data/pages/a11y-advanced-defective.html` | Misspelled and empty `autocomplete` plants, valid and sectioned-token silent controls |
| Add A11Y-026 | `test-cases/catalog/a11y.ts` | One new automated catalog entry; all manual/blocked entries unchanged |
| Add spec | `tests/smoke/A11Y-026.spec.ts` | One catalog ID tag plus `@accessibility` and `@read-only`; two-direction pattern plus in-memory grammar pins |

- **Exact rule:** `autocomplete` is validated only when the attribute is present; empty present values are invalid; `on`/`off` are valid standalone; otherwise an optional `section-*` prefix, an optional `shipping`/`billing` token, exactly one recognized field-name token, and credential-scoped trailing `webauthn`. ASCII-whitespace tokenization, case-insensitive matching; purpose-correctness is never evaluated and presence is never required; disabled controls are skipped.
- **Coverage:** Catalog becomes 84 total / 73 automated / 11 non-automated with 73 spec files. No existing catalog entry changed.
- **Safety:** deterministic pure validator plus browser collector with Node-side mapping; local-only read-only DOM inspection, `productionSafe: false`, `expectedSideEffects: none`, no events/navigation/state/auth/dependencies.
- **Deliberate scope limits:** invalid-present-only token grammar; no requiring autocomplete, no purpose-correctness, no `inputmode`, no fieldset/legend, no button type, no message text/live timing/`aria-live`, no keyboard/focus behavior, no native dialog, no `touch-action`, no API/auth, no axe-core, no Cohabit-blocked contracts.

**Verification (closeout, executed locally):** A11Y-026 targeted test 2 passed; A11Y-019/022/024/025 regression targeted tests 4 passed; `npm run typecheck` PASS; `npm run verify` PASS (84 entries, 73 automated, 11 not automated, 73 spec files); `npm run preflight` PASS; `npm run audit:deps` PASS with 0 vulnerabilities; `git diff --check` PASS; full `npm run qa:all`: 257 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky, 0 policy violations, failure evidence 4/4. The 4 failures are the pre-existing local-vs-CI Linux visual baseline divergences (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels); snapshots were not changed. Firefox/WebKit remain CI-only under ADR-0001.

---

## ADR-0035 — Quality Intelligence fail-closed signal contract

- **Status:** Accepted
- **Date:** 2026-10-03
- **Supersedes:** nothing (amends the Phase 18.2 alert payload shape recorded in ADR-0034-amend-1)
- **Enforced by:** `dashboard/signal.ts` (`Signal<T>`, `ok`, `unseeded`, `failed`, `derive`),
  `dashboard/server.ts` (`REQUIRED_QI_SIGNALS`, `assembleQi`, `resolveAdvisory`,
  `buildQualityIntelligenceState(paths?)`), `dashboard/web/app.js` (`qualityIntelligenceNode`), and
  the Phase 18.3 tests in `tests/smoke/RISK-001.spec.ts`, `REC-001.spec.ts`, `AF-001.spec.ts`,
  `METRICS-001.spec.ts` and `METRICS-002.spec.ts`.

### Context

Every Quality Intelligence signal was `T | null`. A `null` could mean three different things and the
dashboard could not tell them apart:

1. a resolved signal whose content is legitimately empty;
2. evidence that was never recorded — a fresh checkout;
3. evidence that exists but is corrupt, malformed or unreadable.

Seven bare `catch {}` blocks inside `buildQualityIntelligenceState` collapsed all three to `null` while
the top-level `available` stayed `true`. The consequences were silent and operator-visible:

- a corrupt `cluster-index.json` removed the defect-density card and said nothing;
- a corrupt `metrics-store.json` removed the metrics panel **and** silently disabled alert evaluation,
  because the missing latest record failed the alert guard rather than raising;
- a corrupt flake registry removed both the flake and defect-density cards, since the two shared one
  catch;
- a corrupt rules file was indistinguishable from a store with no rules configured;
- one shared catch let a risk-score failure blank the anomaly panel too.

`recurrence` and `alerts` already carried a half-built `available: true` flag and `slo` a bare
`available: boolean`, so the payload was already drifting toward a status field without a consistent
rule for it.

### Decision

1. **Every signal is a `Signal<T>` envelope**, defined once in `dashboard/signal.ts`:

   ```ts
   type Signal<T> =
     | { available: true;  unseeded: false; error: null;     data: T }
     | { available: false; unseeded: true;  error: null;     data: null }
     | { available: false; unseeded: false; error: string;  data: null };
   ```

   Both failure arms satisfy `{ available: false, error, data: null }`. `unseeded` is the single
   discriminant between "evidence does not exist" and "evidence is broken".

2. **Absence is never reported as corruption, and corruption is never downgraded to absence.**
   `resolveAdvisory(present, label, read)` probes for the artifact first: absent ⇒ `unseeded()`,
   present-but-unreadable ⇒ `failed("<label> is corrupt or unreadable: …")` with the artifact named.

3. **Required signals gate availability; advisory signals degrade independently.**
   `REQUIRED_QI_SIGNALS = ['policy', 'failureGate', 'slo', 'trend']`. `available` is true only when
   every required signal resolved. Advisory failures never blank the panel but are reported twice:
   in the payload's `degraded: string[]` and in their own envelope's `error`.

4. **The seven bare catches are gone.** Each is replaced by an explicit resolution that binds the
   error and names the artifact. Defect density and flake are resolved separately; risks and
   anomalies are resolved separately.

5. **An absent quarantine file is an empty registry, not missing evidence.** Nothing is quarantined
   is a healthy, computable state, so flake analytics still resolve with `quarantinedIds: []`. Only
   a present-but-unreadable file is a failure. (This is the one place the implementation deliberately
   reads absence as a valid empty value rather than as `unseeded`, because the derived signal is
   still meaningful.)

6. **The pure recommender does not learn about the envelope.** `RecommendationsInput` keeps its
   nullable shape; the dashboard unwraps at the boundary, so an unresolved signal arrives as `null` —
   the shape every rule already understood. The always-true `available` flags that used to sit inside
   `RecommendationsInput.slo` and `.alerts` are removed, because the envelope now owns availability.

7. **`buildQualityIntelligenceState` takes optional path overrides** defaulting to the repository
   paths, so a test can drive it from isolated temp directories. Zero-argument callers are unchanged.

### Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Keep `T \| null` and add a separate `signalErrors` map | Keeps two sources of truth for the same fact and leaves every consumer able to ignore the second one. The envelope makes "unresolved" unrepresentable as a value. |
| Make all seven signals gate `available` | One corrupt cluster index would remove policy, SLO, the gate and trend from view. Fail-closed should cost the broken signal, not the whole panel. |
| Treat an absent quarantine file as `unseeded` | Hides the flake card on any repo that never quarantines a test. Absence of an optional registry is a meaningful empty state, not missing evidence. |
| Change `validateStore()` to report corrupt JSON instead of throwing | Out of scope: the stores' fail-closed read behaviour is pinned by AF-001/METRICS-001 and INFRA-011. The dashboard now names the artifact from its own read, so it does not depend on `validateStore()` throwing. |
| Add a new catalog entry for the Phase 18.3 tests | Extends existing specs instead, so `npm run verify` and every recorded catalog count are untouched. |

### Rationale

- **The three states already had a rendering path.** `app.js` distinguished `!qi.available` (error
  banner) from `available` with no policy/SLO ("more execution history needed"). The defect was
  entirely server-side, so the client change is an unwrap rather than new UI.
- **Naming the artifact is the actionable part.** "cluster-index.json is corrupt or unreadable" tells
  an operator what to fix; `null` tells them nothing.
- **Determinism is preserved.** The envelope is pure and carries no clock or randomness, so identical
  evidence still produces a byte-identical payload.
- **No reader, store or engine changed.** This is a QI-assembly concern only, which is why the diff
  stays small and the blast radius is contained.

### Deliberate scope limits

- No new store, engine, dependency or catalog entry; no production execution, external service or AI.
- The four bare catches outside QI (HTTP 404, `decodeURIComponent`, best-effort `/tmp` writes) are
  routing and I/O concerns, not signals, and are unchanged.
- `v1.0.0` and tagged history are untouched.

**Verification:** NOT YET EXECUTED. The shell was unavailable throughout implementation (`echo` and
    `npm run typecheck` both timed out), so no command was run and no result is claimed. Phase 18.2's
    post-REC-001-fix typecheck is likewise still unverified.

---

## ADR-0041 — Phase 18.4: One Engine / One Truth (engine unification)

**Date:** 2026-10-04
**Status:** IMPLEMENTED (verification pending — see below)
**Amends:** ADR-0034-amend-1 (alert engine split), ADR-0035 (QI Signal contract), ADR-0040 (manifest ordering)

### Context

Phase 18.4 audited the QA Lab for duplicated or competing implementations of the same Quality
Intelligence / reporting truth. The audit found that the dashboard and CLI consumers had
independently reimplemented engine-owned math in several places, creating drift risk: two
definitions of "execution run", two catalog-report implementations that disagreed on `byStatus`
scope, a history rollup duplicated between `reporting/history.ts` and `dashboard/server.ts`, and
client-side verdict recomputation in `dashboard/web/app.js` that invented thresholds the engines
already owned.

### Decision

Establish exactly one authoritative deterministic engine for each QI/reporting computation.
Consumers (dashboard, CLI, exports) read/use that engine rather than reimplementing its logic.

**Slices implemented:**

| Slice | Engine | Consumers unified |
|---|---|---|
| S1 | `buildSloPointStatus()` in `reporting/slo.ts` | `dashboard/server.ts` SLO signal |
| S2 | `latestTwoExecutionRuns()` in `reporting/history.ts` | `dashboard/server.ts` QI assembly |
| S3 | `buildCatalogReport()` in `reporting/catalog-report.ts` | `dashboard/server.ts` + `scripts/catalog-report.ts` |
| S4 | `buildHistorySummary()` in `reporting/history.ts` | `dashboard/server.ts` history state |
| S5 | `assembleSloInput()` / `assembleFlakeInput()` | `scripts/slo-report.ts` + `scripts/flake-analytics.ts` |
| S6 | Render-only client (`latestRunVerdict()`, `trendSegmentTone()`) | `dashboard/web/app.js` |
| S7 | Authoritative QI types (`Recommendation`, `PerTestRisk`, `Anomaly`) | `dashboard/server.ts` type aliases |
| S8 | `loadAlertRules()` / `loadQuarantineRegistry()` / `getRunManifest()` | dashboard + 5 CLI scripts |

### Preserved invariants

- **Determinism:** all new engines are pure — no clock, no randomness, no locale-dependent ordering.
- **Fail-closed semantics:** `Signal<T>` envelope unchanged; required/advisory signal gating unchanged.
- **Payload shapes:** `/api/state`, `/api/quality-intelligence`, `/api/trend` schemas unchanged.
- **Thresholds:** SLO target (99%), error budget (1%), trend-policy thresholds, risk severity
  cut points (70/40) — all unchanged.
- **Catalog:** no new entries, no count changes, no ID changes.
- **v1.0.0 tag:** untouched.

### Intentional S3 `byStatus` correction

The dashboard counted `byStatus` over the **full catalog** (including retired); the CLI counted
live-only over four statuses. The pinned authority is the **full catalog** — a retired entry is
still a catalog entry, and a status table that silently drops a status is a lie by omission. The
CLI output now includes a `retired` row. With today's catalog (zero retired entries) all numbers
are unchanged.

### S8 missing-quarantine behavior

`loadQuarantineRegistry()` returns the empty registry for an absent file (F7 semantic: nothing
quarantined is healthy, computable state). The two CLIs (`slo-report`, `flake-analytics`) previously
crashed on a missing `quarantine.json`; they now proceed with the empty registry. The dashboard
behavior is unchanged (it already treated absent as empty). Corrupt files throw identically in all
consumers.

### S6 render-only client

`dashboard/web/app.js` no longer recomputes verdicts or thresholds. The latest-run verdict is
computed once in `latestRunVerdict()`; trend segment tones come from `trendSegmentTone()` keyed
on engine outcome fields (`green`, `timedOut`, `failed`, `interrupted`); the QI panel verdict
projects engine booleans (`failureGate.failed`, `rollbackReviewRequired`, `slo.met`); the error
budget bar reads the engine remainder directly; the heatmap tone keys on the worst engine
severity among member risks. Four intentional corrections where old output contradicted engine
truth: failing-with-passes runs rendered timeout-yellow (now failed-red); all-timed-out runs
rendered failed-red (now timeout-yellow); budget touched-but-below-50% rendered ok (now warn);
heatmap domains with a high-severity member but sub-70 average rendered medium (now high).

### ADR numbering collision

Two existing entries share the number ADR-0035: one for synthetic performance measurement (Phase 11,
line 1639) and one for the QI fail-closed signal contract (Phase 18.3, line 2448). This ADR uses
**ADR-0041**, the next genuinely unused number. The collision is documented here rather than
renumbering historical entries, which would break references in `phase-status.md` and test code.

### Verification

NOT YET EXECUTED. The shell was unavailable throughout implementation. `npm run typecheck` and
`git diff --check` were requested but could not be run. No verification result is claimed.

---

## ADR-0042 — Phase 19: Observatory Read-Only Service

**Date:** 2026-10-03
**Status:** APPROVED (not yet implemented)
**Amends:** ADR-0041 (Phase 18.4 engine unification)

### Context

Operators need a machine-readable window into the QA Lab's existing evidence without starting runs
or contacting external targets. The Phase 18.4 "One Engine / One Truth" work established single
authoritative engines for every QI/reporting computation. The observatory service projects those
engines' outputs as a read-only HTTP API.

### Decision

Add a read-only `/api/observatory` surface to the existing `dashboard/server.ts` HTTP framework.
The service is purely a projection layer — it reads existing artifacts and returns their contents
wrapped in the Phase 18.3 `Signal<T>` envelope. No new datastore, no writes, no external services,
no AI.

**Six GET endpoints:**

| Endpoint | Source module | Existing function |
|---|---|---|
| `/api/observatory/runs` | `reporting/history.ts` | `buildTrendState()`, `buildLatestState()` |
| `/api/observatory/catalog` | `reporting/catalog-report.ts` | `buildCatalogReport()` |
| `/api/observatory/metrics` | `reporting/metrics-alerts.ts` | `loadAlertRules()`, `evaluateAlertRules()` |
| `/api/observatory/baseline` | `reporting/slo.ts` | `buildSloPointStatus()` |
| `/api/observatory/quarantine` | `reporting/flake.ts` | `loadQuarantineRegistry()` |
| `/api/observatory/failure-clusters` | `reporting/failures.ts` + `reporting/failure-recurrence.ts` | `loadAllClusters()`, `buildFailureRecurrence()` |

### Preserved invariants

- **Read-only**: every endpoint reads from `artifacts/`, `reporting/metrics/`, `reporting/failures/`,
  `reporting/flake/`. No writes of any kind.
- **Fail-closed**: absent or corrupt artifacts return `available: false` with an `error` string,
  identical to the existing `/api/quality-intelligence` pattern.
- **Single source of truth**: the API never caches or duplicates data; each request reads the live
  artifact.
- **Existing API contracts unchanged**: `/api/state`, `/api/quality-intelligence`, `/api/trend`
  schemas are unchanged; the observatory surface is entirely additive.
- **v1.0.0 tag**: untouched.

### Dependencies on Phase 18 work

- **Phase 18.3 (F7)**: `Signal<T>` envelope (`ok`/`unseeded`/`failed`) is the response contract.
- **Phase 18.4 (S1–S8)**: all six endpoints delegate to the unified engines established in Phase 18.4.
  No endpoint reimplements any computation.

### Out of scope

- No new datastore, no write surface, no external targets, no AI/ML, no production execution.
- No modification to existing API contracts or frozen history.

### Verification (planned)

- `npm run typecheck` — PASS required
- `npm run verify` — PASS required
- `git diff --check` — PASS required
- New spec tests: `tests/smoke/OBS-001.spec.ts` (endpoint smoke), `OBS-002.spec.ts` (negative/absent
  artifacts), `OBS-003.spec.ts` (integration via `npm run dashboard` + curl)

---

## ADR-0043 — Phase 20: Observatory Dashboard Surface

**Date:** 2026-10-04
**Status:** APPROVED — IMPLEMENTED (Phase 20 complete; record below preserves the approval verbatim)
**Amends:** ADR-0042 (Phase 19 Observatory Read-Only Service)

### Context

Phase 19 (BUILD 1–3 COMPLETE) delivers six verified read-only `/api/observatory/*` endpoints
projecting existing QA Lab evidence through the Phase 18.4 engines under the Phase 18.3
`Signal<T>` envelope. The endpoints are machine-verified (OBS-001/002/003) but have no
operator-visible dashboard surface: `dashboard/web/` fetches only `/api/state`, `/api/readiness`,
`/api/trend`, `/api/quality-intelligence` and `/api/run/*`, and renders no observatory section.

### Decision

Add one read-only `#observatory` dashboard section projecting the existing six
`/api/observatory/*` endpoints (runs, catalog, metrics, baseline, quarantine, failure-clusters).

1. **The client is projection/render-only.** It fetches the existing endpoints and renders their
   `data` payloads as-is. No client-side recomputation of verdicts, thresholds, SLOs, risk, flake,
   or catalog math.
2. **Phase 18 `Signal<T>` three-state semantics are preserved:** `available` renders the table,
   `unseeded` renders a muted empty state, `failed` renders the artifact-naming error. No state is
   conflated.
3. **EN/FR copy only for new UI text.** Identifiers, run ids, commands and service-provided strings
   stay unchanged per ADR-0018.
4. **Additive only.** No new API endpoint, store, engine, dependency, external service, production
   execution, or Cohabit integration.

### Preserved invariants

- **Read-only:** GET only; no writes of any kind.
- **Existing API contracts unchanged:** `/api/state`, `/api/quality-intelligence`, `/api/trend`
  and all six `/api/observatory/*` schemas are unchanged.
- **v1.0.0 tag:** frozen and untouched.
- **Existing accepted RESP-002/VISUAL-002 failures:** untouched; no snapshot or baseline change.

### Contract test and verification gates (implemented)

- Spec: `tests/smoke/OBS-004.spec.ts` (`OBS-004` catalog entry, automated) — seeded/empty/corrupt
  matrix over HTTP asserting the rendered surface equals the endpoint JSON (equivalence oracle, no
  second implementation); `available`/`unseeded`/`failed` each render the correct node; override-refusal
  and read-only evidence-hash checks following the OBS-003 pattern; EN/FR key presence with identifier
  byte-identity. Existing `OBS-001/002/003`, `AI-001`, `RISK-001`, `REC-001` unchanged.
- Verification: OBS suite 45 passed; full suite 354 passed / 4 accepted visual divergences
  (pre-existing RESP-002/VISUAL-002, not regressions) / 0 timed out / 0 skipped / 0 policy violations;
  `npm run preflight` PASS; `git diff --check` PASS; `npm run audit:deps` 0 vulnerabilities.

### Out of scope

- No new endpoint, store, engine, threshold, policy, or catalog-math change.
- No snapshot/baseline update and no visual-test modification.
- No CI workflow, dependency, configuration, or production-execution change.
- No Cohabit integration and no external target.
