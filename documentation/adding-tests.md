# Adding a new catalog test correctly

The catalog (`test-cases/`) is the source of truth: a spec is only executable when the catalog
declares its ID as `automated`, and the verifier refuses anything that slips past that contract. This
document walks the full path so a new test passes `npm run verify` and behaves safely. Every step
mirrors an existing example — the field shapes, the guarded import and the verifier's failure modes
are enforced, not recommended.

## The rules that shape every test

1. **One catalog entry per spec file; one stable ID per entry.** IDs are `<DOMAIN>-<NNN>` and are
   never reused once retired. The verifier rejects a spec that binds zero IDs, more than one ID, an
   unknown ID, or a non-automated ID.
2. **A spec exists only for `status: 'automated'`.** `planned`, `manual`, `blocked` and `retired`
   entries have no spec and `specPath: null`.
3. **`test` and `expect` are imported only from `fixtures/test.ts`.** Importing `@playwright/test`
   anywhere under `tests/` is a verifier failure, because a test created on the base object bypasses
   the runtime safety guard (`fixtures/safety-guard.ts`). `tests/setup/*.setup.ts` is the single
   deliberate exception.
4. **A file may contain several `test()` calls, but every one binds the same single `@<ID>` tag.**
   The suite is 48 tests across 22 spec files; each spec still owns exactly one catalog ID.
5. **The catalog fields are load-bearing.** `environments`, `riskClass`, `expectedSideEffects` and
   `productionSafe` drive planning and the runtime guard (`INFRA-010`, `INFRA-013`), not decoration.
6. **A green test that checks nothing is the worst outcome.** Assert absence as well as presence, and
   prove detectors in both directions (they find a planted defect and stay quiet on clean input) where
   you can — see `A11Y-001`, `INFRA-008`, `INFRA-015`.

## Step 1 — the catalog entry

Entries live in `test-cases/catalog/<domain>.ts` (`infra.ts`, `data.ts`, `a11y.ts`, `resp.ts`,
`health.ts`, `cohabit.ts`). A brand-new domain is a deliberate, reviewed change: add the domain to
`test-cases/domains.ts`, create the catalog file, and register its exported array in
`test-cases/index.ts`.

Requirements that `npm run verify` enforces (`checkEntryShape` in `scripts/verify-catalog.ts`):

| Field | Rule that bites |
|---|---|
| `id` | Shape `^[A-Z][A-Z0-9]{1,7}-\d{3,}$`; next free number in the domain; never reuse a retired ID (`test-cases/retired-ids.ts`) |
| `feature` | Must equal the ID's domain |
| `status` | `automated` → `specPath` set, no `blockedReason`/`retiredReason`; otherwise → `specPath` must be `null` |
| `environments` | Non-empty, known environment names. Declare only what the test actually intends; a `local`-only check must say so, and production requires the read-only health posture |
| `riskClass` / `expectedSideEffects` / `productionSafe` | Consistent: a `read-only` entry may not carry a mutating side effect, and `productionSafe` requires read-only, `expectedSideEffects: 'none'` and an explicit `production` declaration (`INFRA-013`) |
| `steps` / `expected` | Non-empty — the catalog is the reproduction record |
| `blockedReason` / `retiredReason` | Required when `status` is `blocked` / `retired`; meaningless otherwise |

`status` vocabulary: `automated | manual | planned | blocked | retired` (`test-cases/types.ts`).
`severity` is user harm if the behaviour breaks; `priority` is scheduling urgency — modelled
separately on purpose (see `INFRA-001` notes).

## Step 2 — the spec

Write `tests/smoke/<ID>.spec.ts` (or `tests/auth-reuse/` for the authenticated variant, and
`tests/setup/*.setup.ts` only for the login setup task, which registers no test ID):

```ts
import { test, expect } from '../../fixtures/test.ts';

test(
  'title that names the behaviour being asserted',
  { tag: ['@INFRA-016', '@smoke', '@read-only'] },
  async ({ page }) => {
    // user-facing locators only: roles, labels, accessible names
  },
);
```

Conventions that keep the suite honest:

- **Locators are user-facing.** Roles, accessible names, labels — never DOM structure or generated
  class names. Over-broad locators already fail `INFRA-004`: a locator that matches everything makes
  assertions pass without checking anything.
- **Use the shared fixtures** (`fixtures/test.ts`) instead of reaching into internals: `qaConfig`,
  `qaCase`, `qaWorker`, `qaDataset`, `diagnostics`. Fixtures are the only channel through which tests
  receive configuration; no spec reads `process.env`.
- **Resolve URLs from the configured base URL**, never a hardcoded origin — a spec that pins an
  absolute origin keeps asserting against the placeholder after the suite is aimed at a real target
  (see the `SEC-001` spec and `helpers/origin.ts`).
- **No evidence writes.** A spec never writes to `artifacts/`, the history store (append-only,
  single-writer — `documentation/evidence-history.md`), or a storage-state file.
- **Only `*.spec.ts` files.** Anything else matching Playwright's collection pattern under `tests/`
  makes the verifier fail rather than risk an unverified executable surface.

## Step 3 — verification and running

```bash
npm run typecheck
npm run verify                     # the full catalog contract (run inside the git checkout)
npm run preflight                  # policy gate and run banner
npm run qa:smoke                   # the whole local chromium project
npm run qa:smoke -- --grep @YOUR-ID # just the new test while iterating
```

What `npm run verify` checks (`scripts/verify-catalog.ts`, 13 checks):

- IDs: well-formed, known domain, unique; `feature` matches the domain.
- Automated entries name an existing spec that binds the ID by tag **and** imports
  `fixtures/test.ts`; no spec binds zero IDs, more than one ID, an unknown ID, or a non-automated ID.
- No file under `tests/` imports the base `@playwright/test` (setup tasks excepted).
- Production-safety invariants: `productionSafe` requires read-only, no side effects, and an explicit
  `production` declaration (`INFRA-013`); a production run plan contains exactly the read-only health
  suite.
- Status consistency and the retired-ID registry (both directions).
- Declared environments are non-empty and known (`ADRs 0004` and `0006`).
- The artifact-commit guard: no `artifacts/`, `.env*`, `storageState` or trace/HAR archive is tracked
  by git. The check **fails closed** — unreadable git state is a defect, so verification must run in
  the repository checkout.
- The history-write isolation rule: no test, fixture or script may reach the production history store
  (`INFRA-014`), so synthetic evidence can never enter persistent history.
- The machine-readable catalog export matches `TEST_CATALOG` (`INFRA-012`).

## Step 4 — reports

`npm run catalog:report` and `npm run catalog:export` derive everything from the catalog, so counts
update automatically once the entry lands; nothing else needs regenerating. History, run manifests
and artifacts are append-only or generated per run — never hand-edited.

## When NOT to write a spec

- **Cohabit behaviour is never invented.** If there is no base URL, sign-in flow or role model yet,
  the entry stays `planned`/`manual`/`blocked` with `specPath: null` — see the `AUTH-*`, `PROFILE-*`
  and `MATCH-*` entries in `test-cases/catalog/cohabit.ts`, and the acceptance checklist in
  `documentation/cohabit-integration-prerequisites.md` (§10).
- **A test that would mutate, create or delete** can still be automated, but it is never
  `productionSafe`, and destructive tests additionally require `COHABIT_ALLOW_DESTRUCTIVE` in a
  mutable environment only.
- **A green result is only evidence if the assertion can fail.** Before automating health-style
  checks, verify the negative control exists (`documentation/health-readiness.md`, `INFRA-015`).