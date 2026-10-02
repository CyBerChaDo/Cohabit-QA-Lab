# Continuous integration

## Status

The pipeline is defined and every step runs locally via `npm run ci`. **It has now executed on a real
GitHub Actions runner** — run `35365221584` at commit `7e82ebd`, workflow
`.github/workflows/qa.yml`, job "verify and run the suite", on a GitHub-hosted `ubuntu-latest`
runner. The job ended **SUCCESS**: browser launch verification passed, the policy gate passed, and
the full suite passed, with exactly one artifact (`qa-run-metadata`) uploaded and no failure evidence.
The complete record is in "Verification record" below; what is and is not established is stated
there.

## The pipeline

`.github/workflows/qa.yml` composes the same scripts a developer runs locally, so local and CI
execution cannot drift:

| Step | Command | Purpose |
|---|---|---|
| 1 | `npm ci` | Lockfile-authoritative install |
| 2 | `npx playwright install --with-deps` | Browsers plus their system libraries |
| 3 | `npm run ci:static` | `typecheck` + catalog verification — fast, no browsers |
| 4 | `npm run probe:browsers` | Launch each browser, record verdicts, fail if one cannot start |
| 5 | `npm run preflight` | Policy gate and run banner |
| 6 | `npm run qa:all` | The full suite across every enabled project |

`npm run ci` runs steps 3–4 and the gate as one command; steps 1–2 are environment setup and step 6 is
kept separate so a failing test run is distinguishable from a failing precondition.

## Runner image

Both workflows pin their runner to a literal image rather than a floating label:

| Workflow | Job | `runs-on` |
|---|---|---|
| `.github/workflows/qa.yml` | `verify and run the suite` | **`ubuntu-24.04`** |
| `.github/workflows/visual-baselines.yml` | `capture linux visual baselines` | **`ubuntu-24.04`** |

The QA pipeline previously ran on `ubuntu-latest`. The image behind that label was measured on
the runner itself during Phase 14 Build 4.1 Step 0, and that measurement is the whole basis for
the pin:

| Fact | Value |
|---|---|
| Image label | **`ubuntu-24.04`** |
| Image version | **`20260920.314.1`** |
| Host | GitHub-hosted Linux x64 runner |

Pinning matters because "green on the CI runner" has to mean something repeatable: a floating
label can point at a different image between two runs of an unchanged repository, so a recorded
run would describe an environment the next run no longer has. The record of the first real run
below genuinely executed on `ubuntu-latest` and is left as observed. Nothing else changed with the
pin — same triggers, same steps, same artifacts, same least-privilege `contents: read` — and both
jobs name the same literal image, which is what makes a baseline captured by one directly
comparable with the suite that asserts against it in the other.

## Why CI needs no secrets

Phase 1 tests target the QA Lab's own placeholder server on `127.0.0.1:4173`, which Playwright starts
automatically via the `webServer` setting. This is the standalone default: there is no external URL,
no credential and no external dependency, so CI is green from its first run without any repository
secrets.

Pointing CI at a real external system is configuration, not restructuring. Under the standalone scope
(ADR-0021) that targeting is deferred, but the mechanism is unchanged and documented here so the
configuration surface stays honest:

| Repository setting | Effect when set |
|---|---|
| `TEST_ENVIRONMENT` (variable) | selects test / staging / beta / production |
| `COHABIT_BASE_URL` (variable) | overrides the base URL |
| `COHABIT_ALLOWED_HOSTS` (variable) | **mandatory** for every non-local environment (ADR-0006); missing or mismatched is a configuration error |
| `COHABIT_QA_RUN_SEED` (variable) | deterministic run seed for the synthetic dataset; unset/blank resolves to the documented default |

Unset values expand to an empty string in GitHub Actions, which `configuration/env.ts` treats as unset
rather than as an invalid value. Production additionally requires `COHABIT_PRODUCTION_ACK`, which is
deliberately not set here: a pipeline cannot target production by accident, and production runs are
restricted to the read-only health suite (`HEALTH-001..003`), today exercised only against the
placeholder origin via `npm run qa:health:prod-dry-run`.

## Why the browser matrix is here

ADR-0001 assigns Firefox and WebKit to the remote/CI host, because locally they would need 84 and 267
additional system packages on the development tablet. A Linux x64 runner supports all three natively.

Enablement is per host, in `configuration/projects.ts`:

| Host | Browsers | Profiles |
|---|---|---|
| `local` | chromium | desktop |
| `ci` | chromium, firefox, webkit | desktop |

The ADR's condition — a browser is enabled only where its launch verdict exists — is satisfied *by
this pipeline*. `probe:browsers` records verdicts for the current environment, and each run's
`globalSetup` compares the matrix against that report and aborts before launching anything if an
enabled browser cannot start. A browser problem in CI is therefore reported as one specific error
naming the browser and the remedy, not as a suite full of failures describing the runner.

