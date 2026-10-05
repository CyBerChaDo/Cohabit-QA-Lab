/**
 * Catalog entries for the OPS domain — the QA Lab's own run, trend, evidence-export and recovery
 * operations.
 *
 * These entries pin the operator-facing machinery the Lab uses to explain itself over time and to
 * hand defects off: trend reporting (OPS-001), backup/restore recovery (OPS-002) and defect export
 * (OPS-003). They are Lab-internal by the same reasoning as INFRA-017, NETW-001 and VISUAL-001, and
 * stay read-only on the host: they read the append-only history and temp directories, never Cohabit
 * and never real evidence.
 */

import type { TestCaseDefinition } from '../types.ts';

export const operationsCases: readonly TestCaseDefinition[] = [
  {
    id: 'OPS-001',
    title: 'Trend reporting is deterministic, run-accurate, and reports regressions instead of swallowing them',
    feature: 'OPS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'None beyond the history types; the trend engine is pure logic over synthetic history entries and starts no browser.',
    ],
    dataRequirements: [
      'None. History entries are built in memory by the spec; no store, artifact or Cohabit page is read or written.',
    ],
    steps: [
      'Assert trend points cover execution runs only, in chronological order, and that zero-test invocations are excluded.',
      'Assert pass rates are computed from passed/total and that a run with a failure is not green.',
      'Assert a catalog id that executes more than once in a run collapses to its worst outcome.',
      'Assert a pinned baseline comparison separates regressions, fixes, still-failing, introduced and dropped checks.',
      'Assert an unknown or zero-test baseline run id is refused loudly rather than silently ignored.',
      'Assert the summary counts the consecutive green streak from the latest run backwards.',
    ],
    expected:
      'Trend reporting turns recorded history into an honest movement signal: a regression against a pinned baseline is reported as a regression, a fix as a fix, a dropped check as a coverage loss, and a zero-test invocation can never be counted as a run.',
    tags: ['trend', 'read-only', 'analytics', 'phase3'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OPS-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Baselines are pinned run ids, never an implicit "last time", so "better than what?" always has a recorded answer. Not productionSafe: it describes the QA Lab trend engine, not the product.',
  },
  {
    id: 'OPS-002',
    title: 'Backup and restore verify integrity, reproduce state, and refuse to clobber or escape',
    feature: 'OPS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'None beyond the backup engine; the drill owns temp source and backup directories and is pure filesystem work, with no browser and no network.',
    ],
    dataRequirements: [
      'A throwaway source tree written into a temporary directory by the spec; no real artifact, history store or Cohabit page is read or written.',
    ],
    steps: [
      'Assert a backup manifests every file with its size and SHA-256 content hash, and verifies clean.',
      'Assert a tampered backup fails verification and that restore refuses to write from it.',
      'Assert a verified restore reproduces the backed-up files in a fresh target.',
      'Assert existing target files are preserved by default and replaced only with the overwrite option.',
      'Assert a manifest entry that tries to escape the target is refused rather than followed.',
    ],
    expected:
      'Recovery is verifiable and safe: a backup proves what it contains, a corrupt backup cannot overwrite good state, restoring rebuilds the tree, and neither path traversal nor an accidental overwrite can happen silently.',
    tags: ['backup', 'restore', 'recovery', 'read-only', 'phase3'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OPS-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Local-only recovery by design: the engine copies files under an injected directory, uses no network, credentials or schedule, and the drill runs against temp directories. Not productionSafe: it describes the QA Lab recovery engine.',
  },
  {
    id: 'OPS-003',
    title: 'Defect export deduplicates by catalog identity and reports occurrences, first/last seen and runs',
    feature: 'OPS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'None beyond the history types; the defect-export engine is pure logic over synthetic history entries and starts no browser.',
    ],
    dataRequirements: [
      'None. History entries are built in memory by the spec; the export is rendered to strings and never written to disk.',
    ],
    steps: [
      'Assert the same catalog id failing across several runs becomes one defect with one occurrence per run.',
      'Assert several failing records for one catalog id in a single run count as one occurrence but keep every record.',
      'Assert untagged failures are keyed by title so unrelated failures are not merged.',
      'Assert first seen, last seen and run ids are chronological, and that defects are ordered by recurrence.',
      'Assert the JSON and Markdown renderings describe the same defects, and that an empty window exports cleanly.',
    ],
    expected:
      'Defect handoff is tracker-ready and honest: recurrence is counted in runs (not inflated by duplicate records), an untagged failure keeps its own identity, and the JSON and Markdown views agree, so the export can be attached to an issue without manual de-duplication.',
    tags: ['defect-handoff', 'read-only', 'analytics', 'phase3'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OPS-003.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Tracker-neutral: JSON and Markdown only, no provider API, credentials or network. The export carries catalog ids and the manifest’s truncated reason (A1-internal), never evidence payloads. Not productionSafe: it describes the QA Lab handoff engine.',
  },
  {
    id: 'OPS-004',
    title: 'Dashboard run-control endpoints expose a fail-closed HTTP safety contract without executing the suite',
    feature: 'OPS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'An isolated dashboard child process bound only to 127.0.0.1 on a test port; no developer dashboard needs to be running and no browser is launched.',
    ],
    dataRequirements: [
      'None beyond synthetic /tmp lock and metadata fixtures staged by the spec itself; no real run, artifact, history store or Cohabit page is read or written.',
    ],
    steps: [
      'Assert GET /api/readiness returns the fail-closed shape (ready, placeholderServer, placeholderOrigin, lockHeld, lockOwner, lockStale, browserAvailable, plan) and that a held non-stale lock implies ready is false.',
      'Assert GET /api/run/smoke returns 404, proving the trigger is POST-only without executing anything.',
      'Assert POST /api/run/smoke with a staged self-PID lock and hostile query/body input returns 409, leaves the lock byte-identical, and spawns nothing — proving concurrent rejection, route ordering before /api/run/:runId, and that request input cannot influence execution.',
      'Assert GET /api/run/smoke/cancel returns 404 and POST /api/run/smoke/cancel with no active run returns 404 with "no active run to cancel".',
      'Assert GET /api/run/status returns staged synthetic terminal metadata verbatim, proving terminal retention is observable.',
      'Assert unknown and malformed run ids return 404 JSON with an error, no stack key, and an application/json content type.',
      'Assert OPS-004 is present in the catalog as automated and bound to this spec.',
    ],
    expected:
      'The run-control API is provably fail-closed over HTTP: readiness reports honestly, the trigger cannot fire over GET or under a held lock, cancellation is absent without a run, terminal status is retained and observable, and malformed run ids expose neither filesystem paths nor internals — all without ever executing the smoke suite.',
    tags: ['run-control', 'read-only', 'dashboard', 'phase16'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OPS-004.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Local-only endpoint contract by design: the spec spawns its own isolated dashboard on 127.0.0.1, stages only synthetic /tmp fixtures it owns, and never triggers a successful smoke run — the endpoint’s fixed spawn configuration stays code-review enforced by dashboard/server.ts. Not productionSafe: it describes the QA Lab operator machinery, not the product.',
  },
  {
    id: 'OPS-005',
    title: 'Release-truth gate checks tag, CI and accepted-divergence evidence agree without proving visual causality',
    feature: 'OPS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'None beyond the release-truth engine; the gate is pure logic over synthetic evidence fixtures and starts no browser, runs no git command and reads no repository file.',
    ],
    dataRequirements: [
      'None. Evidence fixtures are built in memory by the spec; no tag, CHANGELOG, register or Cohabit page is read or written.',
    ],
    steps: [
      'Assert fully consistent synthetic evidence evaluates CONSISTENT with causalityProven false.',
      'Assert a wrong tag commit, a wrong CI commit record, a failed ancestry check and a pixel-count drift each evaluate INCONSISTENT.',
      'Assert missing or malformed evidence (unresolvable tag, unreadable CHANGELOG/register, indeterminate ancestry) fails closed.',
    ],
    expected:
      'The frozen-tree evidence gate is provably fail-closed: agreement of tag, CI run/commit, ancestry and accepted pixel counts is reported as consistency only, any mismatch or unreadable evidence is reported as inconsistency, and a CONSISTENT verdict can never be mistaken for a proven visual root cause.',
    tags: ['release-truth', 'read-only', 'governance', 'phase21'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/OPS-005.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Governance pin by design: the spec exercises only the pure evaluator in reporting/release-truth.ts with in-memory fixtures — the CLI’s git/file gathering stays outside the suite, and the engine never writes. Not productionSafe: it describes the QA Lab release evidence, not the product.',
  },
];
