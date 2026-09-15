# Authentication and session reuse

## Status

| Aspect | State |
|---|---|
| Storage-state plumbing (setup project, file location, deliberate reuse, scoping) | **built and verified** on harness-owned placeholder state |
| Cohabit sign-in flow | **not implemented** — the flow has never been supplied |
| No-fake-auth contract (`createRealSession` throws; non-local gate cannot be unlocked by the opt-in flag) | **pinned by `INFRA-009`** and enforced in `configuration/auth.ts` + `helpers/cohabit/auth-adapter.ts` |
| Role model | **unknown** — no role-boundary tests have been written |
| Storage state in production | **forbidden** by policy |

## Why the plumbing exists before the login does

Cohabit's sign-in has not been supplied: not its URL, not whether it is a page, modal or third-party
redirect, not how test accounts are provisioned, not its role model, and not how it handles bot
protection or MFA. Writing any of that from assumption would fabricate a contract, and the project
rule is that Cohabit behaviour is never invented.

What *can* be built honestly is the mechanism around a login, and that mechanism is real work: a setup
project that runs before its dependents, a state file that only opt-in projects load, and proof that
projects which do not opt in remain isolated. That is all verified — against the repository's own
placeholder page, which is openly labelled as harness furniture rather than passed off as Cohabit.

## What is built

### 1. A setup project that produces session state

`tests/setup/auth.setup.ts` runs as the `auth-setup` project. For `local` it calls
`createPlaceholderSession()`, which writes a cookie and a storage marker, then saves
`context.storageState()` to `artifacts/.auth/<environment>.storageState.json`.

Setup tasks are not coverage. Their test IDs do not exist in the catalog, and the run manifest records
them with `kind: 'setup'` and reports them separately (`setup tasks (not coverage)`).

### 2. Reuse that is deliberate, never ambient

Only the authenticated variant — `chromium-desktop-authenticated` — declares `auth-setup` as a
dependency and loads the storage state. The plain matrix projects explicitly `testIgnore`
`tests/auth-reuse/`, so ordinary tests keep pristine contexts.

This pairing is asserted by two tests, which is what makes the guarantee checkable rather than
aspirational:

| Test | Project | Asserts |
|---|---|---|
| `INFRA-005` | authenticated variant | the session cookie and marker from the setup project **are** present, with their exact original values |
| `INFRA-001` | plain `chromium-desktop` | the same session cookie and marker are **absent** |

If auth reuse ever leaked into the default projects, `INFRA-001` fails. Isolation is preserved by
construction, and the construction is tested.

### 3. A single place for the real thing

`helpers/cohabit/auth-adapter.ts` is the only file that knows how Cohabit authenticates.
`REAL_LOGIN_IMPLEMENTED` (default `false`) is the single declaration that a real flow exists, and
`createRealSession()` throws `AuthNotImplementedError` and lists precisely what must be supplied. It
deliberately does not return a stub: a fake session that silently "succeeds" would let the suite report
green while authenticating nothing.

`configuration/auth.ts` turns that declaration into a gate. `local` keeps placeholder session reuse
unconditionally; every other environment is only offered reuse once the implementation exists **and**
the operator opted in via `COHABIT_AUTH_REUSE=true`. The flag alone can never unlock anything, and an
invalid flag value is rejected with a warning rather than counted.

When the real flow arrives, the change is confined to the adapter: implement `createRealSession()` and
set the flag to true. `INFRA-009` and the `loadConfig` warnings keep the contract honest on both sides
of that change.

## What is missing before real authentication can run

- the sign-in URL, and whether sign-in is a page, a modal, or a redirect to a third party;
- the mechanism: password form, magic link, OAuth provider, or an API token exchange;
- how synthetic test accounts are provisioned — sign-up flow, seed script, or admin endpoint;
- the role model, so role-boundary tests use real roles rather than invented ones;
- how the environment handles bot protection, captcha or MFA during automated login;
- whether a documented test-mode bypass exists, and its scope.

Implemented as a checklist in `REAL_LOGIN_MISSING_INPUTS` so the code and this document cannot drift.

## Rules for session state

1. **Classified A3-secret.** A storage state file is credential-equivalent: it contains cookies and
   tokens that reproduce a session. It is gitignored (`*.storageState.json` and `artifacts/`), and
   `npm run verify` fails if one is ever tracked.
2. **Never in production.** `assertStorageStateAllowed()` refuses to create it where the artifact
   policy forbids credential-equivalent evidence, and the setup project calls it before doing any work.
3. **Test accounts only**, and only where data is synthetic or disposable.
4. **Never attached to a report or issue.** See `documentation/artifact-policy.md`.
5. **Reuse is opt-in per project.** Adding `storageState` to a shared project would silently destroy
   per-test isolation for every test in it.

## Consequence: a green run now writes one credential-class file

Phase 0 recorded that a green run produces no failure evidence. That remains true for *failure*
artifacts — still no screenshots, traces or video — but the auth setup project now deliberately writes
one A3-class file per run when the authenticated variant is used:

```
artifacts/.auth/local.storageState.json
```

That is an intentional exception, not drift: it is the artifact under test. It is gitignored, local
only, disposable, and it contains no real credentials. Runs that do not involve the authenticated
variant (`npm run qa:smoke`) do not produce it at all.

## Commands

```bash
npm run qa:smoke    # plain chromium-desktop project — no session state involved
npm run qa:auth     # authenticated variant; runs auth-setup as a dependency first
npm run qa:all      # every configured project
```
