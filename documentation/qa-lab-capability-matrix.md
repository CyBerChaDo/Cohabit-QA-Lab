# QA Lab — Master Capability Matrix

**The definitive finish line for the standalone QA Lab.** This is the single reference for what the
Lab can do today, what it deliberately defers, and the finite order in which missing standalone
capability is built. The QA Lab is a **standalone, private QA/testing product**. It exercises only
its own machinery — or an operator-supplied URL that the operator has independently decided to allow —
and it makes no claim and holds no roadmap about any one external application.

Every status and "existing files" claim below is anchored to what this repository actually contains
and what the verification pipeline can prove. Nothing here assumes an external system under test; the
Lab is complete as a standalone product and would remain complete if it never tested anything outside
this repository.

Status vocabulary — the **only** four statuses used:

| Status | Meaning |
|---|---|
| ✅ **IMPLEMENTED** | Built, wired into the pipeline, and verified by tests or an actual recorded run. |
| 🟡 **PARTIAL** | A real foundation exists and is verified, but a defined part of the capability is missing. |
| 🔴 **MISSING** | No evidence of implementation exists in the repository. |
| ⚪ **DEFERRED** | Deliberately postponed, with the decision recorded in an ADR or an open decision. |

Every capability is scored on **two axes**, which are kept deliberately separate:

- **Framework** (F) — does the QA Lab's own machinery exist and work (on harness pages / pure logic)?
- **External target** (T) — does the capability have a dimension that can only exist against a real
  external system-under-test or provider (real user journeys, a real API schema, real headers, a real
  billing model)? **The T axis is only filled where the capability is inherently target-dependent.** It
  is `--` for Lab-internal capabilities. Because this Lab is standalone, every target-dependent
  dimension is deferred by a recorded ADR — never implied to be a future integration.

`--` is an axis blank, not a status: it means "this axis is not applicable to this capability".

> **How to read the statuses in §3.** The overview table is written to the finish line the standalone
> Lab commits to: at completion (end of §8) every P0/P1 framework row is ✅ or ⚪-by-ADR — nothing is
> left red, and nothing red is hidden as "blocked on an input". §4 records what can be verified
> *today* versus what remains, and `phase-status.md` is the durable record of verification.

---

## 1. What "QA Lab complete" means

The QA Lab is **complete** the day **all of the following hold together**:

1. **Every P0 and P1 capability below is either** ✅ IMPLEMENTED **or** ⚪ DEFERRED **by a recorded
   ADR**. There is no invisible roadmap: anything not marked done is marked done-later with a recorded
   reason, or deferred because completing it would require an external system-under-test that this
   standalone Lab does not depend on.
2. **A real, fully green standalone run exists** — an actual suite execution (not a preflight) whose
   planned coverage reconciled with what executed, run against the repository's own harness pages,
   with evidence retained per the artifact policy.
3. **The CI pipeline has proven itself on a runner** — `qa.yml` executed end to end, not merely
   locally composed, with recorded launch verdicts for every enabled browser and A0/A1-only artifact
   upload.
4. **The definition-of-done checklist (§9) is fully ticked** and the phase-status document records
   the close-out.

"Complete" is a **finite state**, not a direction. The endpoint of the build order in §8 was
reached at the Phase 8.2 close-out, which closed the matrix as a standalone QA product. Work executed
afterwards (Phases 9-16) was post-freeze standalone maintenance recorded in `phase-status.md`, not a
reopened roadmap. Documentation-only governance continued afterwards in Phase 17.1 (this matrix
reconciled) and Phase 17.2 (`documentation/accepted-failures.md`); work that is still unwritten is
listed in §10.

---

## 2. Executive summary

*For the non-technical reader — one paragraph.*

The QA Lab is a standalone, private quality-assurance platform that verifies its own test machinery
and can be pointed at any URL the operator chooses. **Today it is complete**: Phase 3 was certified — `npm run ci` green on this host (2026-09-19:
typecheck, verify, audit:deps (0 vulnerabilities), browser probe, preflight, and a **98/98** full
suite (0 failed, 0 timed out, 0 skipped, 1/1 setup task, 0 policy violations)). Phase 4 was frozen on
its runner-verified baseline `5a5451a`; Phase 5's six optional enrichment builds were freeze-verified
(baseline `9612f60`); Phase 6/6.5 delivered the verified QI dashboard (baseline `98cedac`); Phase 7
was certified and frozen on `98cedac` (WS-1..WS-10 PASS); and Phase 8.1 (deterministic failure
recurrence) was completed and verified on baseline `135b8fe` (**qa:all 172/172, 0 failed, 0 skipped**),
and the Phase 8.2 close-out declared the standalone endpoint reached. Phase 9 added the visual-regression
baselines (ADR-0033) and Phase 10 expanded automated coverage (ADR-0034, `qa:all` 189/189); Phase 13
froze the release on baseline `5018c9d` (**qa:all 245/245**); Phase 14 hardened parallel safety
(ADR-0040, three recorded 687/687 runs with byte-identical projections); and Phase 16 added the guided
first-run and safe-run trigger, freezing at `acf82b5`.
Phase 11 delivered the synthetic, real-data and dashboard-route perf harnesses (C1/C2/C3, ADR-0035..0037,
PERF-001..004) and hardened their regression decision/gating layer into a pinned contract (Build 4,
ADR-0038, PERF-005). Phase 12 expanded the accessibility baseline from one collector (A11Y-001, three
kinds) to a dependency-free advanced collector of twelve deterministic kinds plus the shared
responsive floor — unnamed widgets/labels, document language, empty landmarks, heading structure, real
focus traps, live regions, computed WCAG contrast, duplicate ids, aria-hidden widgets holding focusable
content, the aria-expanded/aria-controls consistency contract, and incomplete modal-dialog semantics —
plus the modal-dialog focus contract measured separately as behaviour over real key presses (focus
enters, stays contained, cycles, dismisses on Escape, returns to the opener) so neither dialog check
can cover for the other, plus the 44px/24px touch-target
boundary — proven sharp in both directions on repository-owned furniture (ADR-0039, A11Y-002..026,
RESP-003). Phase 15 then added the touch-target and API-surface builds (A11Y-016..026, API-002/003) and
Phase 16 added the guided first-run run controls (OPS-004), each under the documented
release-blocking justification Phase 13's freeze requires. The catalog holds **85 entries (74 automated,
74 spec files)**; the remaining 11 are non-automated — 2 manual by design (AUTH-002, A11Y-009) and 9
blocked on supplied inputs, each with a machine-checkable gate condition and owning ADR
(§11 of `documentation/cohabit-integration-prerequisites.md`). Earlier green gates were smoke 48/48 and production dry-run 4/4
(Phase 2, verified 2026-09-15). The strengths that are real
now: a catalog with stable test identities, production-safety enforced at three layers (no mutating
test can ever reach production), evidence treated as a liability, a strict no-fake-auth contract,
health checks proven in both directions, an append-only evidence history, a read-only dashboard,
**trend reporting and defect export**, **verifiable local backup/restore**, **synthetic-data
ownership with teardown verification**, **a proven visual-regression engine with thresholded pixel-diff and committed reference snapshots**, **deterministic
network conditioning and fault injection**, **git-history secret scanning**, **a dependency audit in
the static gate**, **a full local Chromium viewport matrix**, and an automated foundation that tests
itself. Everything that remains is either finite standalone work (§5) or **deliberately deferred by a
recorded ADR** because it only has meaning against an external system-under-test (§6). The standalone
finish line in §8 was reached at the Phase 8.2 close-out; Phases 9–16 were then executed and are
recorded in `documentation/phase-status.md` under the release-blocking justification Phase 13's freeze
requires. **Phase 17.1-17.2 are executed documentation-only governance, and anything beyond them is
future capability, not implemented functionality; §10 separates the two.** No external application is
part of the definition of done.

---

## 3. Master capability matrix

### 3.1 Overview table

Statuses are the standalone-completion state each row commits to (see the note above §1). The
`Decision / record` column names the ADR or open decision behind a ⚪, and the phase behind remaining
work.

| ID | Capability | F | T | Priority | Standalone | Decision / record |
|---|---|---|---|---|---|---|
| A | Core orchestration | ✅ | — | P0 | yes | — |
| B | Catalog & planning | ✅ | — | P0 | yes | — |
| C | Browser & device coverage | ✅ | ⚪ | P0 | yes | Firefox/WebKit verdicts recorded on a real runner (ADR-0001, run 35365221584); local chromium matrix (ADR-0009); real-page responsive checks deferred (ADR-0021) |
| D | API / backend verification | ⚪ | ⚪ | P1 | no | no speculative external API harness — ADR-0020; a local read-only GET-only JSON contract exists for repository-owned furniture (API-002/003, Phase 15.2) |
| E | Authentication & authorization | ✅ | ⚪ | P0 | yes | machinery ✅ (ADR-0003); real sign-in deferred (ADR-0003, ADR-0017) |
| F | Security | ✅ | ⚪ | P0 | yes | SEC-001 automated; production calibration deferred (open decision 6) |
| G | Privacy (evidence) | ✅ | — | P0 | yes | — |
| H | Data integrity (synthetic) | ✅ | — | P1 | yes | ADR-0013 |
| I | DB / schema / migration | ⚪ | ⚪ | P2 | no | deferred — ADR-0021 |
| J | Accessibility | ✅ | ⚪ | P0 | yes | semantics measured two-directionally and the modal-dialog focus contract measured as behaviour (A11Y-001..026, ADR-0039); full WCAG scanner (axe-core) deferred (ADR-0002, ADR-0007) |
| K | Visual regression | ✅ | ⚪ | P1 | yes | VISUAL-001 (byte-stable engine); VISUAL-002 (thresholded pixel-diff with committed reference snapshots) |
| L | Performance | ✅ | ⚪ | P2 | no | synthetic + real-data + dashboard-route measurement of the Lab's own engines, with the regression decision/gating layer hardened (ADR-0035..ADR-0038, PERF-001..005); real-target timing deferred — ADR-0021 |
| M | Load / stress | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| N | Reliability / fault injection | ✅ | ⚪ | P1 | yes | INFRA-015, INFRA-017; SUT-level fault injection deferred (ADR-0021) |
| O | Network conditions | ✅ | ⚪ | P2 | yes | NETW-001; product degraded-link checks deferred (ADR-0021) |
| P | Business-flow | ⚪ | ⚪ | P0 | no | deferred — ADR-0017 |
| Q | Payments | ⚪ | ⚪ | P1 | no | deferred — ADR-0017 |
| R | Notifications | ⚪ | ⚪ | P2 | no | deferred — ADR-0021 |
| S | Maps / location | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| T | AI / LLM | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| U | Abuse / fraud | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| V | Rate-limit | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| W | Dependency / supply-chain | ✅ | — | P2 | yes | ADR-0008, ADR-0014, ADR-0016 |
| X | Secret detection | ✅ | — | P0 | yes | ADR-0005, ADR-0008, ADR-0016 |
| Y | Config validation | ✅ | — | P0 | yes | ADR-0006 |
| Z | Observability / telemetry | ✅ | — | P1 | yes | ADR-0010, ADR-0015; metrics store + alerting hooks (Z) **COMPLETE — BUILD 2 verified** (commit `f8c713d`, run `35392679944`); alert evaluation pinned by METRICS-002 (ADR-0034) |
| AA | Release gates | ✅ | — | P0 | yes | — |
| AB | CI/CD | ✅ | — | P0 | yes | pipeline defined & composed (ADR-0019); **runner execution verified** — run 35365221584 green on GitHub-hosted ubuntu-latest; parallel-safety policy and proof runs recorded (ADR-0040) |
| AC | Scheduling | ⚪ | ⚪ | P0 | no | deferred — ADR-0021 |
| AD | Synthetic monitoring | ✅ | ⚪ | P1 | yes | HEALTH-001..003 + INFRA-015; real-target calibration deferred (open decision 5) |
| AE | Test-data generation & cleanup | ✅ | ⚪ | P1 | yes | ADR-0013; real environments deferred (ADR-0021) |
| AF | Failure analysis | ✅ | — | P1 | yes | enrichment (exact-signature clustering) — **BUILD 3 COMPLETE**, verified by commit `d4eff89` / GitHub Actions run `35398793006`; cross-run recurrence report NEW/RECURRING/RECOVERED — **BUILD 8.1** (ADR-0032, AF-002) |
| AG | Flake detection | ✅ | — | P1 | yes | analytics/quarantine implemented — BUILD 4 complete and freeze-verified |
| AH | Quality analytics | ✅ | — | P2 | yes | ADR-0027; BUILD 5 SLO + observed defect-density proxy analytics complete — freeze-verified by GitHub Actions run 35408665229 (job 105803625786) |
| AI | Baselines / regression compare | ✅ | — | P1 | yes | ADR-0010; ADR-0028; BUILD 6 threshold / rollback-review comparison policy implemented — freeze-verified by GitHub Actions run 35463894172 (job 105952496113) |
| AJ | Traceability | ✅ | — | P0 | yes | — |
| AK | Evidence & audit | ✅ | — | P0 | yes | — |
| AL | Defect handoff | ✅ | — | P2 | yes | ADR-0011 |
| AM | Operator UX | ✅ | — | P0 | yes | — |
| AN | i18n | ✅ | — | P2 | yes | ADR-0018 |
| AO | Self-testing | ✅ | — | P0 | yes | — |
| AP | Backup & restore | ✅ | — | P2 | yes | ADR-0012 |
| AQ | Disaster recovery | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |
| AR | Machine-readable integrations | ✅ | — | P0 | yes | — |
| AS | CLI | ✅ | — | P0 | yes | — |
| AT | Dashboard | ✅ | — | P0 | yes | READ-ONLY dashboard with EN/FR panels; trend, failures, quality-intelligence sections (ADR-0018, ADR-0029) |
| AU | Docs & governance | ✅ | — | P0 | yes | — |
| AV | Media & photo upload *(overlooked)* | ⚪ | ⚪ | P2 | no | deferred — ADR-0021 |
| AW | Onboarding & first-run *(overlooked)* | ⚪ | ⚪ | P2 | no | external-application onboarding deferred — ADR-0021; the Lab's **own** guided first-run is implemented (OPS-004, Phase 16) and is not this row |
| AX | Email & push notifications *(overlooked)* | ⚪ | ⚪ | P2 | no | deferred — ADR-0021 |
| AY | Target-app i18n *(overlooked)* | ⚪ | ⚪ | P2 | no | deferred — ADR-0021 |
| AZ | Offline & multi-device *(overlooked)* | ⚪ | ⚪ | P3 | no | deferred — ADR-0021 |

Six overlooked capability rows were added on review beyond the original A–AU enumeration: **S**
(Maps/location) was already in the enumeration but is not in the catalog; **AV–AZ** are wholly new.

### 3.2 Detailed records

For each capability: why useful, what the QA Lab does, status (both axes), evidence in this
repository, missing work, dependencies, standalone, decision, priority, acceptance criteria, plus a
one-sentence "what this means for me" and the engineer/cofounder gain.

---

#### A — Core orchestration (**P0**)

- **Why useful:** Every other capability runs through the run loop; if the loop cannot plan, page,
  act, assert and record faithfully, no result from any capability is trustworthy.