**Consequence worth knowing:** because the `ci` host enables all three browsers, running
`CI=true npm run preflight` on the development tablet will fail — correctly. The variable asserts
"this is a CI runner", and this machine genuinely cannot start Firefox or WebKit. Use `--project` to
select a browser locally instead of setting `CI`.

## Artifact security

Uploads are explicitly scoped, and the exclusions are the important part:

| Artifact | Class | Uploaded? |
|---|---|---|
| `run-manifest.json` | A0/A1 | always |
| `artifacts/env/` (environment + launch reports) | A0/A1 | always |
| `artifacts/results/results.json` | A1 | always |
| `artifacts/test-results/` (screenshots, error context) | A2 | **only on failure** |
| `artifacts/.auth/` (storageState) | **A3** | **never** |
| traces, video, HAR | **A3** | never (policy-disabled outside disposable environments) |

`artifacts/.auth/` is excluded deliberately: a storage state file is credential-equivalent and must not
leave the runner. Traces, video and HAR are not produced at all under the configured policy, so there
is nothing to exclude.

Two things make that claim enforced rather than assumed. Captured console and network payload is
withheld where the policy forbids it, so a failure message cannot carry it into the uploaded run
manifest; and evidence Playwright writes regardless of the policy — the `error-context` DOM snapshot
attached to every failure — is removed at the end of a restricted run and named in the summary. In a
production run the failure-evidence upload step therefore finds nothing to upload, which is the
intended outcome, not a gap.

Retention is set to 14 days — a recorded decision for the standalone Lab (ADR-0022), re-reviewed at
the first run that targets a real external system-under-test or after 30 days of routine CI runs,
whichever occurs first. The repository is **private** (ADR-0022), so downloaded artifacts are legible
only to the operator and collaborators; A3-secret evidence (storageState, traces, HAR, video) is
never uploaded regardless of visibility.

## Verification record (first real run)

The first real GitHub Actions run is recorded. Reported result: **SUCCESS**.

| Fact | Value |
|---|---|
| Commit | `7e82ebd` |
| Run | GitHub Actions run `35365221584` |
| Workflow | `.github/workflows/qa.yml` |
| Job | "verify and run the suite" |
| Runner | GitHub-hosted **`ubuntu-latest`** (real CI execution host) |
| Result | **SUCCESS** — all steps green: browser launch verification, policy gate, full suite |
| Uploaded artifacts | exactly **one**: `qa-run-metadata` |
| Artifact contents (downloaded and verified) | `run-manifest.json`, `env/browser-launch-report.json`, `results/results.json` |
| Failure-evidence artifact | **none** — `qa-failure-evidence` was not produced on the green run |

The green run's single artifact confirms the intended **A0/A1 green-run confinement**: metadata
evidence (run manifest, environment + browser verdicts, JSON results) is uploaded, and no A2 failure
evidence and no A3 content (storageState, traces, video, HAR) is present on the upload path.

The GitHub Actions UI showed **one non-blocking Node.js 20 deprecation warning and one
`ubuntu-latest` migration notice** on this run; **neither caused a failure**.

What is and is not established:

- **Verified on the real runner:** the workflow executes successfully on `ubuntu-latest`;
  `playwright install --with-deps` provides what the browsers need on that image; all three enabled
  browsers (chromium, Firefox, WebKit) start there (verdict recorded in
  `env/browser-launch-report.json`); the full suite is green there.
- **Verified locally, not on the runner:** that `npm run ci` fails fast on a broken catalog, that
  the policy gate refuses an unrunnable browser, that the suite passes on the chromium project, and
  the *failure* modes of the fail-closed gates. The runner executed the **same gate code** and it
  was green; the failure-mode proofs themselves were not re-exercised on the runner.
- **Rollback if a browser fails in CI:** remove that project name from
  `ENABLED_PROJECT_NAMES_BY_HOST.ci` in `configuration/projects.ts`; the matrix, the banner and the
  guards update themselves. The failure message names the missing packages.

### Verification record · Build 4.2 — CI parallelism at `workers: 2`

The CI worker count was raised via the sanctioned CLI override. Two independent parallel
runs on commit `0b9e1d6` and the serial baseline on `43d441a` establish that the override
changes nothing observable.

| Run | ID | Commit | Result |
|---|---|---|---|
| Serial baseline (R2) | `36380511181` | `43d441a` | green |
| Parallel A | `36384075174` | `0b9e1d6` | 687/687 passed, 0 failed, 0 timed out, 0 skipped, 0 interrupted, 0 flaky |
| Parallel B | `36384612149` | `0b9e1d6` | same as A |

| Check | Result |
|---|---|
| Worker indices | Both runs used workers 0–9 (≥2 distinct indices — parallelism is real) |
| Policy violations | 0 in both runs |
| Artifacts uploaded | Exactly one `qa-run-metadata` per run; no `qa-failure-evidence` |
| Projection comparison (A vs B) | **Identical**, including record order |
| Projection comparison (R2 vs A) | **Identical** |
| `qa:compare-manifests` | Both comparisons reported no defects |

