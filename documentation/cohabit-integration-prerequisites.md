# Cohabit integration prerequisites

This document specifies exactly what the QA Lab needs from the Cohabit project before integration can
begin. Integration is the point at which this repository writes and runs tests against a real Cohabit
environment; until every item in the acceptance checklist (§10) is satisfied, the QA Lab continues to
run only against its own placeholder server (`127.0.0.1:4173`) and none of these requirements is
implied to be met.

Nothing here describes Cohabit behaviour: every item is either a present-state fact about this
repository or a requirement/question for the Cohabit project to answer. Cohabit behaviour is never
invented, and nothing in this file modifies Cohabit, adds a dependency, or contacts any URL.

Where a requirement is already enforced in code, the enforcing module is named so the request maps
onto the mechanism that will consume it.

---

## 1. Non-production base URL and environment mapping

Integration cannot begin until a non-production Cohabit URL exists and is assigned to a QA Lab
environment. The QA Lab resolves exactly one environment per run
(`local | test | staging | beta | production`, defined in `configuration/environments.ts`); there is no
free-form environment string.

Required from Cohabit:

| Requirement | Notes |
|---|---|
| A non-production **base URL** reachable over HTTPS | No URL is hard-coded in this repository (`configuration/env.ts`); it is supplied per run via `COHABIT_BASE_URL`. |
| Which Cohabit environment each QA Lab environment name maps to | `test`, `staging` and `beta` are mutable today (reads, writes and deletes are policy-permitted); `production` is read-only-only (health suite, `HEALTH-001..003`). If Cohabit has environments the five names cannot express, that is a recorded extension to `configuration/environments.ts`, not a silent shortcut. |
| The domain(s) the base URL resolves on | Required so the QA Lab can pin `COHABIT_ALLOWED_HOSTS` (host allowlist). Mandatory for **every** non-local environment (ADR-0006): missing or mismatched is a configuration error, and `local` is the single documented exception. |
| Which Cohabit environment is the least data-safe / first target | QA runs against the least-real-data environment first. |

Gating behaviour already in place: every non-local environment requires a matching `COHABIT_ALLOWED_HOSTS`
(ADR-0006) and `COHABIT_BASE_URL` (no fallback URL is defined for them); production additionally requires
`COHABIT_PRODUCTION_ACK=read-only-health`.

## 2. Authentication flow and test-account provisioning

The functional inputs needed to implement the login are enumerated — and enforced — in
`REAL_LOGIN_MISSING_INPUTS` (`helpers/cohabit/auth-adapter.ts`) and mirrored in
`documentation/authentication.md`. That list is canonical: this section does not restate it
differently, and nothing here may contradict it. The current enforcement is that no non-local
environment can establish a session until the adapter is implemented **and** `COHABIT_AUTH_REUSE=true`
is set (ADR-0003, pinned by `INFRA-009`).

Required from Cohabit, mapped to the canonical list:

| Requirement | Canonical item |
|---|---|
| The sign-in URL, and whether sign-in is a page, a modal, or a redirect to a third party | input 1 |
| The authentication mechanism: password form, magic link, OAuth provider, or an API token exchange | input 2 |
| How synthetic test accounts are provisioned: sign-up flow, seed script, or admin endpoint | input 3 |
| How the environment handles bot protection, captcha or MFA during automated login | input 5 |
| Whether a documented test-mode bypass exists, and its scope | input 6 |

Plus two QA-side delivery requirements that wrap that list:

| Requirement | Notes |
|---|---|
| A login flow verified by the Cohabit project on a non-production environment before it is handed to QA | The adapter must not be where a broken login is first discovered. |
| A written statement of session scope | What the session can and cannot do (data accessible, roles implied); feeds §3 and §9. |

## 3. Available roles and role-to-account mapping

Cohabit's role model is currently **unknown** (see `documentation/authentication.md`). No
role-boundary test exists, and the catalog stores roles as free-form strings by design
(`test-cases/types.ts`: inventing a role model here would be a fabricated contract).

Required from Cohabit:

| Requirement | Notes |
|---|---|
| The enumeration of real roles | Becomes the vocabulary used in catalog `roles` fields. A role used in the catalog that is not in this list is a review error, not a planning step. |
| For each role, which fixture account(s) hold it | Links §2's provisioned accounts to roles, so a test tagged `roles: ['admin']` can be scheduled against an account that actually has it. |
| Default / anonymous state, and any elevated test-only role | Anonymous state drives the unauthenticated smoke baseline; a test-only role's powers must be stated so it is not mistaken for real privileges. |
| Which roles are never available to QA | Enforced by never provisioning them; may overlap §9. |