- **What QA Lab does:** Builds a run plan from configuration + catalog, launches browsers through
  guarded projects, runs specs, produces a versioned run manifest, records history, serves results.
- **Status:** F ✅ | T —
- **Existing files:** `configuration/env.ts`, `configuration/plan.ts`, `configuration/projects.ts`,
  `configuration/banner.ts`, `fixtures/test.ts`, `playwright.config.ts`, `scripts/serve-local-placeholder.ts`,
  `reporting/run-manifest-reporter.ts`, `package.json` scripts.
- **Missing work:** none for the framework; a fresh recorded green run is the Phase 3 confirmation.
- **Dependencies:** Node ≥22 and Playwright chromium locally.
- **Standalone:** yes.
- **Acceptance criteria:** `npm ci && npx playwright install --with-deps && npm run qa:smoke` green on a
  bare machine; `npm run preflight` exits 0; manifest totals match the spec count.
- **What this means for me:** the Lab reliably runs its own machinery and records results.
- **Gain:** a reproducible, evidence-producing harness that other capabilities build on without
  re-inventing the plumbing.

---

#### B — Catalog & planning (**P0**)

- **Why useful:** The catalog is the source of truth for *intended* coverage; coverage and
  automation are separately measurable, and policy exclusions never hide behind "test not written".
- **What QA Lab does:** Stable IDs, statuses, risk classes, priority/severity taxonomy, a 13+ check
  static verifier, coverage and status reporting, run planning with eligible/excluded/non-automated
  buckets.
- **Status:** F ✅ | T —
- **Existing files:** `test-cases/{index,types,domains,export,retired-ids}.ts`, `test-cases/catalog/*.ts`,
  `scripts/verify-catalog.ts`, `scripts/catalog-report.ts`, `scripts/catalog-export.ts`, `configuration/plan.ts`.
- **Missing work:** none. 85 catalog entries today: 74 automated (74 spec files), 11 non-automated (0 planned, 2 manual —
  AUTH-002 (Cohabit sign-out checklist) and A11Y-009 (screen-reader checklist), 9 blocked — the eight
  Cohabit-target-dependent entries in `test-cases/catalog/cohabit.ts` plus A11Y-010 (real-page axe-core
  scan), each manual/by-design entry and each blocked entry carrying a machine-checkable `blockedReason`
  gate-conditioned in §11 of
  `documentation/cohabit-integration-prerequisites.md`, deferred by the recorded capability decisions in §6).
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** `npm run verify` and `npm run catalog:report` green; every automated entry
  has exactly one spec binding its ID; retired IDs never reused.
- **What this means for me:** coverage is honest — what's tracked but not built stays visible.
- **Gain:** measurable QA coverage distinct from automation coverage; safe planning in every
  environment including production.

---

#### C — Browser & device coverage (**P0**)

- **Why useful:** A QA platform that claims cross-engine and responsive coverage must be able to
  prove it; the Lab measures real layout behaviour at the declared screen sizes and on the browsers
  an operator enables.
- **What QA Lab does:** A 3-browser × 7-viewport matrix is defined per host (ADR-0001); the full
  7-profile **Chromium** viewport matrix is enabled locally (ADR-0009); viewport injection is proven
  to reach the page (RESP-001); Firefox/WebKit are assigned to the CI execution host with recorded
  package costs (ADR-0001); the matrix coherence invariant is enforced at every preflight/run.
- **Status:** F ✅ (matrix defined and structurally enforced; local Chromium matrix enabled; RESP-001
  proves injected viewports reach the page) | T ⚪ (responsive checks against a real product's pages
  are deferred — ADR-0021).
- **Existing files:** `configuration/projects.ts` (`BROWSER_EXECUTION_DECISION`, 3×7 matrix,
  `VIEWPORT_PROFILES`), `helpers/browser-verdicts.ts`, `scripts/probe-browser-launch.ts`,
  `tests/smoke/RESP-001.spec.ts`, `documentation/decisions.md` (ADR-0001, ADR-0009), `documentation/ci.md`.
- **Missing work:** none for the framework. Firefox/WebKit launch verdicts were recorded on a real
  runner (run `35365221584`, `probe:browsers` green; verdicts in `env/browser-launch-report.json`),
  satisfying ADR-0001's condition. No per-viewport spec duplication; `qa:all` stays bounded.
- **Dependencies:** CI runner for Firefox/WebKit (ADR-0001); the Chromium viewport work is standalone.
- **Standalone:** yes.
- **Acceptance criteria:** matrix coherence invariant passes; every enabled browser has a recorded
  launch verdict on its host; every enabled viewport profile passes RESP-001's injected-viewport
  assertion.
- **What this means for me:** the Lab measures real layout behaviour at the declared screen sizes, on
  the engines its configuration enables.
- **Gain:** cross-engine and responsive signal that Chromium alone cannot provide, sequenced to a
  runner where it is native rather than fabricated.

---

#### D — API / backend verification (**P1**)

- **Why useful:** Request-level checks assert contracts and authorization that the UI cannot show.
- **What QA Lab does:** Declares `API-001` (blocked) in the catalog with the intended mechanism
  (Playwright request context). **No external API harness exists, and none will be built
  speculatively:** an API harness is only meaningful against a real external API, which this standalone
  Lab does not depend on. Phase 15 Build 15.2 separately added a **local, read-only, GET-only JSON
  contract** over the repository-owned placeholder `/api/*` surface — `API-002` (health shape) and
  `API-003` (404/405/400 error envelopes), with a dependency-free contract helper. That is harness
  furniture and claims nothing about any external API.
- **Status:** F ⚪ (external API harness deferred — ADR-0020) | T ⚪ (deferred — ADR-0020).
- **Existing files:** `test-cases/catalog/cohabit.ts` (API-001, API-002, API-003),
  `helpers/api-contract.ts`, `tests/smoke/API-002.spec.ts`, `tests/smoke/API-003.spec.ts`,
  `helpers/cohabit/auth-adapter.ts`.
- **Missing work:** none for the standalone Lab. An API harness (dedicated project, catalog
  categories, evidence rules) would be written only if an operator supplies an external API surface —
  that is outside the standalone definition of done.
- **Dependencies:** none pre-existing (Playwright request context is already available).
- **Standalone:** no — inherently target-dependent; deferred by recorded decision.
- **Acceptance criteria:** n/a under standalone scope; the deferral stays recorded until a supplied
  external API makes the domain meaningful.
- **What this means for me:** the Lab never claims backend coverage it does not prove.
- **Gain:** a reserved, un-fabricated API domain that costs nothing until it can be real.

---

#### E — Authentication & authorization (**P0**)

- **Why useful:** The most expensive QA failure is a session that "succeeds" without authenticating.
- **What QA Lab does:** Enforces a no-fake-auth contract (`createRealSession` always throws), offers
  opt-in session reuse that can never unlock a real environment today, scopes reuse to one declared
  project, verifies session plumbing on placeholder state, reserves the AUTH and SEC domains.
- **Status:** F ✅ (machinery, contract and isolation all verified) | T ⚪ (a real sign-in flow is
  deferred — ADR-0003, ADR-0017; no speculative login is built).
- **Existing files:** `helpers/cohabit/auth-adapter.ts`, `configuration/auth.ts`, `configuration/env.ts`
  (`COHABIT_AUTH_REUSE`), `tests/smoke/INFRA-009.spec.ts`, `tests/auth-reuse/INFRA-005.spec.ts`,
  `tests/setup/auth.setup.ts`, `documentation/authentication.md`.
- **Missing work:** none for the standalone machinery.
- **Dependencies:** none pre-existing. **Standalone:** yes.
- **Acceptance criteria:** real session establishment only ever goes through a real implementation —
  today that means throwing (ADR-0003); non-local reuse requires `REAL_LOGIN_IMPLEMENTED` +
  `COHABIT_AUTH_REUSE=true`; a spec proves the scoping contract.
- **What this means for me:** the Lab will never claim "logged in" when it isn't.
- **Gain:** a "green suite" can never mean "green while unauthenticated" — the most common
  QA-platform lie is structurally refused.

---

#### F — Security (**P0**)

- **Why useful:** Security posture must be measured, never invented.
- **What QA Lab does:** Header-observation mechanism proven (INFRA-007); SEC-001 automated for a
  security-header baseline and cookie attributes, calibrated to the repository's own placeholder and
  deliberately **not** production-eligible (open decision 6); SEC domain reserved.