The serial baseline (`36380511181` on `43d441a`) and Parallel A have the same committed
code except for the one-line workflow override, and the catalog and every spec are unchanged
by this build, so `gitCommit` is outside `runProjection` and the comparison is sound.

### Verification record · Build 15.1 — Touch Target QA

Build 15.1 adds three interactive-target detection checks (`A11Y-016`, `A11Y-017`, `A11Y-018`)
and extends `RESP-003` with an overlap assertion.

| Check | Result |
|---|---|
| Catalog | 74 total / 63 automated / 11 non-automated |
| New spec files | 3 (`A11Y-016.spec.ts`, `A11Y-017.spec.ts`, `A11Y-018.spec.ts`) |
| Defect plants | Added to `test-data/pages/a11y-advanced-defective.html` |
| New helper functions | `findOverlappingTargets()`, `inspectPointerEventsHazards()`, `findCoveredControls()` |
| RESP-003 extension | Overlap assertion on healthy and defective pages |
| Dependencies | None added |
| `playwright.config.ts` / worker count / CI | Unchanged |
| `touch-action` | Deferred per design |

Verification record (executed locally, Phase 15.1 closeout):

| Check | Result |
|---|---|
| A11Y-016 | PASS |
| A11Y-017 | PASS |
| A11Y-018 | PASS |
| RESP-003 | PASS 7/7 |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 247 passed, 4 failed |

