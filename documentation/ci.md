# Continuous integration

## Status

The pipeline is defined and every step runs locally via `npm run ci`. **It has not yet executed on a
runner**: this repository has no remote configured, so no GitHub Actions run exists. The first CI run
is therefore itself a verification step — treat it as unproven until it is green. See
"Unverified claims" below for exactly what is and is not established.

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

## Unverified claims

Stated plainly, because a CI file that has never run is a design, not a result:

- **Not verified:** that the workflow executes successfully on `ubuntu-latest`; that
  `playwright install --with-deps` provides everything WebKit needs on that image; that all three
  browsers start there.
- **Verified locally:** every command the workflow invokes, that `npm run ci` fails fast on a broken
  catalog, that the policy gate refuses an unrunnable browser, and that the suite passes on the
  chromium project.
- **Rollback if a browser fails in CI:** remove that project name from
  `ENABLED_PROJECT_NAMES_BY_HOST.ci` in `configuration/projects.ts`; the matrix, the banner and the
  guards update themselves. The failure message names the missing packages.

## Suggested next step after the first green run

Cache the Playwright browser download (`~/.cache/ms-playwright`, keyed on the Playwright version) to
cut several minutes of download per run. It was not added now because the pipeline has not yet run and
optimising an unmeasured pipeline is guesswork — the same reason `workers` and timeouts are still at
their defaults.