- **Status:** F ✅ (mechanism + automated baseline) | T ⚪ (calibrating the baseline against a real
  target's headers is deferred — open decision 6).
- **Existing files:** `tests/smoke/SEC-001.spec.ts`, `tests/smoke/INFRA-007.spec.ts`,
  `test-cases/catalog/cohabit.ts` (SEC-001), `documentation/open-decisions.md` (decision 6).
- **Missing work:** none for the standalone Lab; the baseline stays non-production-eligible by
  decision until a real target supplies its own headers.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** SEC-001's declared baselines match the asserted surface and remain
  non-production until a real target is supplied; no security claim about any application predates a
  real response.
- **What this means for me:** the Lab measures a baseline honestly, without pretending a placeholder
  stands in for a real product.
- **Gain:** a security baseline that is structurally honest, free of fabricated posture.

---

#### G — Privacy (evidence) (**P0**)

- **Why useful:** Evidence is a liability as well as an asset; a QA platform that leaks data while
  testing privacy is a contradiction.
- **What QA Lab does:** Classifies artifacts A0–A3, restricts generation to what each environment
  permits (rich vs restricted, enforced at the point of capture, INFRA-016), never uploads A3, treats
  traces as secret regardless of stripping, strips credentials from URLs, truncates failure text.
- **Status:** F ✅ | T — (Lab-internal; applies unchanged to any data that flows through the Lab).
- **Existing files:** `configuration/artifacts.ts`, `tests/smoke/INFRA-016.spec.ts`, `reporting/manifest.ts`,
  `documentation/artifact-policy.md`, `documentation/ci.md`.
- **Missing work:** none for the framework; retention window remains an open decision.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a restricted run withholds console/network payload while still detecting
  the event; `npm run verify` fails if an artifact, env file or credential store is tracked.
- **What this means for me:** the Lab treats all data as sensitive by default and physically cannot
  commit or upload credential-equivalent evidence.
- **Gain:** a defendable evidence chain — the strongest argument that running this suite is safe.

---

#### H — Data integrity (synthetic) (**P1**)

- **Why useful:** Deterministic, namespaced, synthetic data is the basis for reproducible runs and
  safe test environments.
- **What QA Lab does:** Seeded factory is deterministic and clock-independent; dataset fixture
  composes determinism + namespacing + worker isolation end to end; synthetic values stay in the
  reserved `example.test` domain; ownership is leased and teardown is verified (ADR-0013).
- **Status:** F ✅ | T — (no external data dimension).
- **Existing files:** `test-data/factories/synthetic.ts`, `fixtures/dataset.ts` (`qaDataset`),
  `tests/smoke/DATA-001.spec.ts`, `tests/smoke/DATA-002.spec.ts`, `tests/smoke/DATA-003.spec.ts`,
  `configuration/env.ts` (run seed), `documentation/decisions.md` (ADR-0013).
- **Missing work:** none for the framework.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** identical seed ⇒ identical sequences across wall-clock advance; distinct
  seeds/namespaces never collide; misuse throws; teardown leaves zero leases.
- **What this means for me:** every run can be reproduced exactly, which is what makes a failure
  fixable.
- **Gain:** reproducibility and isolation of test data — non-determinism is treated as a defect.

---

#### I — DB / schema / migration (**P2**)

- **Why useful:** Schema-level checks catch regressions at the data layer, but only against a real
  schema.
- **What QA Lab does:** nothing — the catalog has no DB domain and no DB harness.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: no external schema or database surface is in this
  product's scope, and none will be fabricated).
- **Existing files:** none.
- **Missing work:** none. A schema contract is only meaningful against a supplied external database;
  that is outside the standalone definition of done.
- **Dependencies:** none under standalone scope. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until an external schema surface is supplied; the domain is reserved,
  not fabricated.
- **What this means for me:** flagged and deferred with a reason, not silently dropped.
- **Gain:** reserves the area honestly without inventing a contract.

---

#### J — Accessibility (**P0**)

- **Why useful:** Accessibility is measurable in both directions; a detector that never finds anything
  is a fake.
- **What QA Lab does:** Dependency-free a11y collectors proven sharp both ways (clean page → zero
  findings; planted defects → all found), pinned by A11Y-001..A11Y-026 and the shared RESP-003 tactile
  floor: the Phase 1.5 baseline (`helpers/a11y-detect.ts`, three kinds) plus the Phase 12 advanced
  collector (`helpers/a11y-advanced.ts`, twelve more kinds — unnamed widgets/links and dangling labels,
  missing document language, empty landmarks, heading-structure violations, real focus traps, status
  outside any live region, computed WCAG 1.4.3 text contrast, duplicate `id` attributes, `aria-hidden`
  widgets holding focusable content, the `aria-expanded`/`aria-controls` consistency contract, and
  incomplete modal-dialog semantics) over repository-owned pages, with the WCAG and touch-target
  arithmetic computed in Node and pinned in memory; the modal-dialog *focus contract* (focus enters,
  stays contained, cycles, dismisses on Escape and returns to the opener) is measured separately as
  behaviour over real key presses rather than as markup, so the semantic and behavioural halves of the
  dialog story can never cover for each other; the full WCAG scanner (axe-core) stays **deferred**
  (ADR-0002, ADR-0007, recorded as A11Y-010). Phase 15 then extended the same collector with eleven
  further deterministic kinds — overlapping touch targets, `pointer-events: none` hazards, covered
  enabled controls, `aria-invalid` error association, `aria-errormessage` resolution, frame accessible
  names, selection-state consistency (`aria-selected`/`aria-checked`/tabpanel), `aria-current` validity
  and per-set uniqueness, `required`/`aria-required` agreement, `disabled`/`aria-disabled` agreement,
  and WHATWG `autocomplete` token validity (A11Y-016..026).
- **Status:** F ✅ (collectors and RESP-003 verified in both directions, including the Phase 15
  additions recorded in `phase-status.md`) | T ⚪ (axe-core against real
  pages is deferred — ADR-0002, ADR-0007).
- **Existing files:** `helpers/a11y-detect.ts`, `helpers/a11y-advanced.ts`,
  `tests/smoke/A11Y-{001..026}.spec.ts`, `tests/smoke/RESP-003.spec.ts`,
  `test-cases/catalog/a11y.ts`, `test-data/pages/` (defective furniture, the duplicate-id furniture and
  the three-model-dialog furniture),
  `documentation/decisions.md` (ADR-0002, ADR-0007, ADR-0039).
- **Missing work:** none for the standalone baseline; A11Y-009 is manual by design (announcement
  behaviour is a host+engine property) and A11Y-010 is blocked on the ADR-0002/ADR-0007 gates.
  Form-error association and frame/iframe accessible-name checking, listed as deferred in earlier
  revisions of this row, are now covered (A11Y-019, A11Y-022, A11Y-020). The deliberate non-goals that
  remain uncovered and are **not** represented as covered: `touch-action`, native `<dialog>` semantics,
  `aria-selected`/`aria-checked` outside selection state, `aria-pressed`, listbox/menu/
  `aria-activedescendant`, validation message-text and live-timing assertions, and `aria-live`
  announcement.
- **Dependencies:** none beyond the browser. **Standalone:** yes.
- **Acceptance criteria:** each collector reports every planted defect kind on the defective page and
  silence on the healthy one; the planted 24x24 control violates only the 44px mobile floor and the
  planted fixed-width element overflows exactly the viewports below 1564px; each of the three model
  dialogs is reported by exactly one of the two dialog checks and by neither for the other.
- **What this means for me:** the Lab certifies genuinely accessible pages, and won't certify a
  broken one just because the checker is quiet.
- **Gain:** accessibility confidence grounded in two-direction sharpness instead of a green-but-blind scan.

---

#### K — Visual regression (**P1**)

- **Why useful:** UI regressions that change rendering without breaking assertions are invisible to
  functional tests.
- **What QA Lab does:** A **visual-regression engine** captures reference images of known pages as
   SHA-256 content hashes (no image decode), stores baselines under `tests/**/*-snapshots/`
   (committed after operator review, ADR-0033), refuses production capture, and is invoked via
   `npm run baseline:capture`; comparison is byte-stable content hashing (`VISUAL-001`) and
   thresholded pixel-diff (`VISUAL-002`), a drift is reported rather than swallowed, and a corrupt
   baseline is refused. The engine is pinned in both directions by VISUAL-001 and VISUAL-002.
   Determinism is ensured by the visual preparation helper (animations/transitions frozen, caret
   hidden) and by committed reference snapshots verified against the visual freeze CSS.
   Runtime mismatch PNGs remain gitignored A1 evidence.
 - **Status:** F ✅ (engine, thresholded pixel-diff and committed reference snapshots implemented and pinned) | T ⚪ (baselines of a real product's layout are
   deferred — ADR-0021).
 - **Existing files:** `helpers/visual-regression/{hash,capture,baseline,index,stabilize}.ts`,
   `scripts/visual-baseline.ts`, `tests/smoke/VISUAL-001.spec.ts`, `tests/smoke/VISUAL-002.spec.ts`,
   `tests/smoke/RESP-002.spec.ts`, `test-cases/catalog/visual.ts`, `test-cases/catalog/resp.ts`,
   `documentation/decisions.md` (ADR-0033), `configuration/artifacts.ts` (`BASELINES_DIR`),
   `documentation/artifact-policy.md` (visual baseline rule).
 - **Missing work:** none for standalone completeness. A perceptual pixel-diff policy beyond the
   measured threshold is an explicit non-goal for same-engine captures (see VISUAL-001 notes) and
   any enrichment is optional post-completion work.
 - **Dependencies:** none pre-existing. **Standalone:** yes.
 - **Acceptance criteria:** a planted single-byte change on a harness page is flagged as drift; an
   unchanged page compares equal; baselines are keyed, confined and corruption-refused; each
   deterministic harness state matches its committed, operator-reviewed reference snapshot within
   the measured pixel threshold.
- **What this means for me:** the Lab will notice when a page "looks wrong" even if it still passes
  every other check.
- **Gain:** rendering regression detection orthogonal to functional coverage.

---

#### L — Performance (**P2**)

- **Why useful:** Performance measurement is only meaningful against something to measure — and the
  QA Lab's own engines are the one thing always available to measure without fabricating a target.
- **What QA Lab does:** records per-test durations in the manifest (metadata), and — Phase 11 Build 1
  — runs an on-demand synthetic performance harness over its own pure analytics engines
  (`npm run perf:measure`): recurrence, clustering and alert evaluation are timed in one process at
  sizes 50/200/800 with five samples plus a warm-up; the pure evidence engine
  (`reporting/performance.ts`) derives medians, nearest-rank p95, max and cross-size regression
  verdicts and writes a schema-versioned record under `artifacts/perf/` (ADR-0035). Phase 11 Build 2
  adds `npm run perf:real-data` (C2): an advisory wall-clock layer over five read-only reporting
  operations on the **current real local data population** — history store load + report, trend
  points, failure clustering over the run-manifest + history, metrics-store validation + real-rule
  alert evaluation, and the `verify` CLI as an end-to-end subprocess (documented as measuring
  git + static scan + verification overhead, not an analytics engine). Dataset fingerprints gate
  baseline comparisons (`dataset differs — skipped`, never a manufactured verdict); the run is
  advisory (exit 0) with an opt-in `--fail-on-regression` (ADR-0036). Phase 11 Build 3 adds
  `npm run perf:dashboard` (C3): an advisory wall-clock layer over the **operator-visible readiness
  of the dashboard route itself** — document + `/app.js` + `/app.css` + client bootstrap + the
  `/api/state` round-trip + the synchronous aggregate render — timed through five real Chromium
  navigations (plus one warm-up) against the running repo dashboard; the secondary quality-intelligence
  fetch resolves after the readiness point and is excluded; a foreign listener is refused via the
  `/api/state` shape probe, the C2 dataset gates and advisory ratio limit are reused, and the verdicts
  stay advisory with an opt-in `--fail-on-regression` (ADR-0037). Phase 11 Build 4 hardens the DECISION
  and gating layer into a pinned pure contract (ADR-0038, PERF-005): the regression boundary is strict
  `>` at every harness limit (8 and 2), differing or unproven dataset fingerprints refuse with
  `dataset differs — skipped` and never manufacture a verdict, a missing baseline is never a regression,
  malformed baseline evidence fails closed rather than reading as nominal, and the opt-in
  `--fail-on-regression` gate fires only on a returned regression verdict while the advisory default
  stays exit 0 — with the CLIs, engines, schema v1 and ratio limits all byte-identical. Nothing here
  measures or claims anything about an external application.
- **Status:** F ✅ (synthetic, real-data AND dashboard-route harnesses of the Lab's own engines
  implemented and pinned by PERF-001 / PERF-002 / PERF-003 / PERF-004, with the decision/gating layer
  hardened by PERF-005, ADR-0038; evidence is local, on-demand
  and gitignored) | T ⚪ (baselines and threshold assertions against a real target and traffic shape
  are deferred — ADR-0021: this standalone product does not depend on a target to be complete).
- **Existing files:** `reporting/performance.ts`, `scripts/perf-measure.ts`,
  `reporting/perf-real-data.ts`, `scripts/perf-real-data.ts`,
  `reporting/perf-dashboard.ts`, `scripts/perf-dashboard.ts`,
  `tests/smoke/PERF-{001,002,003,004,005}.spec.ts`,
  `test-cases/catalog/performance.ts`, `reporting/manifest.ts` (durationMs only),
  `documentation/decisions.md` (ADR-0035 .. ADR-0038).
- **Missing work:** none for the synthetic (Build 1), real-data (Build 2), dashboard-route (Build 3)
  or decision/gating (Build 4) frameworks. A real-target load/timing dimension stays deferred under ADR-0021.
- **Dependencies:** none pre-existing (uses `node:perf_hooks` and the already-required Playwright
  chromium). **Standalone:** yes for the synthetic, real-data and dashboard-route frameworks (C3
  additionally requires the read-only dashboard running locally via `npm run dashboard`).
- **Acceptance criteria:** `npm run perf:measure` exits 0 with a schema-versioned evidence record and
  nominal verdicts on healthy scaling, exits 1 on a regression signal or invalid evidence, and never
  touches any analytics store or history. `npm run perf:real-data` exits 0 with advisory per-metric
  verdicts over the current real data, writes `artifacts/perf/evidence-real-*.json`, refuses (never
  manufactures) a comparison when dataset fingerprints differ, and never writes a store.
  `npm run perf:dashboard` exits 0 with an advisory route-readiness verdict (requiring the dashboard
  running and refusing foreign listeners), writes `artifacts/perf/evidence-dashboard-*.json`, and
  refuses baseline comparisons on differing fingerprints. PERF-001/002 pin the schema and the math,
  PERF-003 pins the real-data contract, PERF-004 pins the dashboard-route contract, and PERF-005 pins
  the decision/gating layer: the strict `>` ratio boundary at every harness limit, dataset-refused and
  no-baseline outcomes that never register a regression, malformed baselines failing closed, and an
  opt-in `--fail-on-regression` gate that fires only on a returned regression verdict while the advisory
  default stays exit 0.
- **What this means for me:** the Lab knows whether its own analytics keep scaling, without inventing
  external numbers.
- **Gain:** quantitative evidence of harness health — honest because it never labels a synthetic
  or self-measured timing as a product measurement.

---

#### M — Load / stress (**P3**)

- **Why useful:** Load capacity is only meaningful against a real deployment.
- **What QA Lab does:** nothing.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none under standalone scope.
- **Dependencies:** none under standalone scope. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a; explicitly optional and deferred.
- **What this means for me:** deliberately later and dependent on a target that may never come.
- **Gain:** capacity assurance, explicitly optional and un-fabricated.

---

#### N — Reliability / fault injection (**P1**)

- **Why useful:** A check that has never been shown to fail proves nothing. Reliability is the
  honesty property of the harness itself.
- **What QA Lab does:** Negative controls prove every production health probe goes red on planted
  defects (blank stub, non-200, cross-origin, no response, double heading, silent capture); console
  capture proven to hear planted errors; a deterministic **fault-injection harness** (abort, HTTP 503,
  inline console error) is namespaced, thumbprinted, confined to the placeholder origin, and refused
  for any uncalibrated origin (INFRA-017).
- **Status:** F ✅ (harness-level fault injection proven both directions) | T ⚪ (injecting faults into
  an external application is deferred — ADR-0021).
- **Existing files:** `helpers/health-probe.ts`, `helpers/fault-injection.ts`,
  `tests/smoke/INFRA-008.spec.ts`, `tests/smoke/INFRA-015.spec.ts`, `tests/smoke/INFRA-017.spec.ts`,
  `fixtures/diagnostics.ts`, `reporting/manifest.ts`.
- **Missing work:** none for the standalone harness.
- **Dependencies:** none pre-existing. **Standalone:** yes.
- **Acceptance criteria:** every branch of the production-eligible probes is exercised by a defective
  control; a named fault recipe always describes the same fault and can never be aimed outside the
  placeholder origin.
- **What this means for me:** a green result is trustworthy because the same checks are proven to go
  red when something is actually broken.
- **Gain:** the difference between "passed" and "passed and would have caught it".

---

#### O — Network conditions (**P2**)

- **Why useful:** Slow, lossy or offline network is where UI bugs hide.
- **What QA Lab does:** A deterministic **network-conditioning harness** (offline, slow-3g, fast-3g,
  unconditioned control) shapes traffic with named, thumbprinted profiles, confines conditioning to
  the placeholder origin, records a receipt of what was applied, and is pinned by NETW-001.
- **Status:** F ✅ (conditioning harness implemented and pinned) | T ⚪ (degraded-link checks against a
  real product are deferred — ADR-0021).
- **Existing files:** `helpers/network-conditioning.ts`, `tests/smoke/NETW-001.spec.ts`,
  `test-cases/catalog/network.ts`.
- **Missing work:** none for the standalone harness.
- **Dependencies:** none pre-existing (Playwright route controls). **Standalone:** yes.
- **Acceptance criteria:** a harness spec proves an injected offline/throttled condition reaches the
  page deterministically and the receipt records exactly what was applied.
- **What this means for me:** the Lab can test how an application behaves on a bad connection, with a
  named profile instead of a shared belief about what "slow" means.
- **Gain:** resilience coverage that flat happy-path runs cannot provide.

---

#### P — Business-flow (**P0**)

- **Why useful:** Proving a product's user journeys work end to end is only meaningful against that
  product.
- **What QA Lab does:** Declares the intended surface in the catalog — PROFILE-001, MATCH-001,
  LISTING-001 (planned); no executable business-flow engine exists and none is built speculatively.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0017: business-flow specs are plumbing, not design, the day
  an operator supplies flows; that is outside the standalone definition of done).
- **Existing files:** `test-cases/catalog/cohabit.ts`.
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied external application with real flows. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope; the deferral is recorded (ADR-0017).
- **What this means for me:** the Lab will never report a journey it has not actually walked.
- **Gain:** the qualitative core of QA is reserved, never fabricated.

---

#### Q — Payments (**P1**)

- **Why useful:** Billing failures harm users; refusal paths are CRITICAL-severity.
- **What QA Lab does:** Declares PAY-001 (planned) — unauthorized payment/subscription actions are
  refused with no charge or mutation; documents that payment testing never touches a real provider.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0017: a billing model is a property of an external
  application, and no real provider contact is ever part of the Lab).
- **Existing files:** `test-cases/catalog/cohabit.ts` (PAY-001).
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied billing model and sandbox. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope; the deferral is recorded (ADR-0017).
- **What this means for me:** the Lab will prove the app refuses to charge when it should, never with
  real money.
- **Gain:** billing confidence reserved at the point of greatest user harm, without risk.

---

#### R — Notifications (**P2**)

- **Why useful:** Message/notification delivery and ordering are core to a messaging product.
- **What QA Lab does:** Declares MSG-001 (planned, mutating) — send, delivery, ordering across two
  authenticated sessions.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: two real sessions and a messaging model are a property
  of an external application).
- **Existing files:** `test-cases/catalog/cohabit.ts` (MSG-001).
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied messaging model. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until an external messaging surface is supplied.
- **What this means for me:** deferred with a recorded reason.
- **Gain:** reserves communication-flow coverage without fabricating it.

---

#### S — Maps / location (**P3**)

- **Why useful:** Location-driven products (if any) need geographic coverage; hashing that coverage
  on without a product would be fabrication.
- **What QA Lab does:** nothing — not in the catalog, and nothing invented.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none.
- **Dependencies:** a supplied location surface. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until a real surface exists.
- **What this means for me:** flagged as a likely-but-unconfirmed area, deferred not invented.
- **Gain:** avoids overlooking a likely product pillar without fabricating coverage.

---

#### T — AI / LLM (**P3**)

- **Why useful:** If the product has AI-assisted features, determinism and safety of outputs are QA
  concerns; no assumption is made that it does.
- **What QA Lab does:** nothing — no catalog entries, deliberately no invented contract.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none.
- **Dependencies:** a supplied LLM surface. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until a real surface exists.
- **What this means for me:** the Lab stays ready but won't guess what AI features exist.
- **Gain:** honesty — no fabricated LLM coverage.

---

#### U — Abuse / fraud (**P3**)

- **Why useful:** Marketplace-style products attract abuse; detection worthiness is product-dependent.
- **What QA Lab does:** nothing.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none.
- **Dependencies:** a supplied trust & safety model. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until defined; P3 optional.
- **What this means for me:** on the list, not promised.
- **Gain:** coverage reservation without fabrication.

---

#### V — Rate-limit (**P3**)

- **Why useful:** Correct rate-limiting prevents abuse and user frustration.
- **What QA Lab does:** nothing.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none.
- **Dependencies:** a supplied API surface and limit policies. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a until limits are documented; P3 optional.
- **What this means for me:** deferred until the API exists.
- **Gain:** reserves the area without inventing it.

---

#### W — Dependency / supply-chain (**P2**)

- **Why useful:** The QA Lab's own toolchain is part of the evidence chain; a compromised dependency
  undermines results.