The 4 full-suite failures are the known pre-existing Chromium visual-baseline
mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`,
`VISUAL-002 echo-submitted`). They are environment/baseline divergence, not
Phase 15.1 regressions: the current local screenshot is byte-for-byte identical
to the pre-`43d441a` baseline. Local Chromium captures are not a substitute for
the CI-generated `*-linux` baselines committed at `43d441a` (see "Visual
baseline capture" below). Visual snapshots were deliberately not updated and
visual tests were not changed to hide these failures.

### Verification record · Build 15.2 — API Surface QA

Build 15.2 adds a deterministic read-only JSON API surface to the local
placeholder server and two automated catalog entries (`API-002`, `API-003`)
exercising it with Playwright's built-in `request` fixture.

| Check | Result |
|---|---|
| Catalog | 76 total / 65 automated / 11 non-automated |
| New spec files | 2 (`API-002.spec.ts`, `API-003.spec.ts`) |
| Server routes | `GET /api/health`, `GET /api/echo?msg=...`, JSON 404 for unknown `/api/*`, JSON 405 for non-GET, JSON 400 for invalid `/api/echo` input (`scripts/serve-local-placeholder.ts`, `/api/*`-prefixed only) |
| New helper | `helpers/api-contract.ts` (dependency-free: status, JSON content-type, shape/envelope assertions) |
| Dependencies | None added |
| `package.json` / `playwright.config.ts` / CI workflows / snapshots | Unchanged |
| API-001 | Remains blocked — the real Cohabit API schema/auth contract is still unavailable |

Verification record (executed locally, Phase 15.2 closeout):

| Check | Result |
|---|---|
| API-002 | PASS |
| API-003 | PASS |
| Targeted API run (`--grep '@API-002\|@API-003'`) | 2 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` (Playwright runner) | 249 passed, 4 failed |
| Full `npm run qa:all` (manifest summary) | 248 passed, 4 failed |

The runner tally and the manifest summary differ by one passed test; both
counts are recorded as observed rather than reconciled silently. The 4
failures in both counts are the already-known Chromium visual-baseline
mismatches (`RESP-002`, `VISUAL-002 default`, `VISUAL-002 details-expanded`,
`VISUAL-002 echo-submitted`) — environment/baseline divergence against the
CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.2
regressions. Snapshots were not updated and visual tests were not modified.
Firefox/WebKit remain CI-only per ADR-0001.

Deliberate scope limits: no auth/authz contract, no state-changing API tests
(GET-only, read-only, side-effect-free), and no OpenAPI, pagination,
rate-limit, fuzzing, or load testing.

### Verification record · Build 15.3 — Form Error Association + Frame Naming

Build 15.3 adds two deterministic collector kinds to `helpers/a11y-advanced.ts`
(`input-without-error-association`, `frame-without-accessible-name`) with
planted furniture on `a11y-advanced-defective.html` and two automated catalog
entries (`A11Y-019`, `A11Y-020`).

| Check | Result |
|---|---|
| Catalog | 78 total / 67 automated / 11 non-automated |
| New spec files | 2 (`A11Y-019.spec.ts`, `A11Y-020.spec.ts`) |
| Furniture | Missing/dangling/empty-description plants, wired positive control, required-but-valid negative control; untitled iframe plus titled positive control |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.3 closeout):

| Check | Result |
|---|---|
| A11Y-019 | PASS |
| A11Y-020 | PASS |
| Targeted run (`--grep '@A11Y-019\|@A11Y-020'`) | 2 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` (Playwright runner) | 251 passed, 4 failed |
| Full `npm run qa:all` (run manifest) | 250 passed, 4 failed |
| Setup task | 1 passed |

The runner tally and the manifest summary differ by one passed test; both
counts are recorded as observed rather than reconciled silently. The 4
failures in both counts are exactly the already-known Chromium
visual-baseline divergences (`RESP-002`, `VISUAL-002 default`,
`VISUAL-002 details-expanded`, `VISUAL-002 echo-submitted`) —
environment/baseline divergence against the CI-generated `*-linux` baselines
committed at `43d441a`, not Phase 15.3 regressions. Snapshots were not
updated and visual tests were not modified to hide these failures.
Firefox/WebKit remain CI-only per ADR-0001.

Deliberate scope limits: error association structure only, no
validation-message text assertions, no live validation timing, no `aria-live`
announcement testing, no axe-core, and iframe naming only.

### Verification record · Build 15.4 — Selection-State Consistency

Build 15.4 adds a deterministic selection-state check
(`checkSelectionStateConsistency`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-021`).

| Check | Result |
|---|---|
| Catalog | 79 total / 68 automated / 11 non-automated; 68 spec files |
| New spec files | 1 (`A11Y-021.spec.ts`) |
| Furniture | Selected tabs with hidden/dangling panels, conflicting native checkbox, mixed switch, correct positive controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.4 closeout):

| Check | Result |
|---|---|
| A11Y-021 | PASS |
| Targeted run (`--grep '@A11Y-021'`) | 1 passed, 0 failed, 0 timed out, 0 skipped, 0 flaky; 0 policy violations |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 79 entries (68 automated, 11 not automated), 68 spec files |
| `npm run preflight` | PASS — 68 planned tests, 79 non-retired catalog entries, 68 read-only, 0 mutating, 0 destructive |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS — no output |
| Full `npm run qa:all` (Playwright runner) | 252 passed, 4 failed |
| Full `npm run qa:all` (run manifest) | 251 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky |
| Setup tasks | 1/1 |
| Policy violations | 0 |
| Failure evidence | 4/4 |

Findings: `#tab-hidden-panel`, `#tab-dangling`, `#settings-tablist`,
`#notify-box`, `#alerts-switch`; silent: `#tab-profile`, `#terms-box`,
`#sound-switch`, healthy placeholder `/`.

The runner tally and the manifest summary differ by one passed test; both
counts are recorded as observed rather than reconciled silently. The 4
failures in both counts are exactly the already-known Chromium
visual-baseline divergences (`RESP-002` canonical placeholder visual
snapshot, `VISUAL-002 default`, `VISUAL-002 details-expanded`,
`VISUAL-002 echo-submitted`) — environment/baseline divergence against the
CI-generated `*-linux` baselines committed at `43d441a`, not Phase 15.4
regressions. Snapshots were not updated and visual tests were not modified
to hide these failures. Firefox/WebKit remain CI-only per ADR-0001.

Deliberate scope limits: local-only read-only DOM inspection,
`productionSafe: false`, no navigation/state mutation/events/form
submission, no keyboard/focus behavior, no `aria-pressed`/`aria-current`/
listbox/menu/activedescendant, no `aria-live`, dialog, axe-core,
touch-action, API auth/pagination, or Cohabit-blocked coverage.

### Verification record · Build 15.5 — Error-Message Association

Build 15.5 adds one deterministic collector kind
(`input-without-error-message`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-022`). Controls without `aria-errormessage` are A11Y-019 territory, so
the two kinds never double-report.

| Check | Result |
|---|---|
| Catalog | 80 total / 69 automated / 11 non-automated; 69 spec files |
| New spec files | 1 (`A11Y-022.spec.ts`) |
| Furniture | Dangling and empty `aria-errormessage` plants, wired and absent-attribute silent controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.5 closeout):

| Check | Result |
|---|---|
| A11Y-022 targeted test | 1 passed |
| A11Y-019 regression targeted test | 1 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 80 entries, 69 automated, 11 non-automated, 69 spec files |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 257 tests, 253 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4 |

The 4 failures are the existing known Chromium visual-baseline divergences
only (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715 pixels,
`VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002 echo-submitted`
— 13,342 pixels) — known divergences against the CI/Linux baselines
committed in `43d441a`, not Phase 15.5 regressions. No snapshots were
updated. Firefox/WebKit remain CI-only per ADR-0001. Local placeholder URL
remains `127.0.0.1:4173`. Scope remains local/read-only for A11Y-022 with
`productionSafe: false` and no new dependencies/services.

### Verification record · Build 15.6 — Current-Item Consistency

Build 15.6 adds one deterministic collector kind
(`current-item-inconsistent`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-023`). Token validation applies everywhere; uniqueness applies per
`nav`, `ol`, or `role="navigation"` set.

| Check | Result |
|---|---|
| Catalog | 81 total / 70 automated / 11 non-automated; 70 spec files |
| New spec files | 1 (`A11Y-023.spec.ts`) |
| Furniture | Doubly-marked breadcrumb, invalid token plant, correct nav and false-valued silent controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.6 closeout):

| Check | Result |
|---|---|
| A11Y-023 targeted test | 1 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 81 entries, 70 automated, 11 not automated, 70 spec files |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 258 tests, 254 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4 |

No new failures attributable to A11Y-023. The 4 failures are exactly the
known visual-baseline divergences (`RESP-002` — 12,715 pixels,
`VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` —
13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — pre-existing
divergences against the CI/Linux baselines committed in `43d441a`, not
Phase 15.6 regressions. No snapshots updated. No dependencies or services
added. Firefox/WebKit remain CI-only under ADR-0001. Local target remains
placeholder `http://127.0.0.1:4173`. A11Y-023 is local-only, read-only,
`productionSafe: false`, `expectedSideEffects: none`.

### Verification record · Build 15.7 — Required-State Agreement

Build 15.7 adds one deterministic collector kind
(`required-state-mismatch`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-024`). Only controls with BOTH native `required` and `aria-required`
present are compared; `aria-required` must equal exactly `"true"`.

| Check | Result |
|---|---|
| Catalog | 82 total / 71 automated / 11 non-automated; 71 spec files |
| New spec files | 1 (`A11Y-024.spec.ts`) |
| Furniture | Contradicted required plant, agreed/aria-only/native-only silent controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.7 closeout):

| Check | Result |
|---|---|
| A11Y-024 targeted test | 1 passed |
| A11Y-019 regression targeted test | 1 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 82 entries, 71 automated, 11 not automated, 71 spec files |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 259 tests, 255 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4 |

No new A11Y-024-related failures. The 4 failures are the existing known
Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels,
`VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` —
13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — known
divergences against the CI/Linux baselines committed in `43d441a`, not
Phase 15.7 regressions. No snapshots updated. No dependencies/services/
config/CI changes. Firefox/WebKit remain CI-only under ADR-0001. Local
placeholder remains `http://127.0.0.1:4173`. A11Y-024 is local-only,
read-only, `productionSafe: false`, `expectedSideEffects: none`.

### Verification record · Build 15.8 — Disabled-State Agreement

Build 15.8 adds one deterministic collector kind
(`disabled-state-mismatch`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-025`). Only controls with BOTH native `disabled` and `aria-disabled`
present are compared; `aria-disabled` must equal exactly `"true"`.
A11Y-018 covered-control exclusions are unchanged.

| Check | Result |
|---|---|
| Catalog | 83 total / 72 automated / 11 non-automated; 72 spec files |
| New spec files | 1 (`A11Y-025.spec.ts`) |
| Furniture | Contradicted disabled plant, agreed/aria-only/natively-disabled silent controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | Unchanged by this record |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.8 closeout):

| Check | Result |
|---|---|
| A11Y-025 targeted test | 1 passed |
| A11Y-018 regression targeted test | 1 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 83 entries, 72 automated, 11 not automated, 72 spec files |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 260 tests, 256 passed, 4 failed, 0 timed out, 0 skipped, flaky 0, policy violations 0, failure evidence 4/4 |

No new A11Y-025-related failures. The 4 failures are the existing known
Chromium visual-baseline divergences only (`RESP-002` — 12,715 pixels,
`VISUAL-002 default` — 12,715 pixels, `VISUAL-002 details-expanded` —
13,786 pixels, `VISUAL-002 echo-submitted` — 13,342 pixels) — established
baseline/environment divergences against the CI/Linux baselines committed
in `43d441a`, not Phase 15.8 regressions. No snapshots updated. No
dependencies/services/config/CI changes. Firefox/WebKit remain CI-only
under ADR-0001. Local placeholder remains `http://127.0.0.1:4173`.
A11Y-025 is local-only, read-only, `productionSafe: false`,
`expectedSideEffects: none`.

### Verification record · Build 15.9 — Autocomplete Token Validity

Build 15.9 adds one deterministic collector kind
(`autocomplete-token-invalid`) to `helpers/a11y-advanced.ts` with planted
furniture on `a11y-advanced-defective.html` and one automated catalog entry
(`A11Y-026`). The WHATWG grammar is a pure validator applied in Node to
browser-gathered values: `on`/`off` standalone; otherwise optional
`section-*`, optional `shipping`/`billing`, exactly one field token, and
credential-scoped trailing `webauthn`. Presence is never required and
purpose-correctness is never judged.

| Check | Result |
|---|---|
| Catalog | 84 total / 73 automated / 11 non-automated; 73 spec files |
| New spec files | 1 (`A11Y-026.spec.ts`, page test plus in-memory grammar pins) |
| Furniture | Misspelled and empty `autocomplete` plants, valid and sectioned-token silent controls |
| Dependencies | None added |
| Implementation / tests / fixtures / snapshots / `package.json` / Playwright config / CI workflows | No additional implementation/config/CI changes were introduced by this documentation closeout; Phase 15.9 implementation changes are recorded above |
| API-001 and all other manual/blocked entries | Unchanged |

Verification record (executed locally, Phase 15.9 closeout):

| Check | Result |
|---|---|
| A11Y-026 targeted test | 2 passed |
| A11Y-019/022/024/025 regression targeted tests | 4 passed |
| `npm run typecheck` | PASS |
| `npm run verify` | PASS — 84 entries, 73 automated, 11 not automated, 73 spec files |
| `npm run preflight` | PASS |
| `npm run audit:deps` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |
| Full `npm run qa:all` | 257 passed, 4 failed, 0 timed out, 0 skipped, 0 flaky, 0 policy violations, failure evidence 4/4 |

The 4 failures are the pre-existing local-vs-CI Linux visual baseline
divergences (`RESP-002` — 12,715 pixels, `VISUAL-002 default` — 12,715
pixels, `VISUAL-002 details-expanded` — 13,786 pixels, `VISUAL-002
echo-submitted` — 13,342 pixels); snapshots were not changed.
Firefox/WebKit remain CI-only under ADR-0001. A11Y-026 is local-only,
read-only, `productionSafe: false`, `expectedSideEffects: none`, with no
events/navigation/state/auth/dependencies.

## Browser download caching

The Playwright browser payload (`~/.cache/ms-playwright`) is now cached on the
runner, keyed on the lockfile (`package-lock.json`) so a Playwright upgrade
naturally misses and re-downloads. `playwright install --with-deps` validates the
restored browsers and re-downloads anything it cannot use, and the `probe:browsers`
step still runs after install and fails-closed if an enabled browser cannot start —
so caching cannot silently mask a missing browser. The worker count is **not** a
Playwright default: `playwright.config.ts` pins it explicitly at `workers: 1` (with
`fullyParallel: true`, so *within-worker* parallelism is on) alongside explicit
`actionTimeout` / `navigationTimeout` / `testTimeout` values. CI raises the count via a
CLI override in `.github/workflows/qa.yml` (`npm run qa:all -- --workers=2`); the
config and no environment variable are touched. Build 3 proved the code can take that
change; Build 4.2 inherits that proof and adds the two independent CI runs recorded in
ADR-0040. See [Parallel safety and the `--workers=2` proof](#parallel-safety-and-the---workers2-proof)
for what has and has not been proven.

## Metrics store + alerting hooks (capability Z)

Each verified run is recorded immutably in a local, self-hosted metrics store
(`reporting/metrics/`), keyed by run id. The store is schema-pinned (schemaVersion 1),
append-only, and index-consistent; duplicate run ids are refused and corruption fails
closed. `npm run metrics:record` builds each record from the on-disk run manifest and
browser launch report (`artifacts/run-manifest.json`, `artifacts/env/browser-launch-report.json`) — every value is sourced from preserved evidence; fields that are not locally verifiable are left empty so they can be populated from the real CI artifact later — nothing is fabricated.
`npm run metrics:alerts` delegates the decision logic to the pure alert engine
`reporting/metrics-alerts.ts` (no file, environment or wall-clock access), which evaluates the
registered rules (`reporting/metrics/rules.json`) against the latest record and decides the gate;
the CLI adds the committed-at timestamp, writes alert artifacts to `reporting/metrics/alerts/` and
exits 0/1.
Alerting is provider-agnostic and local-only by default; `METRICS_ALERT_FAIL_ON_CRITICAL=1`
is opt-in for operators who want gating in their own pipeline. `npm run ci:metrics`
composes record and evaluate. The metrics store is separate from `npm run ci` and does
not gate the already-complete Phase 4 baseline.

The capability is smoke-pinned by `METRICS-001` (`tests/smoke/METRICS-001.spec.ts`),
which asserts the schema pin, append-only immutability, index/record consistency, and
the catalog binding. Phase 10 adds `METRICS-002` (`tests/smoke/METRICS-002.spec.ts`, ADR-0034),
which pins the alert decision itself — schema normalization, deep field resolution, all six
comparison operators in both directions, the three production rule shapes and the exit-code
matrix — entirely in memory, so a refactor that changes alert semantics fails CI before it
can reach the store or the dashboard. The store is seeded with the canonical frozen Phase 4 run skeleton
(run `35372685579`, commit `5a5451a`, CI status `passed`, 98 passed / 0 failed, all three
browsers launching on the runner). **BUILD 2 is complete** (commit `f8c713d`, GitHub Actions
run `35392679944`, SUCCESS): `npm run ci:static`, `npm run metrics:record`,
`npm run metrics:alerts` (no alerts fired on the clean run), `npm run qa:all`
(104 passed, 0 failed, 0 timed out, 0 skipped, 0 policy violations), `npm run preflight`,
and `git diff --check` all passed.

## Failure clustering (capability AF)

The failure clustering system provides deterministic grouping of failed test executions
by exact normalized failure signature. Clustering uses `(catalogId, failureClass,
normalizedSignature)` as the clustering key — exact-signature matching only, with no
partial or fuzzy grouping. Every cluster describes similarity of normalized evidence only;
never root cause or causal relationship.

- **Input:** `artifacts/run-manifest.json` (current run) and all valid `artifacts/history/*.manifest.json` (historical), processed in ascending runId order. `artifacts/results/results.json` is not read.
- **Storage:** immutable per-run observations in `reporting/failures/records/<run-id>.json`; derived `reporting/failures/cluster-index.json`. Prior records are never mutated.
- **Normalization:** absolute paths → `<file>`, line/column numbers → `<line>`, hex/UUIDs/timestamps → placeholders, environment ports/IPs → placeholders, lowercase, max 200 characters. Fail-closed on malformed input.
- **Command:** `npm run failures:cluster` reads the manifests, clusters failures, and writes immutable run records.
- **BUILD 3 is complete and verified.** The remaining standalone enrichment builds and the Phase 8
  recurrence work are **complete** and recorded in `documentation/phase-status.md`: BUILD 4 flake-rate
  analytics + quarantine (AG, GitHub Actions run `35405892257`), BUILD 5 SLO / observed
  defect-density analytics (AH, run `35408665229`), BUILD 6 trend threshold / rollback-review policy
  (AI, run `35463894172`), and BUILD 8.1 cross-run failure recurrence (AF-002, ADR-0032) — a
  deterministic NEW / RECURRING / RECOVERED report derived from the immutable per-run cluster records
  (`reporting/failure-recurrence.ts`, `npm run failures:recurrence`, EN/FR QI subsection), verified on
  baseline `135b8fe` (`qa:all` 172/172, 0 failed, 0 skipped). `failures:cluster` stays on-demand,
  deterministic and outside `npm run ci`.


### BUILD 3 close-out evidence

- Candidate commit: `d4eff89` (`Add deterministic failure clustering`)
- GitHub Actions run: `35398793006` — SUCCESS / green
- `npm run ci:static`: PASS
- `npm run failures:cluster`: PASS
- `npm run qa:all`: PASS — 110 passed, 0 failed, 0 timed out, 0 skipped
- `npm run preflight`: PASS
- `git diff --check`: PASS
- Working tree was clean at the candidate commit

## Visual regression snapshots (Phase 9)

Reference snapshots for visual regression testing (`tests/smoke/VISUAL-002.spec.ts`,
`tests/smoke/RESP-002.spec.ts`) live under `tests/**/*-snapshots/` and are committed after
operator review (ADR-0033). The verify-catalog guard (`npm run verify`) fails if any tracked
PNG exists outside that directory, enforcing the boundary between committed reference
captures (A1) and runtime mismatch evidence (gitignored A1). Use `npm run visual:update` to
regenerate snapshots after intentional visual changes. The visual preparation helper freezes
animations/transitions and hides the caret before each capture to ensure determinism.

## Visual baseline capture (dispatch-only)

`.github/workflows/visual-baselines.yml` exists for one reason: the Firefox and WebKit
`*-linux` reference snapshots are committed for `VISUAL-002` / `RESP-002` at commit
`43d441a` (gate **R1**, `documentation/phase-status.md`), and Playwright names a snapshot
by project **and** platform, so a local chromium capture is not a substitute. This workflow
is the evidence path for R1.

It runs on the same pinned `ubuntu-24.04` image as the QA pipeline, with
`permissions: contents: read`, and its only trigger is `workflow_dispatch` — **not** `push`,
**not** `pull_request`. Capturing baselines rewrites reference images, and the reference set is
an operator decision (ADR-0033), so a baseline is reviewed and committed deliberately and can
never arrive as a side effect of a commit landing.

| Step | Command | Purpose |
|---|---|---|
| 1 | `npm ci` | Lockfile-authoritative install |
| 2 | `npx playwright install --with-deps` | All three engines plus their system libraries |
| 3 | `npm run probe:browsers` | Fail closed unless every enabled engine launches here |
| 4 | `npm run preflight` | Policy gate and run banner |
| 5 | `npm run visual:update` | `--update-snapshots --grep @visual`: regenerate the reference PNGs |
| 6 | `git status --short` | The capture's receipt — exactly which files this run produced |
| 7 | upload `tests/smoke/*-snapshots/**` | Artifact `visual-baselines`, 14-day retention (ADR-0022) |

`ci:static` is deliberately **not** repeated: the job changes no source, and `qa.yml` runs
typecheck, catalog verification and the dependency audit on the same commit. There is no browser
cache step either — a capture is an operator-triggered run, not a per-commit pipeline, so the
download is paid once per invocation rather than avoided.

### Operator procedure

1. Run the **Visual baselines** workflow from the Actions tab. It is the only trigger, so it
   cannot be triggered by a push.
2. Read the `git status --short` step output **first**. That listing is the diff: the artifact
   contains the whole `*-snapshots/` tree, so the committed chromium PNGs are in it too, and the
   status output is what separates what this run produced.
3. Download the `visual-baselines` artifact.
4. **Review every new PNG before committing it.** A baseline is what every later run is compared
   against, so a capture of a broken or half-rendered page silently becomes a green result
   forever.
5. Copy the new PNGs into `tests/smoke/*-snapshots/` under their exact filenames — the project
   and platform are part of the name and are what selects the right baseline at comparison time.
6. `npm run verify` (the snapshot-confinement guard requires every committed PNG to live under
   `tests/**/*-snapshots/`) and then `npm run qa:all`.
7. Commit the reviewed PNGs, with the review note.

The workflow never commits and never pushes; the copy and the commit in steps 5 and 7 are the
only points at which tracked repository content changes, and a human performs both. No
`snapshotSuffix` is involved or needed: Playwright 1.63.0 does not support one, and it does not
need one — the project name and the platform are already appended to the generated filename, as
the committed `*-linux.png` reference PNGs (now covering chromium, Firefox and WebKit) show.

## Parallel safety and the `--workers=2` proof

The suite ships at `workers: 1` and **ADR-0040 keeps it there for now**. This section records
what is already proven, what is deliberately not, and the single command that produces the
evidence.

### What is proven

- **Deterministic manifest ordering (INFRA-018).** The reporter collects records in
  `onTestEnd` order — completion order, which is a race the moment a second worker exists.
  `reporting/manifest.ts` now serializes `tests` in canonical *identity* order (project, file,
  title, retry, …), compared by code unit rather than locale, so the manifest is a pure function
  of the record **set**. This matters beyond tidiness: failure clustering takes a cluster's
  first-encountered observation as its representative and emits clusters in that order, and the
  defect export appends evidence in manifest order, so both inherited the race.
- **The proof command.** `npm run qa:parallel-check` runs the existing local chromium-only
  matrix twice with Playwright's own `--workers=2` CLI override and checks, per run and across
  runs: distinct run ids each indexed exactly once; schema, completeness, coverage
  reconciliation, greenness and chromium-only output; per-test evidence containment and
  non-sharing; history validity, append-onlyness, and no dangling/malformed/orphan records; and
  byte-identical stable projections **including record order**.

  The override is the CLI flag on purpose — not config, not an env var — so no worker-count
  claim can be satisfied by some other mechanism, and `playwright.config.ts` is neither read
  for a worker policy nor modified.

### What is deliberately not proven

- **CI now runs at `workers: 2`.** The override is a CLI flag in the CI workflow step;
  `playwright.config.ts` stays at `workers: 1` so a local run is unaffected. Build 3's
  local, chromium-only proof established that the code can take the change; Build 4.2
  adds the two independent CI runs (serial baseline run `36380511181` on commit `43d441a`,
  plus two parallel runs on commit `0b9e1d6`) that establish it holds at the CI matrix,
  including Firefox and WebKit. See the gate table in `documentation/phase-status.md`.
- **The three-browser matrix.** `CI=true` selects the `ci` host, which enables Firefox and
  WebKit. Those engines now have committed `*-linux` visual baselines (R1 met at commit
  `43d441a`). The local proof still **refuses to run under `CI`** by design — it is a local
  tool that cannot launch Firefox or WebKit on the authoring machine — so Build 4.2
  established the three-browser parallel execution on the pinned CI runner instead.
- **`--project`- or `--grep`-restricted runs.** The proof deliberately accepts **no arguments at
  all**: `findRunCoverageDefect` correctly reports a coverage gap for a restricted run, so a
  filtered proof would report a permanent, meaningless gap. Debugging one test is `npm run qa:smoke`;
  a gate with exactly one honest invocation is worth more than one with convenient wrong ones.

### Side effects and cleanup

The reporter is the single sanctioned history writer and appends one entry per run, so the proof
adds **exactly two gitignored entries** under `artifacts/history/`, plus copies of both manifests
under `artifacts/parallel-integrity/`. The script prints the exact filenames and does not delete
them — removing recorded evidence is an explicit, operator-run `rm`. It never invokes
`ci:metrics`, `metrics:record` or `failures:cluster`, so the committed metrics and failure stores
are untouched, and it reaches the history store only through `historyStoreForMaintenance()`, the
surface typed without a writer.

A check that cannot be evaluated on a green run (a passing test retains no evidence) is reported
as `vacuous`, never as a pass. A proof that claimed a pass it did not earn would be worse than no
proof at all.
