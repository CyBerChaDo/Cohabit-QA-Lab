/**
 * Catalog entries for the observatory read-only service (Phase 19, ADR-0042).
 *
 * The observatory is a projection, not a store: every route reads evidence the QA Lab already
 * records and returns it through the Phase 18.3 `Signal<T>` envelope. These entries are read-only
 * by construction — there is no write surface to assert, and no second datastore that could drift
 * from the artifacts the engines already own.
 *
 * `productionSafe` is deliberately false: the service describes the QA Lab's own recorded state,
 * not the product, exactly as the other Lab-internal domains (METRICS, PERF, RISK) record.
 */

import type { TestCaseDefinition } from '../types.ts';

export const observatoryCases: readonly TestCaseDefinition[] = [
  {
    id: 'OBS-001',
    title: 'The observatory read-only API projects recorded evidence through the existing engines with no write surface',
    feature: 'OBS',
    category: 'api',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The dashboard module is importable; importing dashboard/server.ts is side-effect free and binds no port.',
    ],
    dataRequirements: [
      'None beyond synthetic history, failure-cluster and quarantine fixtures written into isolated temp directories (INFRA-011 / INFRA-014 pattern); no browser and no external target.',
    ],
    steps: [
      'Assert all six observatory routes (/api/observatory/runs, /catalog, /metrics, /baseline, /quarantine, /failure-clusters) are wired in dashboard/server.ts.',
      'Assert the observatory route block declares no POST, PUT or DELETE handler, so the surface stays read-only.',
      'Assert the routes delegate to the existing engines (buildTrendState, buildCatalogReport, buildSloPointStatus, loadQuarantineRegistry, resolveAdvisory) rather than reimplementing a calculation.',
      'Assert the routes carry the Signal<T> envelope, so no consumer meets a bare null.',
      'Assert an empty history store reports unseeded rather than corrupt, and that the serialized payload never contains the word corrupt.',
      'Assert two seeded execution runs resolve policy and slo as available with a truthful pass rate.',
      'Assert an absent quarantine.json is an empty registry (F7) and does not degrade the flake signal.',
      'Assert a corrupt quarantine.json fails flake and defect density together without clearing availability.',
      'Assert a corrupt history store fails the whole panel closed, with every signal carrying the envelope and data null.',
      'Assert a seeded failure-cluster store resolves the cluster through the immutable records.',
      'Assert an advisory-only failure degrades without clearing availability.',
    ],
    expected:
      'The observatory surface is a faithful read-only projection: every route answers from the engines that already own the computation, absence of evidence is reported as unseeded rather than corrupt, corruption is reported as a named failure against the envelope, and no route can mutate anything.',
    tags: ['api', 'read-only', 'observatory', 'analytics', 'phase19'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OBS-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Focused contract coverage for Build 1 only (ADR-0042). The spec drives buildQualityIntelligenceState() against isolated temp directories so it never touches the repository history, failure or metrics stores, and it asserts route wiring and signal semantics rather than binding a port. Not productionSafe: it describes the QA Lab observatory surface, not the product. Broader negative-artifact and over-HTTP integration coverage is deliberately not yet written.',
  },
  {
    id: 'OBS-002',
    title: 'The observatory routes answer over HTTP with a valid Signal envelope and mutate nothing',
    feature: 'OBS',
    category: 'api',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The dashboard module is importable and bindable on an isolated loopback port derived from the Playwright project name.',
    ],
    dataRequirements: [
      'None staged: the observatory routes read the repository\u2019s real evidence paths and have no path override, so this spec asserts the honest contract for whatever state the repository is actually in. No browser and no external target.',
    ],
    steps: [
      'Spawn an isolated dashboard child on 127.0.0.1 and wait for the catalog route to answer, proving readiness without needing any artifact.',
      'GET each of the six observatory routes and assert 200 with an application/json content type.',
      'Assert every body carries exactly the four Signal keys and obeys the three-state discriminant: resolved, unseeded with a null error, or failed with a named artifact and null data.',
      'Assert PUT, DELETE and PATCH are refused with 405 by the router allowlist.',
      'Assert POST returns byte-identical results to GET, proving the routes are read-only by construction rather than by a method guard.',
      'Assert /catalog equals buildCatalogReport() exactly, and that byStatus spans the full catalog and always carries retired.',
      'Assert /baseline equals buildSloPointStatus() applied to the latest trend point, or fails closed when the history store is unreadable.',
      'Assert /runs returns the trend projection with available and error carried only by the envelope, never restated inside the payload.',
      'Assert /metrics returns recorded suite points, or reports the store unseeded rather than corrupt.',
      'Assert /quarantine resolves, so an absent registry is the empty registry rather than missing evidence (F7).',
      'Assert /failure-clusters returns at most the top five ordered by occurrence descending, or reports the absent index as unseeded.',
      'Content-hash every recorded-evidence file and the global run-control paths before and after every request and assert they are byte-identical.',
      'Assert the catalog binds OBS-002 to this spec as an automated read-only api entry.',
    ],
    expected:
      'Every observatory route is reachable over HTTP as a well-formed fail-closed projection of the engine that owns the data: unsupported methods are refused, a POST cannot mutate anything, an absent artifact is reported as unseeded rather than corrupt, and no request starts a run or changes a byte of recorded evidence.',
    tags: ['api', 'read-only', 'observatory', 'analytics', 'phase19'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OBS-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Runtime contract coverage for Build 2 (ADR-0042), complementing the in-process OBS-001 checks by exercising the serialization path, status codes and method allowlist end to end. The port is derived from the Playwright project name because every browser project runs this file in its own worker. Expected values come from calling the same engines the routes call, never from a reimplementation: a test that re-derives its own oracle cannot catch route/engine divergence. Read-only is enforced by a before/after content hash of the evidence tree rather than assumed. Not productionSafe: it describes the QA Lab observatory surface, not the product.',
  },
  {
    id: 'OBS-003',
    title: 'The observatory routes fail closed per signal state and cannot be aimed away from their defaults',
    feature: 'OBS',
    category: 'api',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The dashboard module is importable and bindable on an isolated loopback port derived from the Playwright project name.',
    ],
    dataRequirements: [
      'Synthetic evidence only, written into mkdtemp directories under the /tmp/cohabit-obs- prefix the server accepts as an override: an empty and a seeded history store, a seeded and a corrupt metrics store, an absent, a seeded and a corrupt quarantine registry, an empty, a seeded and a corrupt failure-cluster store. No browser, no external target, no run.',
    ],
    steps: [
      'Assert an evidence-path override outside /tmp/cohabit-obs- is ignored: a system path, the root path, a repository store path, a relative path, an empty value and /tmp each leave the response identical to the un-overridden default, on both the metrics and the runs routes.',
      'Assert metrics reports an absent store as unseeded with a null error rather than corrupt.',
      'Assert metrics on a seeded store equals MetricsStore.loadRecords() projected to points, verbatim.',
      'Assert a present but unparseable metrics index fails closed with a reason naming the metrics store index.',
      'Assert baseline on an empty history store resolves to buildSloPointStatus(null) with an all-null pass rate, never a fabricated 0 or 100.',
      'Assert baseline on two seeded green runs equals buildSloPointStatus() applied to the latest trend point, with a 100% pass rate, a met SLO and no error budget consumed.',
      'Assert a corrupt history index fails closed rather than reporting a verdict.',
      'Assert an absent quarantine registry resolves as the empty registry, matching loadQuarantineRegistry() on a missing file (F7).',
      'Assert a seeded quarantine registry is projected verbatim.',
      'Assert a present but unparseable quarantine registry fails closed with a reason naming the quarantine registry.',
      'Assert failure-clusters reports an absent cluster index as unseeded rather than as a failure.',
      'Assert failure-clusters on a seeded store equals the engine top five ordered by occurrence descending, with the seeded counts proving the order is observable.',
      'Assert a present but unparseable cluster index fails closed with a reason naming the failure cluster store index.',
      'Assert every response across this file carries exactly the four Signal keys and obeys the three-state discriminant.',
      'Content-hash the temporary evidence trees, the repository recorded-evidence trees and the global run-control paths before and after every request and assert they are byte-identical.',
      'Assert the catalog binds OBS-003 to this spec as an automated read-only api entry.',
    ],
    expected:
      'Each observatory route reports resolved, unseeded and failed as three distinguishable states over HTTP, naming the offending artifact when evidence is present but unreadable; an evidence-path override is honoured only inside the accepted temporary prefix and can never aim a route at real evidence; and no request starts a run or changes a byte of recorded evidence.',
    tags: ['api', 'read-only', 'observatory', 'analytics', 'phase19'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OBS-003.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Fail-closed and error-path coverage for Build 3 (ADR-0042), closing the gap the first two builds leave: OBS-001 pins the fail-closed semantics in-process and OBS-002 pins the HTTP contract against the repository real evidence, so neither can manufacture a present-but-broken artifact. Isolation is provided by parseObservatoryOverrides() in dashboard/server.ts, which honours a path only when it resolves under /tmp/cohabit-obs- and otherwise ignores it, leaving the route on its normal default; the first test pins that refusal, since a seam aimable anywhere would be a defect rather than a seam. Every expectation calls the same engine the route calls. No production behaviour changes when no override is supplied. Not productionSafe: it describes the QA Lab observatory surface, not the product.',
  },
  {
    id: 'OBS-004',
    title: 'The observatory dashboard section renders the six endpoint payloads verbatim with no recomputation',
    feature: 'OBS',
    category: 'api',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The dashboard module is importable and bindable on an isolated loopback port derived from the Playwright project name.',
    ],
    dataRequirements: [
      'Synthetic evidence only, written into mkdtemp directories under the /tmp/cohabit-obs- prefix for genuine endpoint envelopes that are replayed to the page through request interception; the repository evidence itself is never written. No external target, no run.',
    ],
    steps: [
      'Spawn an isolated dashboard child on 127.0.0.1 and wait for the catalog route to answer.',
      'Assert the observatory section is wired into the nav and the section router, renders one panel per endpoint, and hides with the other sections.',
      'Assert live endpoint JSON renders the same values in the matching panel, branching honestly on the envelope the repository is actually in.',
      'Assert a genuine unseeded metrics envelope replayed to the page renders a muted empty state with no error styling.',
      'Assert a genuine corrupt failure-cluster envelope replayed to the page renders a warning naming the failure cluster store index.',
      'Assert EN and FR render the translated copy while run ids, cluster ids and artifact names stay byte-identical.',
      'Content-hash the repository recorded-evidence trees and the global run-control paths before and after every page visit and assert they are byte-identical.',
      'Assert an evidence-path override outside /tmp/cohabit-obs- leaves the metrics and failure-clusters routes on their defaults.',
      'Assert the catalog binds OBS-004 to this spec as an automated read-only api entry.',
    ],
    expected:
      'The observatory dashboard section is a faithful read-only projection: every panel shows exactly what its endpoint returned, absence of evidence renders as a muted empty state rather than an error, corruption renders as a named warning, translations never touch identifiers, and no visit starts a run or changes a byte of recorded evidence.',
    tags: ['api', 'read-only', 'observatory', 'analytics', 'phase20'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OBS-004.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'UI contract coverage for Phase 20 Slice 2 (ADR-0043). The page cannot be pointed at temporary evidence because the client fetches fixed endpoint paths, so genuine endpoint envelopes (seeded, unseeded, corrupt) are fetched over HTTP first and replayed to the page through request interception; every expectation therefore still comes from the engine the route calls, never from a reimplementation. Not productionSafe: it describes the QA Lab observatory surface, not the product.',
  },
];