- **What QA Lab does:** pins a minimal dependency set via lockfile and `npm ci`; `audit:deps` runs
  `npm audit --audit-level=high` and is wired into the `ci:static` gate and `qa.yml` (ADR-0008,
  ADR-0014, ADR-0016); the threshold is documented and never lowered.
- **Status:** F ✅ | T —
- **Existing files:** `package.json` (`audit:deps`, `ci:static`, `ci`, `ci:gate`), `package-lock.json`,
  `documentation/ci.md`, `.github/workflows/qa.yml`, `documentation/decisions.md` (ADR-0008, ADR-0014, ADR-0016).
- **Missing work:** none for the framework; proof of a green audit on a runner is Phase 4.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** the static gate includes a dependency audit at a stated severity threshold
  and fails closed on a high-severity finding; the dependency surface stays exactly one
  runtime-adjacent package (`@playwright/test`).
- **What this means for me:** the Lab's own building blocks get checked too, identically everywhere.
- **Gain:** closes the supply-chain entry point with minimal effort.

---

#### X — Secret detection (**P0**)

- **Why useful:** Secrets in a QA repository (tokens, storage state, HAR) are the highest-impact leak.
- **What QA Lab does:** Fail-closed git guard (ADR-0005) refuses certification if any artifact, env
  file, credential store, trace or HAR is tracked; credentials in base URLs stripped before any log;
  manifest structurally omits full URLs; **verify check #14 scans the full git history** for sensitive
  paths and credential-shaped content (ADR-0008, ADR-0016).
- **Status:** F ✅ (file/artifact governance + history scan verified) | T —
- **Existing files:** `scripts/verify-catalog.ts` (`checkTrackedFiles`, check #14), `reporting/manifest.ts`,
  `configuration/env.ts`, `package.json` (`ci:static`), `.github/workflows/qa.yml`,
  `documentation/decisions.md` (ADR-0005, ADR-0008, ADR-0016).
- **Missing work:** none for the core gate; plaintext-secret scanning beyond committed content
  patterns is optional enrichment.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a newly committed `.env` or `storageState` file makes `npm run verify`
  fail; unreadable Git state fails closed; committed secrets in any ancestor are detected.
- **What this means for me:** the Lab is engineered so secret-bearing files cannot be committed, now
  including history.
- **Gain:** structural secret safety plus history-level scanning in the static gate.

---

#### Y — Config validation (**P0**)

- **Why useful:** A mistyped base URL aimed at the wrong host is how suites destroy environments.
- **What QA Lab does:** Fail-fast `loadConfig`; host allowlist mandatory for every non-local
  environment (ADR-0006); production plan-safety abort before any browser starts; config contract
  pinned by HEALTH-003 and INFRA-013; credentials stripped from `baseUrlHost`.
- **Status:** F ✅ | T — (the allowlist-safe targeting is standalone safety machinery).
- **Existing files:** `configuration/env.ts`, `configuration/environments.ts`, `configuration/risk.ts`,
  `configuration/plan.ts`, `tests/smoke/HEALTH-003.spec.ts`, `tests/smoke/INFRA-013.spec.ts`.
- **Missing work:** none for the framework.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** every non-local environment refuses a missing/mismatched allowlist with
  `ConfigurationError`; production can never contain a mutating check.
- **What this means for me:** the Lab cannot accidentally hit the wrong server.
- **Gain:** fail-closed targeting — the core production-safety property.

---

#### Z — Observability / telemetry (**P1**)

- **Why useful:** Knowing what changed between runs and why is what turns test output into decisions.
- **What QA Lab does:** Records environment facts (env-report), browser launch verdicts, run banner
  with environment/safety/reasons, per-run and cumulative history; **adds trend reporting**
  (`npm run trend:report`, `--baseline`, `--since`) and dashboard trend panels (EN/FR) that compare
  the newest execution run against the previous one with an explicitly named baseline basis
  (ADR-0010, ADR-0015).
- **Status:** F ✅ (facts, history, trend, metrics and alert evaluation recorded) | T —
- **Existing files:** `scripts/inspect-environment.ts`, `scripts/probe-browser-launch.ts`,
  `configuration/banner.ts`, `reporting/history.ts`, `reporting/trend.ts`, `scripts/trend-report.ts`,
  `dashboard/server.ts` (`/api/trend`), `dashboard/web/app.js` (`renderTrend`), `dashboard/web/index.html`.
- **Missing work:** none — the metrics store and alerting hooks were delivered as optional Phase 5
  enrichment (ADR-0023, BUILD 2 verified in §3.1) and Phase 10 pins the alert-evaluation decision as
  `METRICS-002` (ADR-0034); delivery stays on-demand and local-only (ADR-0024).
- **Dependencies:** none pre-existing. **Standalone:** yes.
- **Acceptance criteria:** two consecutive runs produce a comparable trend report with a named
  baseline; `--fail-on-failures` gates on the latest execution run; the dashboard shows movement.
- **What this means for me:** the Lab explains whether quality is getting better or worse, not just once.
- **Gain:** the raw evidence for the flake and baseline capabilities below.

---

#### AA — Release gates (**P0**)

- **Why useful:** Gates convert proof into policy: nothing proceeds unless the evidence says so.
- **What QA Lab does:** Zero-exit gates for catalog verification, config validation, preflight,
  browser launchability, production-plan safety, history integrity and an opt-in failure gate on the
  latest execution run.
- **Status:** F ✅ | T —
- **Existing files:** `scripts/verify-catalog.ts`, `scripts/preflight.ts`, `configuration/plan.ts`,
  `configuration/banner.ts`, `helpers/browser-verdicts.ts`, `reporting/history.ts`
  (`evaluateHistoryFailureGate`), `scripts/history-report.ts`.
- **Missing work:** none for the framework.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** each gate exits non-zero on its named failure mode; `npm run ci` is green
  locally and on a runner.
- **What this means for me:** automated checks enforce the safety rules, so rules cannot be skipped
  by accident.
- **Gain:** insurance that the safety and correctness invariants hold mechanically.

---

#### AB — CI/CD (**P0**)

- **Why useful:** The QA Lab's value is realized when it runs unattended on every meaningful change.
- **What QA Lab does:** Defines `qa.yml` (install → browser deps → static → verdicts → preflight →
  all) with artifact upload rules; the sequence is provider-agnostic npm scripts composed by
  `npm run ci` (ADR-0019); the provider is GitHub Actions on a GitHub-hosted `ubuntu-latest` runner
  (ADR-0022).
- **Status:** F ✅ (pipeline defined, provider-agnostic, locally composed, and **verified on a real
  GitHub runner** — run `35365221584`, SUCCESS) | T —
- **Existing files:** `.github/workflows/qa.yml`, `documentation/ci.md`, `package.json` (`ci:*` scripts),
  `documentation/decisions.md` (ADR-0019, ADR-0022).
- **Missing work:** none for the pipeline itself. The real runner execution is **recorded and green**
  (run `35365221584` at commit `7e82ebd`, job "verify and run the suite", GitHub-hosted
  `ubuntu-latest`): browser verdicts recorded for chromium, Firefox and WebKit; policy gate green;
  full suite green; exactly one metadata artifact (`qa-run-metadata`) uploaded — no failure evidence,
  no A3. Open decisions 1, 2 and 4 were resolved by ADR-0022. The final definition-of-done tick and
  close-out remain (not started).
- **Dependencies:** a remote runner and provider choice (resolved — ADR-0022). **Standalone:** yes — CI/browser
  execution is standalone QA-Lab infrastructure, not tied to any external application.
- **Acceptance criteria:** a real runner executes `qa.yml` green with no secrets in the workflow; A3
  artifacts proven absent from uploads. **Met by run `35365221584`** — green, no secrets, and the
  single downloaded artifact proves A0/A1-only uploads.
- **What this means for me:** the Lab will eventually run itself on every change, hands-free.
- **Gain:** continuous, provable regression and safety coverage — the reason this project exists.

---

#### AC — Scheduling (**P0**)

- **Why useful:** Nights and weekends are when breakage goes unnoticed; scheduled runs make it visible.
- **What QA Lab does:** no scheduler exists; the operator guide states this explicitly.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: unattended monitoring is only meaningful against a
  target that warrants around-the-clock attention; the standalone Lab does not require a schedule).