Agree a naming convention: catalog entries use role names literally (e.g. `admin`), so the vocabulary
should be short, stable identifiers rather than display strings.

## 4. Stable selector / accessibility policy

Tests use user-facing locators on purpose — roles, accessible names, labels (`INFRA-001`) — so the
same style must work against the real application without reaching into DOM structure or class names.
Over-broad locators are already guarded against (`INFRA-004`), under the project rule that a green
test which checks nothing is the worst outcome.

The Cohabit project must decide and document **one** policy for interactive elements:

| Option | QA Lab consequence |
|---|---|
| Reliable role + accessible name mapping (native landmarks, labelled controls) | Preferred; requires no application change and matches the existing locator style. |
| A documented `data-testid` convention | Requires an agreed pattern: exact attribute, naming scheme, and where the ids live in the DOM. |
| A per-element documented exception (e.g. `aria-label` on otherwise unnameable controls) | Acceptable where genuine; must be per-element, not a blanket exemption. |

Whatever is chosen, the document must also cover: the convention for **dynamic content** (lists,
notifications, timestamps — how a test pins a stable handle), and what is **not** stable
(presentational classes, generated ids, animation timing). This is a contract every future spec
depends on, so it cannot be left to emerge.

## 5. Allowed synthetic test data and cleanup rules

The catalog already classifies data and mutation (`configuration/risk.ts`, `DATA` domain in
`test-cases/`), and the run planner never schedules tests an environment forbids. Before real
integration, the Cohabit project must supply a data contract:

| Requirement | Notes |
|---|---|
| The allowed synthetic test dataset for the QA environment | Which entity types (users, profiles, listings, messages, …) QA may create, with exact shapes. |
| Namespacing / isolation rules (per worker, per run) | The harness already namespaces by worker (`qaWorker`, `qaDataset` fixtures); the external naming/striping rule must be agreed so parallel runs do not collide. |
| How created data is cleaned up | Per-test teardown vs a scheduled purge; who owns it (QA or a Cohabit job); whether a documented cleanup endpoint exists. Cleanup that must happen through the UI is a resourcing fact to state, not a bug to send back. |
| How to detect leaked / foreign data | So a test can distinguish "my synthetic record" from "a real user record" before acting on it. |
| Which entities QA must **never** create or touch | Must be named explicitly; feeds §9. |

Existing boundaries that already constrain this: destructive tests require
`COHABIT_ALLOW_DESTRUCTIVE` in a mutable environment and are never production-eligible; anything that
looks like real user data must be treated as exactly that (`beta` is classified production-adjacent in
`configuration/env.ts`).

## 6. Read-only health surface for future production health checks

Production runs are limited to a read-only health suite (policy-enforced in
`configuration/risk.ts`, `configuration/plan.ts`, and `fixtures/safety-guard.ts`; the suite exists as
`HEALTH-001..003`, currently exercised only against the placeholder). Those checks make no claim about
Cohabit features; they assert reachability, a non-degenerate document, a usable page, and a clean
console/network record.

Required from Cohabit for this suite to be meaningful:

| Requirement | Notes |
|---|---|
| A publicly reachable, read-only starting page on the target origin | The three HEALTH checks run unchanged against it; no authentication and no mutation are involved. |
| Confirmation that the starting page renders server-side or is stable enough for: HTTP 200 on `/`, a non-empty title, exactly one level-1 heading, a visible `main` landmark, at least one interactive control | If the real starting page legitimately differs (e.g. NO level-1 heading), the suite is amended in-catalog as a recorded change — never silently. |
| No console errors or failed requests on that page | So `HEALTH-002`'s clean-console assertion is a real check, not a will-fail gate. |
| Confirmation there is **no** state change caused by a GET of the root page | Keeps the suite honest as read-only in fact, not just in classification. |
| The list of real health targets | If Cohabit has dedicated health endpoints, they join the suite as health checks once documented; nothing is assumed now. |

## 7. Network / reachability requirements

Current facts from Phase 0 (`documentation/environment-findings.md`): the only development machine is
Debian 13 arm64 under PRoot on an Android tablet — 8 cores, ~2.24 GiB memory available at inspection,
outbound HTTPS to the Playwright CDN and npm registry confirmed, chromium the only locally-runnable
browser. Firefox and WebKit are assigned to a remote/CI host (ADR-0001), which is assumed to be GitHub
Actions (`documentation/open-decisions.md`).

Required from Cohabit:

| Requirement | Notes |
|---|---|
| Reachability of each target environment from the **CI host** (and from the tablet for chromium runs) | DNS, egress HTTPS/HTTP(S), and TLS that does not fail on the harness (certificates must be valid for the exact base-URL host; `ignoreHTTPSErrors: false`). |
| No CAPTCHA / WAF that blocks automated browsers at the page level | Bot protection is already queried for login (§2); this extends to normal page traffic. |
| Confirmed visibility of the harness's egress IPs | CI runners use ephemeral IPs; Cohabit must either allow them or document a permitted range. |
| Which Cohabit hosts are on the public internet vs restricted | A VPN/private-network target needs the QA Lab's network path defined; the tablet currently has no proxy configured. |
| CI firewall egress rules, if any | The QA Lab's CI step needs outbound access to the target and to the browser/npm CDNs at install time. |

Note: because CI has never run, "reachable from CI" is unverified until the first real-target run
(`documentation/ci.md`); this section is the requirement statement, not a claim the requirement holds.

## 8. Secrets / credential handling requirements

The artifact policy already assigns sensitivity classes and handling rules
(`documentation/artifact-policy.md`, `configuration/artifacts.ts`, `documentation/ci.md`). The
requirements below tell the Cohabit project what credentials QA will need and how they will be handled
— they do not relax any existing rule.

Required from Cohabit:

| Requirement | Notes |
|---|---|
| Credentials / tokens for the test accounts (from §2), delivered outside the repository | The QA Lab stores them in gitignored `*.env*` files or CI secrets, never in commits, code, logs, reports or issues. `npm run verify` fails if a secret-like file is tracked. |
| Whether any non-password credential is required | API token, refresh token, etc.; each maps to an artifact sensitivity and is treated as A3-secret. |
| The exact scope of each credential | Which environments/accounts each credential may be used against, so QA never reuses a production credential. |
| Confirmation that none of these credentials authenticates as a real user | Test-account credentials only (this repository's hard rule: no real user data, `documentation/authentication.md`). |
| A revocation/deprecation path | It is the Cohabit team's job to rotate; QA needs to know the cadence and how to confirm a rotation landed (see §10). |

Existing non-negotiable rules: `storageState` is credential-equivalent (A3) — never created for
production, never uploaded to CI, never committed. Rich evidence (traces, screenshots, video, HAR) is
disabled by policy outside mutable synthetic environments; production emits text-only outcomes. Base
URLs with embedded credentials are stripped at configuration time.

## 9. Explicit forbidden actions / data for QA

The QA Lab encodes forbidden actions through `configuration/risk.ts`: every test is classified
`read-only | mutating | destructive`, carries an `expectedSideEffects` value from a fixed vocabulary,
and production additionally requires `productionSafe` (read-only, no side effects, explicitly
approved). `PRODUCTION_FORBIDDEN_EFFECTS` in `configuration/risk.ts` lists the categorical set; the
runtime guard, the planner and the catalog verifier each refuse violations.

Required from Cohabit — a written, exhaustive list covering at least:

| Category | What it means for QA |
|---|---|
| Accounts / identities never to be used or created | Beyond the provisioned set from §2/§3; includes real users, staff, and any elevated test-only role. |
| Entities never to be created, modified or deleted | Anything holding real user data (even in `staging`/`beta`), plus the "never touch" list from §5. |
| Actions never to be performed, even read-adjacent | e.g. sending real notifications, triggering payment events, initiating subscriptions, running moderation flows — mapped to the `SideEffect` vocabulary (message-sent, payment, subscription, moderation, …). |
| Data never to be read / captured | Anything the health or smoke suites must not render into evidence; richer checks belong only in synthetic-data environments. |
| Anything QA must never do even in `test` | There is currently no purely-safe environment flag; `COHABIT_ALLOW_DESTRUCTIVE` gates destructive tests and must never be set for anything that could hold real data. |

The outcome is a table the QA Lab can map one-to-one onto `RiskClass` / `SideEffect` / environment
classification; anything that does not fit is flagged as a gap in this repository's model rather than
silently allowed.

## 10. Integration-ready acceptance checklist

Every item must be verifiable by the QA Lab **without connecting to Cohabit** (except where stated).
Until all items pass, integration does not begin.

| # | Criterion | How QA verifies it |
|---|---|---|
| 1 | Non-production base URL supplied and mapped to `test`/`staging`/`beta`; host allowlist value agreed | Config review; `preflight` with the real URL later remains a CI-time step |
| 2 | `REAL_LOGIN_MISSING_INPUTS` fully answered and the login implemented (and it logs in) on a non-production env | Distinct adapter change (`REAL_LOGIN_IMPLEMENTED = true`), covered by agreed acceptance before handover |
| 3 | Roles enumerated and accounts mapped; role vocabulary matches catalog usage | Catalog review; new AUTH/role specs written only after this lands |
| 4 | Selector/`data-testid` policy documented; dynamic-content convention agreed | Document reviewed against `INFRA-004` guard |
| 5 | Synthetic data contract and cleanup rules agreed | Document reviewed; `DATA`-domain usage mapped |
| 6 | Health surface confirmed (start page stable enough for `HEALTH-001..003` on the target) | QA runs `qa:health:prod-dry-run` against the placeholder now; real origin check happens at integration |
| 7 | Reachability requirements confirmed (from CI host and tablet) | Code-free network check on the actual target, documented |
| 8 | Credentials delivered via secure channel; secret rules acknowledged | Repository hygiene check (`npm run verify`) |
| 9 | Forbidden-actions/data list delivered and mapped to `RiskClass`/`SideEffect` | Catalog review; plan excludes nothing that is not supposed to run |
| 10 | The gate re-check passes after every change, before any real Cohabit run | `npm run typecheck && npm run verify && npm run preflight && npm run qa:smoke` plus `npm run qa:health:prod-dry-run` |

Consequence to state up front: when real integration begins, the following are expected to change in
this repository as recorded, deliberate updates — not drift: `helpers/cohabit/auth-adapter.ts`
(`REAL_LOGIN_IMPLEMENTED` + `createRealSession`), `INFRA-009` (it currently pins `REAL_LOGIN_IMPLEMENTED
=== false`), the `loadConfig` auth-reuse warnings, `.env.example`, and `documentation/authentication.md`.
No safety rule is weakened by any of this.

---

## 11. Phase 10 gate-condition registry

Phase 10 (automated coverage expansion) tightened the catalog's honesty contract: the seven
`planned` Cohabit entries (AUTH-001, PROFILE-001, MATCH-001, LISTING-001, MSG-001, PAY-001, API-001)
became `blocked` with a machine-checkable `blockedReason`, because the catalog verifier enforces that
a `blocked` entry names its blocker. This registry states, for every gated entry, the missing input or
prerequisite, the owning decision record, and where the earliest automatable step is already
documented — so each `blockedReason` traces to a concrete gate. It presents **no provisional phase
estimate**: an entry becomes automatable the day its documented precondition lands, and the integration
acceptance checklist (§10) is the single gate that must pass first. AUTH-002 stays `manual` by design
(its step is a reviewable checklist, not a gate condition) and is not part of this registry.

| Catalog gap | Missing input / prerequisite | Owning decision | Where the earliest automatable step is already documented |
|---|---|---|---|
| AUTH-001 | Real sign-in flow (base URL, mechanism, test accounts); `REAL_LOGIN_IMPLEMENTED=true` with a real adapter | ADR-0003, ADR-0021 | §2 (inputs 1–3) + `helpers/cohabit/auth-adapter.ts` + `documentation/authentication.md`; checklist §10 item 2 |
| AUTH-003 | Real login plus a Cohabit route model and unauthenticated-access semantics; INFRA-005/009 pin harness reuse gates, not target redirects | ADR-0021 | §2/§3 + the `INFRA-009` update path; checklist §10 items 2–3 |
| PROFILE-001 | Real profile model, UI and role model; assertions would be invented until then | ADR-0017 | §3 (roles) + §5 (synthetic data contract); checklist §10 items 3, 5 |
| MATCH-001 | Real matching model/surface and representative target data | ADR-0017 | §5 (synthetic data contract); checklist §10 items 3, 5 |
| LISTING-001 | Real listing model/UI; create/read assertions need a mutable authorized environment | ADR-0017 | §5 + checklist §10 items 3, 5, including the destructive/mutable-environment rules (`COHABIT_ALLOW_DESTRUCTIVE`) |
| MSG-001 | Two authenticated live sessions and deterministic real-time target behaviour | ADR-0003 | §2/§3 (provisioned accounts supporting two sessions); checklist §10 items 2–3 |
| PAY-001 | A Cohabit-supplied sandbox checkout contract; fabricating payment success is forbidden and a real provider is never touched | ADR-0017 | §9 (forbidden actions) + checklist §10 item 9 |
| API-001 | Real Cohabit API schema, versioning model and authentication-token contract | ADR-0020 | §1 (base URL) + ADR-0020 (no speculative harness); checklist §10 items 1, 9 |