- **Existing files:** `documentation/operator-guide.md` ("No cloud, no scheduler, no notification
  service"), `documentation/ci.md`.
- **Missing work:** none under standalone scope.
- **Dependencies:** none under standalone scope. **Standalone:** no — its value is target-dependent.
- **Acceptance criteria:** n/a under standalone scope; the deferral is recorded (ADR-0021).
- **What this means for me:** the Lab explicitly chooses reliability-by-evidence over
  reliability-by-schedule until a target makes a schedule meaningful.
- **Gain:** a sincere statement that unattended monitoring is not promised without something to watch.

---

#### AD — Synthetic monitoring (**P1**)

- **Why useful:** A health signal that never fails proves nothing, and a health signal that never runs
  is fiction.
- **What QA Lab does:** HEALTH-001..003 — a production-eligible, read-only, restricted-evidence health
  suite, proven able to fail in both directions (INFRA-015), exercised by a production dry-run
  (4/4 green at last record), with every assertion classified verified/partially/unverified/blocked.
- **Status:** F ✅ (suite implemented and placeholder-proven) | T ⚪ (calibrating the assertions
  against a real target's markup is deferred — open decision 5).
- **Existing files:** `test-cases/catalog/health.ts`, `helpers/health-probe.ts`,
  `tests/smoke/HEALTH-*.spec.ts`, `tests/smoke/INFRA-015.spec.ts`, `script qa:health:prod-dry-run`,
  `documentation/health-readiness.md`, `documentation/open-decisions.md` (decision 5).
- **Missing work:** none for the standalone suite; open decision 5 stays recorded until a target
  makes calibration meaningful.
- **Dependencies:** none for the framework. **Standalone:** yes.
- **Acceptance criteria:** the health suite responds to scripted breakage on harness pages; every
  assertion branch is exercised by a control in INFRA-015.
- **What this means for me:** the Lab has an honest, production-safe read-only health signal that is
  exercised on harness pages until something real exists to aim it at.
- **Gain:** honest, continuous, production-safe health signalling that never fabricates a target.

---

#### AE — Test-data generation & cleanup (**P1**)

- **Why useful:** Test environments work only if data is created reproducibly and removed afterwards.
- **What QA Lab does:** Deterministic factories and a dataset fixture create data; each generated
  resource can be recorded as a **lease**; `teardown()` releases every lease and reports how many
  remain; the `qaDataset` fixture auto-teardowns after every test and fails a test that leaves a lease
  behind; separate datasets never share a ledger; `reproduce()` replays the same sequence (ADR-0013).
- **Status:** F ✅ (generation + ownership + teardown verified) | T ⚪ (cleanup of data inside a real
  external environment is deferred — ADR-0021).
- **Existing files:** `test-data/factories/synthetic.ts` (`lease`/`leases`/`release`/`releaseAll`),
  `fixtures/dataset.ts` (`teardown`, `DatasetTeardownReport`), `fixtures/test.ts` (auto-teardown),
  `tests/smoke/DATA-003.spec.ts`, `documentation/decisions.md` (ADR-0013).
- **Missing work:** none for the standalone machinery.
- **Dependencies:** none pre-existing. **Standalone:** yes.
- **Acceptance criteria:** a spec proves a generated dataset marks its ownership; teardown releases
  everything and reports zero remaining; `DATA-003` pins isolation and idempotency.
- **What this means for me:** test data won't pile up and confuse later runs, and a leak is a test failure.
- **Gain:** clean, disposable environments — the precondition for trusting CI results.

---

#### AF — Failure analysis (**P1**)

- **Why useful:** A failure you can triage is a defect you can fix.
- **What QA Lab does:** Reduces failure text to a single truncated line, classifies failures
  (policy/timeout/assertion), links each record to its catalog ID, evidence paths and run id, tracks
  policy violations as their own category; the dashboard surfaces a failures panel.
- **Status:** F ✅ (structured failure records + evidence links; deterministic recurrence) | T —
- **Existing files:** `helpers/failure-text.ts`, `reporting/manifest.ts`, `reporting/run-manifest-reporter.ts`,
  `dashboard/web/app.js` (failures panel).
- **Missing work:** cross-run "first seen / recurring" trending was optional post-completion enrichment, explicitly not part of the standalone definition of done (ADR-0021); it is now **implemented** as the deterministic **BUILD 8.1 recurrence report** (`ADR-0032`, `AF-002`). **BUILD 3 (exact-signature failure clustering) is complete and verified.**
- **BUILD 3 COMPLETE:** deterministic failure clustering via `reporting/failures.ts`, `scripts/failures-cluster.ts`, `AF-001` smoke pin, and `verify-catalog` check #15. Clustering key is `(catalogId, failureClass, normalizedSignature)` with exact-signature matching only. Immutable per-run observations in `reporting/failures/records/<run-id>.json`; derived `cluster-index.json`. Input: `artifacts/run-manifest.json` + `artifacts/history/*.manifest.json`. No partial/fuzzy grouping; clusters describe similarity only, never root cause.
- **BUILD 8.1 COMPLETE:** cross-run failure recurrence derived from the immutable per-run cluster records via `reporting/failure-recurrence.ts` (`buildFailureRecurrence`, `renderRecurrenceReportText`, schema 1, 20-row cap) and `scripts/failure-recurrence-report.ts` (`npm run failures:recurrence`, stdout-only, exit 0 on an empty store, exit 1 on corruption). Every distinct cluster is classified **NEW** (latest run, first observed), **RECURRING** (latest run, 2+ observed runs) or **RECOVERED** (previously observed, absent from the latest run), counted in distinct observed runs (never per-run occurrences, ADR-0011), ordered NEW→RECURRING→RECOVERED then runs/recency/cluster id, and pinned by `AF-002` (including byte-immutability of the source records). The QI dashboard exposes a fail-closed `recurrence` field (EN/FR) per ADR-0032 / ADR-0029. No new store, no writes, advisory only, not in `npm run ci`.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** two runs with the same failing ID produce comparable records; a failing
  record resolves to one catalog ID, its evidence paths and its run id.
- **What this means for me:** when something fails, the Lab says exactly what and points at the proof.
- **Gain:** triage speed and flake groundwork.

---

#### AG — Flake detection (**P1**)

- **Why useful:** A flaky suite destroys trust in every result; flakiness must be measured before it
  is reduced.
- **What QA Lab does:** Counts flakes as passed-after-retry (never as clean passes), disables retries
  by default so flakes are visible, provides a repeat-run script.
- **Status:** F ✅ (measurement exists and is honest) | T —
- **Existing files:** `reporting/manifest.ts` (`flaky`), `playwright.config.ts` (retries 0),
  `package.json` (`qa:smoke:repeat`).
- **Missing work:** flake-rate analytics, per-ID flake history and auto-quarantine are optional
  post-completion enrichment, explicitly deferred (ADR-0021).
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a repeated run exposes a genuinely intermittent spec as flaky.
- **What this means for me:** the Lab distinguishes "really broken" from "flaky again".
- **Gain:** honest green runs — flakiness is a first-class defect.

---

#### AH — Quality analytics (**P2**)

- **Why useful:** Management and engineers need the shape of coverage and history, not just the latest
  run.
- **What QA Lab does:** Coverage vs automation reports, history rollups, execution/invocation
  separation, cumulative totals, **trend reporting** and dashboard trend panels (EN/FR) comparing the
  newest execution run against the previous one (ADR-0010, ADR-0015).
- **Status:** F ✅ (structural reports + trend) | T —
- **Existing files:** `scripts/catalog-report.ts`, `reporting/history.ts` (`buildHistoryReport`),
  `reporting/trend.ts`, `scripts/trend-report.ts`, `dashboard/server.ts` (`/api/trend`),
  `dashboard/web/app.js` (`renderTrend`), `dashboard/web/index.html`, `dashboard/web/app.css`, `scripts/latest-report.ts`.
- **Missing work:** SLO tracking and per-domain defect-density analytics are optional
  post-completion enrichment (ADR-0021).
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a report derives per-domain automation rate and per-week failure trend from
  history; `trend:report` with `--baseline` and `--since` works; the dashboard shows movement.
- **What this means for me:** the Lab explains whether quality is getting better or worse.
- **Gain:** the analytical layer that turns raw runs into decisions.

---

#### AI — Baselines / regression compare (**P1**)

- **Why useful:** "Green" means nothing without comparison to the previous good state.
- **What QA Lab does:** Append-only history, run-vs-plan coverage reconciliation, completeness
  detection, opt-in failure gate scoped to the latest execution run, **trend and baseline comparison**
  (`npm run trend:report -- --baseline=<runId>`, `compareLatestToPrevious`, dashboard `/api/trend`)
  (ADR-0010).
- **Status:** F ✅ (baseline store, reconciliation, trend comparison and BUILD 6 threshold policy) | T —
  (comparison operates on the Lab's own recorded runs).
- **Existing files:** `reporting/history.ts`, `reporting/manifest.ts`, `reporting/trend.ts`,
  `scripts/history-report.ts`, `scripts/history-repair.ts`, `scripts/trend-report.ts`,
  `configuration/artifacts.ts` (retention).
- **BUILD 6 files:** `reporting/trend-policy.ts`, `scripts/trend-policy-report.ts`,
  `tests/smoke/AI-001.spec.ts`, `test-cases/catalog/ai.ts`; **implementation candidate complete,
  freeze-verified by GitHub Actions run 35463894172 (job 105952496113)** (ADR-0028).
- **Missing work:** none for BUILD 6. Deterministic threshold comparison and advisory
   rollback-review policy are implemented; no automatic rollback or run-plan mutation is performed. The Quality Intelligence dashboard section (ADR-0029) renders these signals read-only.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a report contrasts the latest run against an explicit recorded baseline,
   applies the fixed threshold policy, and returns an advisory `rollbackReviewRequired` signal;
   `ai:policy --baseline=<runId>` refuses unknown, zero-test, same-run and newer-than-current baselines.
   The dashboard `/api/quality-intelligence` exposes the same signals.
- **What this means for me:** the Lab shows whether today is better or worse than last week.
- **Gain:** regression visibility, not just pass/fail.

---

#### AI-DASH — Quality Intelligence dashboard (**P0**)

- **Why useful:** The AI policy signals exist but were only accessible via CLI; operators need a visual dashboard view of quality trajectory.
- **What QA Lab does:** Dedicated read-only dashboard section (`#quality-intelligence`) consuming the existing `buildQualityIntelligenceState()` — SLO status, pass-rate change, threshold breaches, rollback-review state, catalog comparison counts, failure gate, and policy health explanation.
- **Status:** F ✅ (dashboard section implemented; EN/FR translations; `/api/quality-intelligence` route) | T — (operates on the Lab's own recorded runs).
- **Existing files:** `dashboard/server.ts` (`/api/quality-intelligence`, `buildQualityIntelligenceState()`), `dashboard/web/app.js` (`renderQualityIntelligence`, `qualityIntelligenceNode`), `dashboard/web/index.html` (`#quality-intelligence`).
- **Missing work:** none — **verified**. The `/api/quality-intelligence` route, its fail-closed
  guards and the dashboard rendering are pinned by `tests/smoke/AI-001.spec.ts` (Builds 6.1–6.5 and
  8.1, incl. metrics, recommendations, risk/anomaly views and recurrence wiring) and by
  `REC-001`/`RISK-001`; the full suite exercised them in the recorded `qa:all` 172/172 on baseline
  `135b8fe`.
- **Dependencies:** none — reuses existing `TrendPolicyReport`, `HistoryFailureGate`, `SLO_TARGET_PASS_RATE_PERCENT`. **Standalone:** yes.
- **Acceptance criteria:** `GET /api/quality-intelligence` returns valid `QualityIntelligenceState`; the dashboard renders the section with SLO cards, policy health, comparison stats, thresholds, and failure gate details.
- **What this means for me:** one glance shows whether quality is trending toward or away from the SLO.
- **Gain:** immediate visual quality intelligence without a separate CLI command.

---

#### AJ — Traceability (**P0**)

- **Why useful:** Every result must resolve to one stable identity that maps to a spec, a record and
  history — otherwise evidence is folklore.
- **What QA Lab does:** Stable canonical IDs, one spec per ID (verifier-enforced), tag binding,
  catalog export mirror, retired-ID registry, manifest and history keyed by ID and run id.
- **Status:** F ✅ | T —
- **Existing files:** `test-cases/domains.ts`, `scripts/verify-catalog.ts`,
  `reporting/manifest.ts` (`catalogIdFromTags`), `test-cases/retired-ids.ts`, `test-cases/export.ts`.
- **Missing work:** none structural.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a run record, its history entry and its dashboard row resolve to the same
  catalog ID without ambiguity.
- **What this means for me:** every result is permanently tied to one named check.
- **Gain:** auditability — the difference between evidence and anecdotes.

---

#### AK — Evidence & audit (**P0**)

- **Why useful:** An audit trail that can be corrupted or silently rewritten has no value.
- **What QA Lab does:** Single-writer, append-only history (INFRA-014); atomic artifact writes;
  fail-closed integrity; explicit repair policy that refuses to guess; A0–A3 classification; A3 never
  uploaded regardless of repository visibility.
- **Status:** F ✅ | T —
- **Existing files:** `reporting/history.ts`, `reporting/history-boundary.ts`,
  `configuration/artifacts.ts`, `tests/smoke/INFRA-{011,014,016}.spec.ts`, `documentation/evidence-history.md`,
  `documentation/ci.md`.
- **Missing work:** none structural; retention window remains an open decision.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a malformed index raises a named integrity error; a dry-run repair removes
  nothing; append-only verified by test.
- **What this means for me:** once evidence is recorded, it cannot be quietly changed.
- **Gain:** a defensible, tamper-evident audit trail.

---

#### AL — Defect handoff (**P2**)

- **Why useful:** QA output that dies in the dashboard never fixes anything; handoff to a tracker
  closes the loop.
- **What QA Lab does:** Produces catalog-ID-keyed failure records with single-line reasons and
  evidence paths; **tracker-neutral defect export** writes a deduplicated JSON + Markdown list
  (`npm run defect:export`, occurrences counted in runs, A1-internal fields only, no provider
  API/credentials/network) under `artifacts/defects/` (ADR-0011), pinned by OPS-003.
- **Status:** F ✅ (records + export verified) | T —
- **Existing files:** `reporting/manifest.ts`, `reporting/defect-export.ts`,
  `reporting/run-manifest-reporter.ts`, `scripts/defect-export.ts`, `tests/smoke/OPS-003.spec.ts`,
  `dashboard/web/app.js`, `documentation/artifact-policy.md` (handling rule 8),
  `configuration/artifacts.ts` (`DEFECT_EXPORTS_DIR`).
- **Missing work:** issue-tracker template integration and live dedupe against a tracker are
  optional enrichment, explicitly outside the standalone definition of done (reserved, ADR-0011).
- **Dependencies:** none pre-existing. **Standalone:** yes.
- **Acceptance criteria:** `npm run defect:export` produces `defects.json` and `defects.md` with
  deduped catalog ids and occurrence counts; JSON and Markdown agree.
- **What this means for me:** a failed check becomes a ready-to-file bug report without copy-paste.
- **Gain:** QA → engineering handoff without manual de-duplication.

---

#### AM — Operator UX (**P0**)

- **Why useful:** A non-developer must be able to run and read the Lab honestly; tooling nobody can
  operate is unused.
- **What QA Lab does:** Read-only dashboard, non-developer operator guide, preflight, honest-reading
  rules, troubleshooting table, plain-language coverage/history.
- **Status:** F ✅ | T —
- **Existing files:** `dashboard/*`, `documentation/operator-guide.md`, `scripts/preflight.ts`.
- **Missing work:** none structural.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a non-developer follows the guide from bare checkout to a read dashboard
  and can tell a green run from a red one.
- **What this means for me:** someone who isn't an engineer can still operate and understand the Lab.
- **Gain:** the Lab stays used — usability is part of correctness.

---

#### AN — i18n (**P2**)

- **Why useful:** The Lab's own operators may be non-English speakers; the dashboard is the operator's
  daily surface.
- **What QA Lab does:** Dashboard UI is fully bilingual EN/FR (switcher, persistence, no reload);
  catalog, docs and reports stay English-only by recorded decision (ADR-0018).
- **Status:** F ✅ (decision recorded in ADR-0018) | T —
- **Existing files:** `dashboard/web/app.js` (`TRANSLATIONS`), `dashboard/web/index.html`,
  `dashboard/web/app.css`, `documentation/decisions.md` (ADR-0018).
- **Missing work:** none; the English-only-content boundary is the recorded decision, not a gap.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** the dashboard renders fully in both languages with persistence; content
  language follows ADR-0018.
- **What this means for me:** the operator sees the dashboard in their own language.
- **Gain:** operator accessibility for the collaboration audience. P2: product-facing i18n is a
  separate row (AY), deferred.

---

#### AO — Self-testing (**P0**)

- **Why useful:** A QA platform that cannot verify its own detection is claiming trust it has not
  earned.
- **What QA Lab does:** Adversarial INFRA specs prove the harness both directions; the guarded test
  object is compiler- and verifier-enforced; unguarded test imports are banned; the verifier guards
  itself.
- **Status:** F ✅ | T —
- **Existing files:** `tests/smoke/INFRA-*.spec.ts`, `fixtures/test.ts`, `fixtures/safety-guard.ts`,
  `scripts/verify-catalog.ts`, `tests/auth-reuse/INFRA-005.spec.ts`.
- **Missing work:** none structural.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** `npm run verify` fails if any spec stops importing the guarded test or
  binds no catalog ID.
- **What this means for me:** the Lab checks its own heartbeat before reporting on anyone else's.
- **Gain:** the property that makes every other green run meaningful.

---

#### AP — Backup & restore (**P2**)

- **Why useful:** History and environment facts are the Lab's memory; losing them loses the audit.
- **What QA Lab does:** **Manifested, verifiable local backup and restore**: every backed-up file is
  recorded with its size and SHA-256; restore verifies first, then writes; existing files are
  preserved unless `--force` exists; path traversal is refused; local-only by design (ADR-0012),
  pinned by OPS-002.
- **Status:** F ✅ (backup/restore implemented and drill-pinned) | T —
- **Existing files:** `reporting/backup.ts`, `scripts/backup.ts`, `scripts/restore.ts`,
  `tests/smoke/OPS-002.spec.ts`, `documentation/decisions.md` (ADR-0012).
- **Missing work:** none structural; a recorded drill on a runner is part of Phase 4.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** a scripted backup restores a history store that passes integrity
  validation intact; corruption is refused; escape and clobber are impossible.
- **What this means for me:** the Lab's memory survives a disk failure.
- **Gain:** continuity of the audit trail, verifiable and local.

---

#### AQ — Disaster recovery (**P3**)

- **Why useful:** A destroyed environment ends the Lab if it cannot be rebuilt.
- **What QA Lab does:** local-first by design; no redundancy. The verifiable local backup/restore
  slice (AP) is the retained core.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: hosted redundancy and a remote recovery destination are
  outside the standalone definition of done).
- **Existing files:** `documentation/evidence-history.md`, `documentation/decisions.md` (ADR-0012),
  `documentation/environment-findings.md`.
- **Missing work:** none under standalone scope.
- **Dependencies:** none under standalone scope. **Standalone:** no — value is provisioning-dependent.
- **Acceptance criteria:** n/a under standalone scope; P3 optional.
- **What this means for me:** the Lab can be rebuilt from backup; everything beyond that is optional.
- **Gain:** resilience of the QA capability itself; optional.

---

#### AR — Machine-readable integrations (**P0**)

- **Why useful:** Dashboards, AI assistants and external tooling must consume results without parsing
  prose or importing TypeScript.
- **What QA Lab does:** Versioned JSON contracts: run manifest (schema v2), catalog export (schema v1),
  env report, browser-launch report; A0/A1-only upload rules; export consistency verified.
- **Status:** F ✅ | T —
- **Existing files:** `reporting/manifest.ts` (`RunManifest`), `test-cases/export.ts`,
  `scripts/inspect-environment.ts`, `scripts/probe-browser-launch.ts`,
  `tests/smoke/INFRA-{006,012}.spec.ts`.
- **Missing work:** none structural.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** each artifact declares a schema version and passes its pinning test.
- **What this means for me:** other tools can talk to the Lab in a documented format.
- **Gain:** integration headroom for dashboards and AI-assisted analysis.

---

#### AS — CLI (**P0**)

- **Why useful:** Every operation must be scriptable and gated by exit codes; a QA platform with a
  GUI-only interface is not a platform.
- **What QA Lab does:** forty-two npm scripts, all exit-code gated: run, smoke, verify, plan,
  probe, preflight, typecheck, catalog/report-export, history/report-repair, latest report, trend,
  defect export, backup/restore, baseline capture, dashboard, metrics record + alert eval, the static
  gate and `ci`/`ci:metrics`, failure clustering and recurrence, flake analytics, SLO report, the
  AI trend/threshold policy report, the three synthetic perf harnesses (`perf:measure`,
  `perf:real-data`, `perf:dashboard`), the parallel-safety proof (`qa:parallel-check`) and its
  projection comparison (`qa:compare-manifests`, ADR-0040), browser install and snapshot update.
- **Status:** F ✅ | T —
- **Existing files:** `package.json` (scripts).
- **Missing work:** none structural.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** every documented command exists, exits non-zero on its failure mode, and is
  listed in the README table without drift.
- **What this means for me:** everything the Lab does is one typed command away.
- **Gain:** composability for the CI/CD capability.

---

#### AT — Dashboard (**P0**)

- **Why useful:** The read surface where operators judge the Lab's truth; it must not lie or obscure.
- **What QA Lab does:** Zero-dependency local read-only server; status cards, latest run with
  completeness/coverage-gap alarms, failures with evidence links, coverage by status and domain,
  history, browsers, environment, next-run configuration, trend panels; bilingual EN/FR.
- **Status:** F ✅ | T —
- **Existing files:** `dashboard/server.ts`, `dashboard/web/app.js`, `dashboard/web/index.html`,
  `dashboard/web/app.css`.
- **Missing work:** none structural (trend panels belong to Z/AH).
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** dashboard renders the latest run live from records, flags incompleteness
  and coverage gaps in red, and serves only recorded evidence.
- **What this means for me:** the truth about the last run is a browser tab away, in plain language.
- **Gain:** transparent, defensible results for non-developer stakeholders.

---

#### AU — Docs & governance (**P0**)

- **Why useful:** Decisions that live only in prose drift; this project's discipline is that decisions
  are enforced or recorded.
- **What QA Lab does:** the documentation set (phases, ADR log, artifact policy, health readiness,
  operator guide, evidence history, decisions, open decisions), the ADR log including the standalone
  scope decision (ADR-0021), and the adding-tests contract.
- **Status:** F ✅ | T —
- **Existing files:** `documentation/*`, incl. `decisions.md` (ADR-0001..0040), `open-decisions.md`,
  `phase-status.md`.
- **Missing work:** none structural; this matrix updates the set.
- **Dependencies:** none. **Standalone:** yes.
- **Acceptance criteria:** every architectural decision is either enforced in code/tests or recorded
  with a stated reversal path.
- **What this means for me:** anyone can tell why the Lab works the way it does.
- **Gain:** the governance discipline that keeps safety properties from eroding.

---

#### AV — Media & photo upload *(overlooked)* (**P2**)

- **Why useful:** Upload behaviour (size, type, moderation boundary) is product-facing.
- **What QA Lab does:** nothing — no catalog entry.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: an upload surface is a property of an external
  application).
- **Existing files:** none.
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied upload surface. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope. Added as an overlooked area.
- **What this means for me:** reserved, deferred and honest.
- **Gain:** covers a likely product pillar as a recorded deferral instead of a silent gap.

---

#### AW — Onboarding & first-run *(overlooked)* (**P2**)

- **Why useful:** First-run flows have the highest drop-off stakes.
- **What QA Lab does:** nothing — no catalog entry.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021).
- **Existing files:** none.
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied onboarding flow. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope. Added as an overlooked area.
- **What this means for me:** reserved, deferred and honest.
- **Gain:** early-impression coverage recorded as a deferral rather than a gap.

---

#### AX — Email & push notifications *(overlooked)* (**P2**)

- **Why useful:** Notification delivery (beyond in-app messaging) is product-facing.
- **What QA Lab does:** nothing beyond the blocked in-app MSG-001 (ADR-0003).
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: delivery is a property of an external application,
  never a real provider).
- **Existing files:** `test-cases/catalog/cohabit.ts` (MSG-001, in-app only).
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied notification model. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope. Added as an overlooked area.
- **What this means for me:** reserved, deferred and honest.
- **Gain:** completes the messaging story as a recorded deferral.

---

#### AY — Target-app i18n *(overlooked)* (**P2**)

- **Why useful:** AN is about the Lab's own UI; how an application localizes is a product-facing check.
- **What QA Lab does:** nothing — no catalog entry.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: localization is a property of an external application).
- **Existing files:** none.
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied locale surface. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope. Added as an overlooked area.
- **What this means for me:** reserved, deferred and honest.
- **Gain:** distinguishes Lab i18n (AN) from product i18n (AY) as a recorded deferral.

---

#### AZ — Offline & multi-device *(overlooked)* (**P3**)

- **Why useful:** State handling across disconnects and devices is a product-facing failure class.
- **What QA Lab does:** nothing — O covers network conditioning on one page; cross-device sync is
  broader and product-shaped.
- **Status:** F ⚪ | T ⚪ (deferred — ADR-0021: a sync model is a property of an external application).
- **Existing files:** none.
- **Missing work:** none under standalone scope.
- **Dependencies:** a supplied sync model. **Standalone:** no — target-dependent.
- **Acceptance criteria:** n/a under standalone scope; P3 optional. Added as an overlooked area.
- **What this means for me:** reserved, not promised.
- **Gain:** a recorded corner of the matrix instead of an invisible gap.

---

## 4. Current implementation map

**The standalone-completion status of every row is the §3 table.** This section records what can be
*verified today* versus what remains, so a finish-line status is never taken for an already-recorded
run.

**Verified standalone machinery today (✅):**

- Orchestration, planning, traceability, gates, safety, privacy/evidence, audit — A, B, G, Y, AA,
  AJ, AK, AO, AR, AS, AT, AU.
- Auth machinery and config contract — E (no-fake-auth, ADR-0003), Y (allowlist, ADR-0006).
- Browser matrix — C: 3×7 matrix defined and structurally enforced (ADR-0001); full 7-profile local
  Chromium matrix enabled (ADR-0009); RESP-001 proves injected viewports reach the page.
- Detection/measurement machinery — J (a11y collectors A11Y-001..026 + RESP-003 floor), K (visual engine), N (fault injection),
  O (network conditioning), F (SEC-001 automated + INFRA-007), AD (HEALTH-001..003 + INFRA-015),
  H/AE (synthetic data + ownership/teardown, ADR-0013).
- Reporting/analytics — Z, AH, AI, AF, AG, AL (defect export, ADR-0011), AP (backup/restore,
  ADR-0012), AN (bilingual dashboard, ADR-0018), W, X (static gates, ADR-0008/0014/0016).
- Performance — L: synthetic, real-data and dashboard-route harnesses over the Lab's own engines and
  the hardened regression decision/gating layer (Builds 1-4, ADR-0035..0038, PERF-001..005),
  on-demand and evidence-local.
- Accessibility — J: dependency-free collectors A11Y-001..026 and the shared RESP-003 floor,
  two-directionally sharp over repository-owned furniture (Phase 12 Builds 1-3 complete and verified,
  ADR-0039; extended by Phase 15 Builds 15.1 and 15.3-15.9).
- Local API surface — a read-only, GET-only JSON contract over the repository-owned placeholder
  `/api/*` routes (API-002, API-003, `helpers/api-contract.ts`); no external API harness.
- AB — pipeline defined and locally composed (ADR-0019), **and verified on a real GitHub runner**:
  run `35365221584` at commit `7e82ebd` reported SUCCESS with one metadata artifact (ADR-0022).

The catalog holds **85 entries (74 automated, 74 spec files)** — the remaining 11 are non-automated
(2 manual by design — AUTH-002, A11Y-009 — and 9 blocked with machine-checkable gate conditions and
owning ADRs: the eight target-dependent entries in `test-cases/catalog/cohabit.ts` plus A11Y-010).
The executed phase route is recorded in `documentation/phase-status.md`:
Phase 3 certified (2026-09-19, `npm run ci` green, `qa:all` **98/98**), Phase 4 frozen on its
runner-verified baseline `5a5451a`, Phase 5 freeze-verified on `9612f60`, Phase 6/6.5 verified on the
dashboard baseline `98cedac` (`qa:all` **161/161** at 6.5), Phase 7 certified/frozen on `98cedac`
(WS-1..WS-10 PASS), and Phase 8.1 complete on baseline `135b8fe` (`qa:all` **172/172**, 0 failed, 0
skipped). Phase 9 (visual regression) is complete and verified — pinned by VISUAL-002 and RESP-002
with 10 committed reference snapshots (ADR-0033); Phase 10 (automated coverage expansion, ADR-0034)
is complete and verified — catalog 50/41/9/41, `qa:all` **189/189**, `metrics:alerts` no alerts fired.
Both are recorded in `documentation/phase-status.md`. Phase 11 (performance, ADR-0035..0038) is complete across Builds 1-4 (catalog 55/46/9/46, PERF-001..005). Phase 12 (advanced accessibility, ADR-0039) is **COMPLETE across Builds 1-3**, catalog 70/59/11/59: A11Y-002..008 + RESP-003 verified at Build 1 (typecheck PASS, verify PASS (65/54/11/54), `qa:smoke --grep "@A11Y|@RESP-003"` PASS (9/9), `qa:all` PASS (240/240, 239+1, 0 failed/0 timed out/0 skipped/0 policy violations), black-background contrast correction PASS, `audit:deps` PASS (0 vulnerabilities), `git diff --check` PASS), A11Y-011..013 at Build 2, and A11Y-014/015 at Build 3. The Build 2 and Build 3 gates that were operator-pending at authoring time (a wedged authoring shell) were **subsequently executed and recorded green in Phase 13**. Phase 13 (final QA audit and freeze) is **COMPLETE / FROZEN** on implementation baseline `5018c9d` with `qa:all` **245/245**, `verify` 70/59/11/59, `perf:real-data` and `perf:dashboard` exit 0, `audit:deps` 0 vulnerabilities and `git diff --check` PASS. Phase 14 (parallel-safety hardening, ADR-0040) is **FROZEN**: `workers: 1` preserved locally in `playwright.config.ts`, CI raised to `--workers=2` by the sanctioned CLI override, gated on committed Firefox/WebKit `*-linux` baselines (`43d441a`) and recorded green three-browser serial run `36380511181`, with parallel runs `36384075174` and `36384612149` both 687/687 and byte-identical projections; catalog 71/60/11/60 with INFRA-018. Phase 15 (touch & API surface QA) is complete and verified across Builds 15.1-15.9, adding A11Y-016..026 and API-002/003 and reaching catalog 84/73/11/73. Phase 16 (guided first-run & safe-run trigger) is **COMPLETE / FROZEN** at `acf82b5`, adding the readiness/smoke-run/cancel endpoints pinned by OPS-004 and reaching the current catalog **85/74/11/74** with `qa:all` 271 total / 267 passed / 0 timed out / 0 skipped; its release-candidate gate was
locally verified. A GitHub Actions run **does** exist against the v1.0.0 line — `CHANGELOG.md` records
run `36979733180` on commit `efd6c672` at 747 passed / 12 failed — and its recorded verdict is
**CI is NOT green**; see the known open item below. Earlier recorded green
gates: smoke 48/48 and production dry-run 4/4 (Phase 2, verified 2026-09-15).

**Known open item, recorded and not a phase goal:** four visual assertions (`RESP-002` and the three
`VISUAL-002` cases — `default`, `details-expanded`, `echo-submitted`) diverge from the committed
CI/Linux reference baselines introduced at `43d441a`, at roughly 12.7k–13.8k differing pixels
(12,715 / 12,715 / 13,786 / 13,342). **The one run that exists on the v1.0.0 line is NOT green, and
no CI verdict of any kind is recorded for the tagged commit.**
`documentation/phase-status.md` (Phase 16 final close-out) records the local `qa:all` result as 271
total / 267 passed / **4 failed**, and `CHANGELOG.md` records GitHub Actions run **`36979733180`** on
commit `efd6c672` as **747 passed / 12 failed** — the same four specs failing across
**Chromium, Firefox and WebKit** (4 × 3), with the explicit verdict that CI is not green. The
divergence is therefore reproduced **both locally and in CI**; it is not a local-only condition.
Earlier CI evidence is preserved and means something narrower: run **`36380511181`** on `43d441a` was
the recorded **green three-browser serial run**, establishing that the committed `*-linux` baselines
matched that CI environment **at that commit** — not that CI is green on the v1.0.0 line. The
reflog orders these two runs: `43d441a` (entry 50) precedes `efd6c672` (entry 86) on `master`.

Root cause is **recorded in part, unresolved in part**. Recorded: the baselines were captured in the
CI/Linux environment at `43d441a` and local rendering differs by environment. Unresolved: that alone
does not explain the same four specs failing on the CI runner across all three engines. A
**stale-baseline explanation — a placeholder-page change after `43d441a` making the committed
baselines outdated in every environment — is recorded as a hypothesis only**, not as fact, because no
repository document records a harness-page diff between those commits.

**Reconciled in Phase 17.3.** `documentation/phase-status.md` ("GitHub Actions: NOT YET RUN on the
frozen tree") and `CHANGELOG.md` (run `36979733180`) were long read as two mutually exclusive claims
about the same commit. They are not in conflict. The `v1.0.0` tag points at
**`f36e57b2e04f58da450b7a151c7133abaac82074`** (`.git/refs/tags/v1.0.0`, a lightweight tag), whereas run
`36979733180` ran against **`efd6c67235bd5fd0b31aaa1c512344d46fb1c432`** — a **different** commit,
three commits behind `master` HEAD `9d288c1a`. The run therefore did **not** execute against the tagged
commit, and the CHANGELOG's "freeze commit" wording for `efd6c672` is not supported by the tag. The
**ancestry** between `f36e57b2` and `efd6c672` remains **undetermined** — the tagged commit appears in
no reflog entry and its object could not be decompressed — so whether the Phase 16 bullet was stale is
still open and no claim is made either way. Neither record is retracted; no CI-green claim is valid
under either. Evidence table: `documentation/phase-status.md` §"Phase 17.3".

No snapshot was altered and no visual test was weakened, skipped or hidden to mask any of these
failures — recorded consistently in `documentation/phase-status.md` (Phase 15 Builds 15.1–15.9 and
Phase 16) and in `CHANGELOG.md`. The four are formally registered as accepted failures in
`documentation/accepted-failures.md` (Phase 17.2), owned by the QA Lab operator with recorded
re-review triggers. Registering them is governance of a known divergence; **it is not a green CI
result and does not change the frozen release.**

**Deferred by recorded decision today (⚪):** D (ADR-0020); P, Q, E-real-login (ADR-0017, ADR-0003);
J axe-core (ADR-0002/0007); E/F/AD real-signal calibration (ADR-0003/ADR-0017, open decisions 5–6);
C Firefox/WebKit translation to a runner (ADR-0001); I, M, R, S, T, U, V, AC, AQ, AV, AW, AX, AY,
AZ (ADR-0021); L's real-target dimension stays deferred (ADR-0021) while its synthetic framework is
IMPLEMENTED (ADR-0035); the target-dependent deferrals that remain under ADR-0021; Phase 5 is governed by ADR-0023.

**Phase 4 verification status:** Firefox/WebKit launch verdicts on a real runner and execution of `qa.yml` are **recorded** (run `35365221584`, SUCCESS); open decisions 1, 2 and 4 are resolved (ADR-0022). **Phase 4 close-out is complete; no Phase 4 work remains.**

---

## 5. Remaining standalone work

Everything below is finite, standalone QA-Lab work. Rows deferred by ADR (see §6) are **not**
"missing": there is no scheduleable work with no target.

**Phase 3 (certified, 2026-09-19):** recorded — a green full `npm run ci` whose planned coverage
reconciled with execution; `qa:all` **98/98** (0 failed, 0 timed out, 0 skipped, 1/1 setup task, 0
policy violations); NETW-001, VISUAL-001, OPS-001..003, DATA-003, INFRA-017, trend report
(`--baseline`, `--since`), defect export, backup/restore drill and dashboard trend panels EN/FR all
exercised in the recorded run. **No Phase 3 work remains.**

**Phase 4 — CI/CD activation (standalone infrastructure):**

- Open decisions 1, 2, 4 (retention, visibility, provider) are **resolved** — ADR-0022.
- `qa.yml` has **executed on a real runner**: run `35365221584` at commit `7e82ebd` (job "verify and
  run the suite", GitHub-hosted `ubuntu-latest`), **SUCCESS** — browser launch verification passed,
  policy gate passed, full suite green.
- Chrome/Firefox/WebKit launch verdicts are **recorded on the runner** (ADR-0001's condition met;
  verdicts in `env/browser-launch-report.json`).
- A0/A1-only uploads are **proven on the runner**: the green run produced exactly one artifact
  (`qa-run-metadata` → `run-manifest.json`, `env/browser-launch-report.json`, `results/results.json`)
  and no failure-evidence artifact.

Phase 4 close-out is complete; the frozen Phase 4 baseline is recorded in `documentation/phase-status.md`.

Phase 5 is now recorded as an **optional standalone enrichment phase** under ADR-0023. Builds Z, AF, AG, AH, and AI are complete and freeze-verified; they remain post-completion enrichment and never form part of the Phase 4 definition-of-done.

**Phase 6 / 6.5 (QI dashboard, baseline `98cedac`), Phase 7 (certified / frozen on `98cedac`), and
Phase 8.1 (failure recurrence, baseline `135b8fe`) are complete and recorded in
`documentation/phase-status.md`; the Phase 8.2 close-out reconciles this matrix to that executed
route. Remaining standalone work as of the Phase 8.2 close-out: **none** — the build order in §8 was
exhausted and its endpoint was declared reached.**

**That endpoint is a historical statement, not a claim about the current tree.** Phases 9-16 were
executed afterwards under `documentation/phase-status.md`, each under the release-blocking
justification that the Phase 13 freeze requires for post-freeze changes: Phase 9 visual regression
(ADR-0033), Phase 10 coverage expansion (ADR-0034), Phase 11 performance (ADR-0035..0038), Phase 12
advanced accessibility (ADR-0039), Phase 13 final audit and freeze at `5018c9d`, Phase 14
parallel-safety hardening (ADR-0040), Phase 15 touch & API surface QA (A11Y-016..026, API-002/003),
and Phase 16 guided first-run and safe-run trigger (OPS-004) at `acf82b5`. Phases 18.1-18.4
(post-freeze engine unification, ADR-0041) are implemented in the working tree: deterministic
recommendation identity, dashboard alert delegation, fail-closed Signal<T> contract, and eight
slices unifying duplicated QI/reporting logic into single engines. **Phase 19 (Observatory
Read-Only Service, ADR-0042) is approved and planned:** a read-only `/api/observatory` surface
projecting existing evidence through the Phase 18.4 engines, with no new datastore, no writes,
and no external targets. Work that is still to be done is **not** claimed here: §10 separates
the executed documentation-only Phase 17.1-17.3 governance from the future capability that remains.

**Explicitly out of scope — deferred, not planned:** all T ⚪ rows in §3 (real application journeys,
APIs, headers, billing, messaging, load, monitored schedules, uploads, localisation, offline sync).
See ADR-0021 and the individual ADRs named in §6.

---

## 6. Deferred capabilities

Every deferral has a recorded decision, so a fresh reader knows why:

| Capability | Decision | Recorded in |
|---|---|---|
| D — API harness | no speculative API harness; domain reserved | ADR-0020 (`decisions.md`) |
| P — business-flow, Q — payments, E — real sign-in | no speculative implementation of product flows, billing or fake login | ADR-0017, ADR-0003 (`decisions.md`) |
| J — full WCAG scanner (axe-core) | dependency-free collectors (A11Y-001..026) stay the foundation; the real-page scan gate is recorded as A11Y-010 | ADR-0002, ADR-0007 (`decisions.md`), ADR-0039 |
| C — Firefox/WebKit local execution | assigned to remote/CI host; locally Chromium only | ADR-0001 (`decisions.md`) |
| C — real-product responsive/layout checks | no external application in this product's scope | ADR-0021 (`decisions.md`) |
| F — SEC-001 production calibration | SEC-001 stays non-production-eligible until baselines match a real target | open decision 6 |
| AD — health-assertion calibration | assertions stay placeholder-proven until a target supplies real markup | open decision 5 |
| E — auth-reuse against real environments | `COHABIT_AUTH_REUSE` can never unlock anything today | ADR-0003 (`decisions.md`) |
| I, M, R, S, T, U, V — external-data/product checks | meaningful completion requires an external SUT/provider; none in scope | ADR-0021 (`decisions.md`) |
| L — real-target performance baselines/traffic | synthetic measurement of the Lab's own engines is IMPLEMENTED (PERF-001/002, ADR-0035); real-target timing/baselines remain target-dependent | ADR-0021 + ADR-0035 (`decisions.md`) |
| AC — scheduling | unattended monitoring has no target; not required for completion | ADR-0021 (`decisions.md`) |
| AQ — hosted disaster recovery | local-first by design; backed by verifiable backup/restore (AP) | ADR-0021 (`decisions.md`) |
| AV, AW, AX, AY, AZ — overlooked product areas | require an external application's surfaces | ADR-0021 (`decisions.md`) |
| AF/AG/AH/AI/Z enrichment (clustering, quarantine, SLO, threshold policy, metrics/alerting) | complete standalone post-completion enhancements; not definition-of-done | ADR-0023 (`decisions.md`) |
| Post-freeze standalone phases 9-16 | executed and recorded post-Phase 13 freeze under its documented release-blocking justification; not part of the Phase 8.2 definition-of-done | ADR-0033..0040 (`decisions.md`), `phase-status.md` |
| Artifact retention window (14 days) | resolved — 14 days, re-review trigger recorded | ADR-0022 (was open decision 1) |
| Repository visibility | resolved — private | ADR-0022 (was open decision 2) |
| CI provider | resolved — GitHub Actions, GitHub-hosted `ubuntu-latest`; runner run verified (`35365221584`) | ADR-0022 (was open decision 4) |

The framework half of the Lab is deliberately **complete without any of these**. The deferrals are
decisions, not omissions: every affected catalog entry is planned/manual/blocked, and no
placeholder-derived claim is made about any application the Lab has not tested.

---

## 7. External-target dimension

Capabilities whose value exists only against a real external system-under-test or provider are
**deferred by ADR**, never marked red, and never described as a future integration. The T column in
§3.1 is the only place this dimension is scored: it is `--` (not applicable) for Lab-internal
capabilities, and ⚪ (deferred with a recorded reason) for target-dependent ones.

The Lab's ruling, unchanged: a check with no real contract is a fabricated one. These domains stay
catalogued (planned/manual/blocked) instead of invented, and nothing here depends on an unnamed
future system.

---

## 8. Recommended build order — finite and now executed

Ordered to **minimize rework** (framework first, then platform activation, then close-out). Each
phase ends at a verifyable checkpoint. **The endpoint of this original order was the close-out phase,
after which the matrix was declared closed — reached at the Phase 8.2 close-out on baseline `135b8fe`.
Phases 9-16 were subsequently executed and recorded without reopening that endpoint; they are listed
at the end of this section as post-freeze standalone work, and everything still to be built is Phase
17+ future capability (§10).**

### Phase 3 — Framework completeness · CERTIFIED

Phase 3 work is certified (2026-09-19): expanded Chromium viewport matrix (ADR-0009), visual-regression engine
(VISUAL-001), network-conditioning harness (NETW-001), fault-injection harness (INFRA-017), trend
reporting (OPS-001), defect export (OPS-003), backup/restore (OPS-002, ADR-0012), synthetic-data
ownership/teardown (DATA-003, ADR-0013), bilingual dashboard (ADR-0018), secret-history scanning
(check #14, ADR-0016), dependency audit in the static gate (ADR-0008) — all exercised in a single
green `npm run ci`.

**Certified 2026-09-19:** `npm run ci` green on this host — `qa:all` **98/98** (0 failed, 0 timed
out, 0 skipped, 1/1 setup task, 0 policy violations); all Section C gate items PASS
(`phase-status.md`). Firefox/WebKit launch verdicts remain deferred to the CI execution host by
ADR-0001 — complete-on-CI, not missing.

**Checkpoint (met, 2026-09-19):** recorded green `qa:all` whose coverage reconciled with the plan;
every P0/P1 F column reads ✅ or ⚪-by-ADR in §3.

### Phase 4 — CI/CD activation

Open decisions 1, 2 and 4 are resolved (ADR-0022). `qa.yml` has **executed on a real runner**
(`35365221584` at commit `7e82ebd`, job "verify and run the suite", GitHub-hosted `ubuntu-latest`,
**SUCCESS**): verdicts for chromium, Firefox and WebKit are recorded, the policy gate passed, and the
full suite is green. The green run's single downloaded artifact (`qa-run-metadata` →
`run-manifest.json`, `env/browser-launch-report.json`, `results/results.json`) proves A0/A1-only
uploads with no failure evidence and no A3. See `documentation/phase-status.md` for the full record.

**Checkpoint:** three-browser green on the runner — **met** (run `35365221584`); no secrets and no A3
in uploads — **met** (exactly one metadata artifact on the green run). "History evidence present from
unattended runs" is not asserted here: only one run is recorded and it was operated, not
scheduled (AC itself is deferred by ADR-0021).

**Close-out preparation (this step, documentation only):** stale/contradictory documentation is made
current and the final local verification runs against the cleaned tree. The **candidate freeze
commit** is the revision containing the documentation cleanup once local verification is green; it
must then receive a successful GitHub Actions run, and **that commit/run becomes the frozen Phase 4
baseline**, which the later close-out record documents in `documentation/phase-status.md`. This is
not circular: the candidate is named first, the run executes against it, and only then is the
committed baseline recorded.

### Close-out

- Audit every row of this matrix: status must be ✅ or ⚪-by-ADR; no P0/P1 row may be red. — **executed at the Phase 8.2 close-out; audit clean.**
- Tick the definition-of-done checklist (§9). — **executed at the Phase 8.2 close-out; 12/12 ticked.**
- Update `documentation/phase-status.md` and record the close-out, documenting the frozen Phase 4
  baseline (candidate freeze commit + its successful GitHub Actions run). — **executed; the Phase 4
  freeze baseline `5a5451a` (run `35372685579`) and the completion baseline `135b8fe` are recorded.**

**Endpoint (reached, Phase 8.2):** every row of this matrix is ✅ or ⚪-by-ADR, no P0/P1 row is red,
and every checkbox in §9 is ticked — verified at the Phase 8.2 close-out on completion baseline
`135b8fe` (recorded gate evidence in `documentation/phase-status.md`, Phase 8). The Lab became
**complete as a standalone QA product** at that point; at that time, changes from there were framed
as product-driven maintenance of the QA platform, not roadmap. **Phases 9-16 later superseded that
framing in practice** and are recorded below; that supersession does not retroactively change what
Phase 8.2 certified.

**Phase 5 (optional, recorded in ADR-0023):** post-completion standalone enrichment
(caching → metrics/alerting → failure clustering → flake analytics → SLO/defect-density
→ threshold/rollback policy). Provider-agnostic, P-deferred, never definition-of-done. — **executed
and freeze-verified (baseline `9612f60`).** External-application integration, scheduling, and open
decisions 5–6 remain ⚪-by-ADR and are not reopened by this phase.

**Executed route after the Phase 4 freeze** (all recorded in `documentation/phase-status.md`, all
verified, none reopening the definition-of-done):

- **Phase 5 · FREEZE-VERIFIED** — optional enrichment (ADR-0023), all six ordered builds complete
  (SCRIPT 1 CI caching → Z metrics/alerting → AF failure clustering → AG flake analytics →
  AH SLO / defect-density → AI trend/rollback policy), baseline `9612f60`, runner check `35463894172`.
- **Phase 6 · COMPLETE** — Quality Intelligence dashboard, Builds 6.1–6.5 (SLO policy/report,
  metrics history, deterministic recommendations `REC-001`, risk/anomaly views `RISK-001`, visual
  intelligence incl. heatmap, sparklines and EN/FR), `qa:all` **161/161** at canary baseline `98cedac`.
- **Phase 6.5 · COMPLETE** — dashboard hardening (ADRs 0028–0030), server/specification gap closure.
- **Phase 7 · CERTIFIED** — Launch Readiness verification/certification phase,
  checks WS-1..WS-10 **PASS**, certified and frozen on baseline `98cedac`.
- **Phase 8.1 · COMPLETE** — deterministic cross-run failure recurrence (AF-002, ADR-0032):
  `reporting/failure-recurrence.ts`, `npm run failures:recurrence`, EN/FR QI subsection; verified on
  baseline `135b8fe`, `qa:all` **172/172**.
- **Phase 8.2 · COMPLETE** — completion close-out: this matrix reconciled, final gate recorded, §9
  re-ticked, endpoint declared reached on baseline `135b8fe`.

**Executed route after the Phase 13 freeze** (standalone work permitted only under the freeze's
documented release-blocking justification; all recorded in `documentation/phase-status.md`):

- **Phase 9 · COMPLETE** — visual regression (ADR-0033): VISUAL-002 and RESP-002 pinned by 10
  committed reference snapshots.
- **Phase 10 · COMPLETE** — automated coverage expansion (ADR-0034): catalog 50/41/9/41, `qa:all`
  **189/189**, `metrics:alerts` fired no alerts.
- **Phase 11 · COMPLETE** — performance harnesses (ADR-0035..0038), Builds 1-4: PERF-001..005,
  catalog 55/46/9/46.
- **Phase 12 · COMPLETE** — advanced accessibility (ADR-0039), Builds 1-3: A11Y-001..015,
  catalog 70/59/11/59, `qa:all` **240/240** at Build 1. The Build 2 and Build 3 gates that were
  operator-pending when this matrix was first written were executed and recorded green in Phase 13.
- **Phase 13 · COMPLETE / FROZEN** — final QA audit and freeze on implementation baseline `5018c9d`:
  `qa:all` **245/245**, `verify` 70/59/11/59, `perf:real-data` and `perf:dashboard` exit 0,
  `audit:deps` 0 vulnerabilities, `git diff --check` PASS. This is the phase that froze the release.
- **Phase 14 · FROZEN** — parallel-safety hardening (ADR-0040): `workers: 1` preserved locally in
  `playwright.config.ts`, CI raised to `--workers=2` only via the sanctioned CLI override; gated on
  committed Firefox/WebKit `*-linux` baselines (`43d441a`) and a recorded green three-browser serial
  run `36380511181` (commit `43d441a`); parallel runs `36384075174` and `36384612149` both **687/687**
  with byte-identical projections; catalog 71/60/11/60, adding INFRA-018.
- **Phase 15 · COMPLETE** — touch & API surface QA, Builds 15.1-15.9: A11Y-016..026 (touch-target,
  `aria-invalid`/`aria-errormessage`, frame names, selection state, `aria-current`, required/disabled
  agreement, `autocomplete` tokens) and the local read-only GET-only API contract API-002/003
  (`helpers/api-contract.ts`); catalog 84/73/11/73.
- **Phase 16 · COMPLETE / FROZEN** — guided first-run and safe-run trigger at `acf82b5`: the
  readiness, smoke-run and cancel endpoints pinned by OPS-004; catalog **85/74/11/74**; local `qa:all`
  271 total / 267 passed / 4 failed (only the four known visual divergences), 0 timed out, 0 skipped.
  Its release-candidate gate was locally verified. A GitHub Actions run against the v1.0.0 line
  **does exist** — `CHANGELOG.md` records run `36979733180` on commit `efd6c672` at 747 passed /
  12 failed — and the recorded verdict is **CI is NOT green**, so no CI-green claim is made for that
  line. Phase 17.3 established against the tag ref that `efd6c672` is **not** the commit `v1.0.0`
  points at (`f36e57b2`), so the run did not execute against the tagged commit; the ancestry between
  the two remains undetermined. The four-spec visual divergence described in §4 is registered in
  `documentation/accepted-failures.md` (Phase 17.2).

---

## 9. Definition-of-done checklist

The QA Lab is complete when **every** checkbox holds — and every item is a standalone QA-Lab
requirement. Nothing in this checklist names an external application.

**All 12 definition-of-done items are satisfied and were re-ticked at the Phase 8.2 close-out on
completion baseline `135b8fe`.** Items 11 and 12 were first completed and recorded in the Phase 4
close-out (frozen baseline `5a5451a`, GitHub Actions run `35372685579`, SUCCESS); Phases 5–16
delivered optional enrichment, verification and post-freeze standalone phases that **never alter the
definition-of-done** (ADR-0023, ADR-0032, and the Phase 13 freeze's release-blocking justification).
This checklist is therefore still ticked 12/12 and no item is reopened by Phase 17.1.

- [x] `npm run ci` (typecheck, verify, dependency audit, browser verdicts, policy gate, full suite)
      passes **on a real runner** — run `35365221584`, job "verify and run the suite", GitHub-hosted
      `ubuntu-latest`, SUCCESS.
- [x] launch verdicts recorded on the CI host for chromium, Firefox **and** WebKit; matrix coherence
      invariant green on the runner — `probe:browsers` and the policy gate green on run `35365221584`;
      verdicts in the downloaded `env/browser-launch-report.json`.
- [x] all seven locally-enabled Chromium viewport profiles pass the RESP-001 injected-viewport
      assertion; `qa:all` stays bounded (no per-viewport spec duplication).
- [x] a fully green suite ran against the Lab's own harness and its plan coverage reconciled with
      execution (no completeness or coverage gap); the run is recorded with evidence per policy.
- [x] the static gate is proven on the runner with secret-history scanning (verify check #14) and a
      dependency audit at the stated severity, both fail-closed — `ci:static` green on run
      `35365221584`; the fail-closed failure modes remain proven locally on the identical gate code.
- [x] history store single-writer + append-only verified (INFRA-014); a backup/restore drill
      succeeded (OPS-002).
- [x] trend report (`--baseline`, `--since`) and defect export (OPS-003) exercised in a recorded run;
      dashboard trend panels render in EN/FR (ADR-0018).
- [x] flake analytics can surface a reproducible intermittent spec (AG); fault-injection and network
      conditioning are proven deterministic and confined (INFRA-017, NETW-001).
- [x] no surface of the pipeline or suite touches a real external application, a real provider, or a
      chargeable service; payment testing has no surface that could reach a provider.
- [x] every P0/P1 capability is ✅ or ⚪ with a recorded ADR; no row in §3 is left red and none hides
      "blocked on an unnamed input".
- [x] operator brings up the Lab from a bare machine (quick-start) and reads the dashboard honestly
      (AM).
- [x] this matrix is current; `phase-status.md` records the close-out; this checklist is fully ticked.

---

## 10. Phase 17+ — executed governance and future capability

Rows marked **executed** are documentation-only governance: they changed no test, no snapshot, no
configuration and no gate, and none of them grants a ✅ to any row of §3. Rows marked **not started**
record intent only — nothing there is built, verified or catalogued, and no ADR for them has been
accepted: per Phase 13's freeze, new standalone work needs a recorded decision with its justification
before it is planned. This section exists so a fresh reader can tell *executed governance* apart from
*deliberate future intent*, *implemented capability* and *missing work*.

| Item | Intent | Current status | Gate before it can be planned |
|---|---|---|---|
| Phase 17.1 — matrix reconciliation | reconcile this matrix's counts, ADR range and phase route with the recorded repository state, preserving Phase 8.2 history | **executed** (documentation only) | — |
| Phase 17.2 — accepted-failure register | register the four known visual divergences (`RESP-002`, three `VISUAL-002` cases) as accepted failures, with owner, scope and re-review triggers, in `documentation/accepted-failures.md` | **executed** (documentation only) | — |
| Phase 17.3 — frozen-tree CI record reconciliation | reconcile the `phase-status.md` / `CHANGELOG.md` disagreement about the frozen tree's CI state against the actual Git tag and history, as one internally consistent account | **executed** (documentation only) | — |
| Phase 17.4+ | not defined here | **not started** | to be defined; no work implied |
| Observatory read service | a read-only projection over evidence already collected (runs, catalog, metrics, baselines) | **implemented** (ADR-0042; Phase 19 BUILD 1–3 COMPLETE) | — |
| Phase 20 — Observatory dashboard surface | one read-only `#observatory` dashboard section projecting the existing six `/api/observatory/*` endpoints; client is projection/render-only, no recomputation; `Signal<T>` states rendered per panel; EN/FR copy only, identifiers untranslated | **implemented** (ADR-0043; `OBS-004` cataloged and verified) | OBS suite 45 passed; full suite 354 passed / 4 accepted visual divergences / 0 timed out / 0 skipped / 0 policy violations |
| Alerting v2 | delivery of existing metric-alert verdicts through a channel with durable, deduplicated state | **not started** | channel and ownership decision; must not become a chargeable/external dependency |
| AI policy adapter seam | the existing deterministic `ai:policy` report gains an adapter boundary, keeping its verdict non-authoritative | **not started** | ADR recording that AI output stays advisory and never gates a pass |
| Digital Twin | a **read-only evidence projection** of the Lab's own recorded state — never an authoritative domain model, never a second source of truth | **not started** | explicit read-only and single-source-of-truth ADRs, plus reconciliation against `phase-status.md` |
| Real Cohabit target binding | the 9 blocked catalog entries become executable only if a target and real markup are supplied | **blocked** | supplied target plus open decisions 5 and 6; remains ⚪-by-ADR until then |

Registering the four divergences as accepted failures is **governance of a known visual divergence**.
It is not a green CI result, it does not suppress any test, and it does not change the `v1.0.0`
release. No CI verdict of any kind is recorded for the tagged commit: the one run that exists on this
line (`36979733180`) was **not green** and targeted a different commit (§4).

Phase 17.3 changed documentation only and moved no row of §3. It reconciled the two CI records
against the tag ref rather than by editing either: `v1.0.0` → `f36e57b2e04f58da450b7a151c7133abaac82074`,
run `36979733180` → `efd6c67235bd5fd0b31aaa1c512344d46fb1c432`, different commits. The ancestry between
them is still undetermined, so the one residual question Phase 17.3 could not close — whether the Phase
16 "NOT YET RUN on the frozen tree" bullet was stale — is left explicitly open rather than answered by
guesswork. Full evidence table in `documentation/phase-status.md` §"Phase 17.3".

Binding remains information-gated: the entity-topology and reconciliation decisions the twin would
depend on stay deferred until a real target supplies real markup and signals.

---

## Appendix A — Status vocabulary

Only these terms are used (see §intro for definitions):

- ✅ IMPLEMENTED — built, wired, verified.
- 🟡 PARTIAL — verified foundation, defined gap.
- 🔴 MISSING — no evidence.
- ⚪ DEFERRED — deliberate, ADR-recorded postponement.

`--` in the *External target* column means the axis is not applicable (Lab-internal capability), not
a status. The external-target axis is scored only where the capability is inherently
target-dependent; those are ⚪ by ADR, never a future integration.

## Appendix B — Evidence index (file → capability)

**How to read this index.** Entries are grouped by capability area, and a phase-specific entry sits
next to the area it belongs to with its phase named. Within an entry, **`specs:`** is test evidence —
the executable specs that actually run a capability; **`fixtures:`** is repository-owned harness
furniture or data factories; and **`implementation:` / `reporting:` / `scripts:`** is the code under
test or the machinery that produces evidence.

**Indexing is not a status.** Appearing in this index says only where the evidence lives. It grants no
✅, ⚪ or any other §3 status, and it never implies that a capability is implemented, verified or
green: status lives in §3 under its governing ADR, and a run's verdict lives in that run's record.
Phase 17.4 reconciled this index only. It added missing Phase 15/16 entries, corrected two stale
filenames, and changed no §3 status and no capability claim.

- Orchestration/config/safety: `configuration/*`, `fixtures/test.ts`, `fixtures/safety-guard.ts`,
  `playwright.config.ts`.
- Catalog/planning/traceability: `test-cases/*`, `scripts/verify-catalog.ts`.
- Browsers/responsive: `configuration/projects.ts`, `helpers/browser-verdicts.ts`, `helpers/a11y-advanced.ts`,
  `scripts/probe-browser-launch.ts`, `tests/smoke/RESP-{001,002,003}.spec.ts`.
- Auth machinery: `helpers/cohabit/auth-adapter.ts`, `configuration/auth.ts`, `tests/smoke/INFRA-009.spec.ts`,
  `tests/auth-reuse/*`, `tests/setup/auth.setup.ts`.
- Local API surface contract (Phase 15.2): `helpers/api-contract.ts`, `tests/smoke/API-{002,003}.spec.ts`,
  `test-cases/catalog/cohabit.ts` (API-001 blocked, API-002/003 automated).
- Security/a11y/health: `tests/smoke/{SEC,INFRA-007,A11Y,HEALTH,INFRA-015}-*.spec.ts`,
  `tests/smoke/RESP-003.spec.ts`,
  `helpers/{health-probe,a11y-detect,a11y-advanced,failure-text}.ts`.
- **Phase 15 touch & form-semantics accessibility (A11Y-016..026)** — `specs:`
  `tests/smoke/A11Y-{016,017,018}.spec.ts` (touch targets: overlapping targets, `pointer-events: none`
  hazards, physically covered enabled controls) and `tests/smoke/A11Y-{019,020,021,022,023,024,025,026}.spec.ts`
  (`aria-invalid` error association, frame names, tab/checkbox/switch selection state,
  `aria-errormessage` resolution, `aria-current` validity and per-set uniqueness, required-state
  agreement, disabled-state agreement, `autocomplete` token grammar); `implementation:`
  `helpers/a11y-advanced.ts`, where `A11Y-016..018` are **standalone detectors**
  (`findOverlappingTargets`, `inspectPointerEventsHazards`, `findCoveredControls`) and are deliberately
  **not** members of the `A11yAdvancedKind` collector union, whereas `A11Y-019..026` **are** collector
  kinds in that union; `fixtures:` `test-data/pages/a11y-advanced-defective.html`. Titles, per-entry
  scope limits and `status`/`environments` are catalogued in `test-cases/catalog/a11y.ts` — all eleven
  entries carry `status: 'automated'` and `environments: ['local']` there. This entry indexes that
  evidence only and asserts no §3 status of its own.
- Fault/network machinery: `helpers/{fault-injection,network-conditioning}.ts`,
  `tests/smoke/{INFRA-017,NETW-001}.spec.ts`.
- Visual regression: `helpers/visual-regression/*`, `scripts/visual-baseline.ts`,
  `tests/smoke/VISUAL-{001,002}.spec.ts`.
- Operations: `reporting/{backup,trend,defect-export}.ts`, `scripts/{backup,restore,trend-report,defect-export}.ts`,
  `tests/smoke/OPS-*.spec.ts` (OPS-004, guided first-run and safe-run trigger, Phase 16).
- **Phase 16 run-control safety contract (OPS-004)** — `specs:` `tests/smoke/OPS-004.spec.ts`;
  `implementation:` `dashboard/server.ts` (the `/api/readiness`, `/api/run/smoke`,
  `/api/run/smoke/cancel` and `/api/run/status` endpoints the spec exercises over HTTP);
  `reporting:` the terminal-metadata shape it asserts verbatim. Catalogued in
  `test-cases/catalog/operations.ts` as `status: 'automated'`, `environments: ['local']`, with the
  note that the endpoint's fixed spawn configuration stays code-review enforced rather than asserted.
  Indexed as evidence only; no status is conferred here.
- Privacy/evidence/audit: `configuration/artifacts.ts`, `reporting/{manifest,history,history-boundary}.ts`,
  `tests/smoke/INFRA-{011,014,016}.spec.ts`.
- Data: `test-data/factories/synthetic.ts`, `fixtures/dataset.ts`, `tests/smoke/DATA-*.spec.ts`.
- Reporting/analytics: `reporting/*`, `scripts/{catalog-report,history-report,latest-report,trend-report,defect-export,failure-recurrence-report}.ts`; failure recurrence (BUILD 8.1): `reporting/failure-recurrence.ts` + `reporting/failures/*`, pinned by `tests/smoke/AF-{001,002}.spec.ts`.
- Documentation/i18n/operator: `dashboard/*`, `documentation/operator-guide.md`.
- Accepted-failure governance (Phase 17.2, documentation only): `documentation/accepted-failures.md`.
- Frozen-tree CI record reconciliation (Phase 17.3, documentation only): `documentation/phase-status.md`
  §"Phase 17.3", evidence read from `.git/refs/tags/v1.0.0`, `.git/refs/heads/master`,
  `.git/refs/remotes/origin/master`, `.git/logs/HEAD` and `.git/logs/refs/heads/master`.
- Evidence-index reconciliation (Phase 17.4, documentation only): this appendix — Phase 15/16 spec,
  fixture and implementation entries added, and two stale `scripts/` filenames corrected against
  `package.json`. No §3 status, no capability claim, no test, snapshot, config, workflow, package file
  or tag was changed, and the Phase 17.1–17.3 governance records above are preserved as written.
- CI/CD: `.github/workflows/qa.yml`, `documentation/ci.md`.
- Governance: `documentation/*`, ADR-0001..0040, open decisions 1–6.
- Metrics and alerting: `reporting/metrics.ts`, `reporting/metrics/rules.json`,
  `reporting/metrics-alerts.ts` (alert evaluation decision, ADR-0034), `scripts/record-metrics.ts`,
  `scripts/eval-alerts.ts`, `tests/smoke/METRICS-{001,002}.spec.ts`.
- Performance: `reporting/performance.ts` (evidence + math, ADR-0035), `scripts/perf-measure.ts`
  (CLI, `artifacts/perf/` evidence), `tests/smoke/PERF-{001,002}.spec.ts`,
  `test-cases/catalog/performance.ts`; dashboard-route harness (Phase 11 Build 3/4) and real-data
  harness (Phase 11 Build 4).
- Parallel safety (Phase 14, ADR-0040): `specs:` `tests/smoke/INFRA-018.spec.ts`;
  `playwright.config.ts` (locally `workers: 1`); `reporting:` `reporting/run-manifest-reporter.ts`
  (produces the manifests being compared) and `reporting/run-projection.ts` (the byte-stable subset
  two runs of the same suite must agree on — run id, timestamps and durations are projected out,
  record array order is deliberately kept); `scripts:` `scripts/parallel-integrity-check.ts`
  (`npm run qa:parallel-check`) and `scripts/compare-run-manifests.ts`
  (`npm run qa:compare-manifests`). *Corrected in Phase 17.4: the two script filenames above were
  previously recorded as `scripts/qa-parallel-check.ts` and `scripts/compare-manifests.ts`, neither
  of which exists; the names here are the ones `package.json` invokes and the repository contains.*