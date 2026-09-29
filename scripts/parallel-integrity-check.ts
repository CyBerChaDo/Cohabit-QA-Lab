/**
 * Parallel integrity proof — `npm run qa:parallel-check`.
 *
 * WHAT THIS PROVES, AND WHAT IT DELIBERATELY DOES NOT
 *
 * The suite ships with `workers: 1` and this build keeps it that way. Raising the count is a
 * one-line change that will be made in Build 4, once the two gates in ADR-0040 are met. This
 * script is the evidence that the code *can* take that change: it runs the existing chromium-only
 * local target twice with Playwright's own `--workers=2` override and checks that two independent
 * parallel executions of identical code leave the repository's evidence in exactly the state two
 * serial executions would.
 *
 * The override is the Playwright CLI flag — not configuration, not an environment variable. That
 * is deliberate: there is no second way to set the worker count, so no claim about the worker count
 * can be satisfied by some other mechanism. `playwright.config.ts` is neither read for a worker
 * policy nor modified.
 *
 * WHY THE LOCAL TARGET
 *
 * `CI=true` selects the `ci` execution host, which enables Firefox and WebKit — engines this
 * machine cannot launch, and which have no committed visual baselines at all (ADR-0040, R1). The
 * proof therefore refuses to run when `CI` is set, and asserts chromium-only output from the run
 * itself rather than assuming it. Scope is the whole local matrix (the plain project, the
 * authenticated variant, and the auth setup task) with no `--project` filter, because
 * `findRunCoverageDefect` deliberately reports a gap for a project-restricted run and a permanently
 * "gapped" proof would be worthless.
 *
 * WHAT IS CHECKED
 *
 * Six properties, each reported independently and none silently skipped:
 *   1. the two runs produced distinct run ids, each recorded exactly once under its own filename;
 *   2. both manifests are valid, complete, coverage-reconciled, green, and chromium-only;
 *   3. evidence paths are contained in the artifacts root and claimed by at most one record;
 *   4. the history store is valid, append-only, and free of dangling, malformed and orphan records;
 *   5. no history artifact appeared that this proof did not cause;
 *   6. the two runs agree byte-for-byte on the stable projection, *including record order*.
 *
 * A check that cannot be evaluated on a green run (a passing test retains no evidence) is reported
 * as `vacuous`, never as `pass`. A proof that claimed a pass it did not earn would be worse than no
 * proof at all.
 *
 * ON "UNIQUE RUN IDS"
 *
 * The run id is generated per *process* by `configuration/env.ts` and handed to the manifest by the
 * reporter, which runs in the Playwright runner process. What is observable from outside the run is
 * therefore the run's own id, not a per-worker id. The property that is actually meaningful is
 * checked instead and is stronger in the ways that matter: the two runs must not collide on a run
 * key, each id must be indexed exactly once, and each run must genuinely have used more than one
 * worker (distinct `workerIndex` values) — otherwise nothing about the run was parallel and the rest
 * of the proof would be theatre.
 *
 * SAFETY
 *
 * Fails closed on a non-local or non-placeholder target. Writes only under the gitignored
 * `artifacts/` tree. Never invokes `ci:metrics`, `metrics:record` or `failures:cluster`, so the
 * committed metrics and failure stores are never touched. Reads history only through
 * `historyStoreForMaintenance()` — the surface typed without a writer — so this script cannot record
 * evidence even by accident. No dependency, no network, no external service, no lock, no database,
 * no queue.
 *
 * The reporter is the project's single sanctioned history writer and appends one entry per run, so
 * this proof adds exactly two gitignored entries under `artifacts/history/`. The script prints their
 * exact filenames and deliberately does not clean them up: deleting recorded evidence is an
 * explicit, operator-run `rm`, never something a verification tool does behind your back.
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { AUTH_SETUP_PROJECT } from '../configuration/auth.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';
import { qaConfig } from '../configuration/env.ts';
import {
  findRunCompletenessDefect,
  findRunCoverageDefect,
  type RunManifest,
} from '../reporting/manifest.ts';
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import type { HistoryRepairReport } from '../reporting/history.ts';

/** The worker count under proof. Build 4's CI value must equal this to inherit the evidence. */
export const PROOF_WORKER_COUNT = 2;

/** Two independent executions: one run cannot show that an order is not a race. */
const PROOF_PASSES = 2;

const MANIFEST_FILE = join(ARTIFACTS_ROOT, 'run-manifest.json');
const PROOF_DIR = join(ARTIFACTS_ROOT, 'parallel-integrity');
const HISTORY_INDEX_FILE = 'index.json';

/**
 * Joins identity fields for the duplicate check. A unit separator cannot occur in a project name,
 * file path, title or attempt number, so two distinct identities can never build the same key.
 */
const IDENTITY_SEPARATOR = '\u0000';

export type CheckStatus = 'pass' | 'fail' | 'vacuous';

export interface CheckResult {
  id: string;
  status: CheckStatus;
  detail: string;
}

/** What one execution of the suite produced, as observed from outside that execution. */
export interface PassObservation {
  pass: number;
  manifest: RunManifest;
  /** The manifest is one record per reported test; evidence stays with the record that produced it. */
  manifestCopy: string;
  historyFilesBefore: string[];
  historyFilesAfter: string[];
}

// --- Pure core ---------------------------------------------------------------------------------
// Everything above this line observes a run; everything below decides. The comparison is pure, so a
// spec can pin it in memory without launching a browser (INFRA-018's territory).

/**
 * The part of a manifest two runs of the same suite must agree on, byte for byte.
 *
 * Removed, because two executions of identical code legitimately differ in them: the run id, the
 * generated-at stamp, the wall-clock start, the elapsed time, and each test's measured duration. The
 * record *array order* is deliberately kept — that is the property under proof, and a projection
 * that discarded it would happily pass a run whose records were serialized in a different sequence.
 */
export function runProjection(manifest: RunManifest): Record<string, unknown> {
  return {
    schemaVersion: manifest.schemaVersion,
    target: manifest.target,
    projects: manifest.projects,
    artifactPolicy: manifest.artifactPolicy,
    catalogSnapshot: manifest.catalogSnapshot,
    plannedCatalogIds: manifest.coverage.plannedCatalogIds,
    risk: manifest.risk,
    excludedByPolicy: manifest.excludedByPolicy.map((entry) => entry.id),
    nonAutomatedCatalogIds: manifest.nonAutomatedList.map((entry) => entry.id),
    policyViolations: manifest.policyViolations,
    setup: manifest.setup,
    totals: manifest.totals,
    tests: manifest.tests.map((entry) => ({
      catalogId: entry.catalogId,
      kind: entry.kind,
      title: entry.title,
      file: entry.file,
      project: entry.project,
      browser: entry.browser,
      outcome: entry.outcome,
      expectedStatus: entry.expectedStatus,
      retry: entry.retry,
      failureClass: entry.failureClass ?? null,
      failureSummary: entry.failureSummary ?? null,
      evidencePaths: entry.evidencePaths ?? [],
      tags: entry.tags,
    })),
  };
}

/**
 * Why two projections disagree, or an empty array when they agree.
 *
 * A set-identical but order-different difference is reported as its own defect: that is precisely
 * the failure this build exists to prevent, and a generic "tests differ" message would hide it
 * behind what looks like a flake.
 */
export function compareRunProjections(left: RunManifest, right: RunManifest): string[] {
  const defects: string[] = [];
  const leftProjection = runProjection(left);
  const rightProjection = runProjection(right);

  for (const key of Object.keys(leftProjection)) {
    if (key === 'tests') continue;
    if (JSON.stringify(leftProjection[key]) !== JSON.stringify(rightProjection[key])) {
      defects.push(`${key} differs between the two parallel runs`);
    }
  }

  const leftTests = (leftProjection.tests as unknown[]).map((entry) => JSON.stringify(entry));
  const rightTests = (rightProjection.tests as unknown[]).map((entry) => JSON.stringify(entry));

  if (leftTests.length !== rightTests.length) {
    defects.push(`record count differs between the two runs: ${leftTests.length} vs ${rightTests.length}`);
    return defects;
  }

  const leftSerialized = JSON.stringify(leftTests);
  const rightSerialized = JSON.stringify(rightTests);

  if (leftSerialized === rightSerialized) {
    return defects;
  }

  if (JSON.stringify([...leftTests].sort()) === JSON.stringify([...rightTests].sort())) {
    defects.push(
      'the two runs produced the SAME records in a DIFFERENT ORDER — manifest ordering is not deterministic, ' +
        'so a parallel run cannot be reproduced',
    );
    return defects;
  }

  let shown = 0;
  for (let index = 0; index < leftTests.length && shown < 3; index += 1) {
    if (leftTests[index] !== rightTests[index]) {
      defects.push(`record ${index} differs: run 1 ${String(leftTests[index])} vs run 2 ${String(rightTests[index])}`);
      shown += 1;
    }
  }
  return defects;
}

/** Whether an evidence path is portable-relative and confined to the gitignored artifacts root. */
export function isContainedEvidencePath(path: string): boolean {
  return (
    path.startsWith(`${ARTIFACTS_ROOT}/`) &&
    !path.startsWith('/') &&
    !path.includes('..') &&
    !path.includes('\0') &&
    !path.includes('\\')
  );
}

/** Refuses anything that is not the QA Lab's own placeholder on the local execution host. */
export function assertLocalPlaceholderTarget(): string[] {
  const problems: string[] = [];
  if (qaConfig.isCi) {
    problems.push(
      'CI is set, so this resolves to the `ci` execution host, which enables Firefox and WebKit. That matrix ' +
        'has no committed visual baselines (ADR-0040 R1) and cannot launch here. Unset CI and run again.',
    );
  }
  if (qaConfig.environmentName !== 'local') {
    problems.push(
      `environment is "${qaConfig.environmentName}"; the proof only runs against the QA Lab's own placeholder`,
    );
  }
  if (!isPlaceholderOrigin(qaConfig.baseUrl)) {
    problems.push(`base URL ${qaConfig.baseUrl} is not the QA Lab placeholder origin; refusing to run against it`);
  }
  return problems;
}

// --- Observation -------------------------------------------------------------------------------

function readManifestOrThrow(pass: number): RunManifest {
  const parsed: unknown = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`pass ${pass}: ${MANIFEST_FILE} did not contain a JSON object`);
  }
  return parsed as RunManifest;
}

function listDir(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort();
}

function runPass(pass: number): PassObservation {
  // The worker count is the whole point, so it is the only argument and it is fixed: an operator
  // cannot quietly prove `--workers=1` and read it as a pass.
  const args = ['playwright', 'test', `--workers=${String(PROOF_WORKER_COUNT)}`];

  const historyFilesBefore = listDir(HISTORY_STORE_DIR);
  // The manifest is read before the test-results directory is cleared by the next run, so a
  // recorded evidence path can be checked for existence while it is still the current run's.
  process.stdout.write(`\n[pass ${pass}] npx ${args.join(' ')}\n`);

  // A full suite run prints far more than spawnSync's 1 MiB default, and a truncated buffer would
  // surface as a confusing "could not launch" error rather than as a red run.
  const result = spawnSync('npx', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.error !== undefined) {
    throw new Error(`pass ${pass}: could not launch the Playwright runner: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${String(result.stdout ?? '')}${String(result.stderr ?? '')}`;
    const tail = output.split('\n').slice(-25).join('\n');
    throw new Error(
      `pass ${pass}: the suite exited ${String(result.status)}, so there is nothing to compare. A red parallel ` +
        `run is a finding, not a proof input. Tail of the run output:\n${tail}`,
    );
  }

  const manifest = readManifestOrThrow(pass);
  mkdirSync(PROOF_DIR, { recursive: true });
  const manifestCopy = join(PROOF_DIR, `run-${String(pass)}.manifest.json`);
  copyFileSync(MANIFEST_FILE, manifestCopy);

  // Snapshotted here, before the next pass clears the output directory.
  const historyFilesAfter = listDir(HISTORY_STORE_DIR);

  const workerIndices = [...new Set(manifest.tests.map((entry) => entry.workerIndex))].sort((a, b) => a - b);
  process.stdout.write(
    `[pass ${pass}] run id ${manifest.run.runId} · ${String(manifest.totals.total)} tests · ` +
      `${String(workerIndices.length)} worker indices · manifest copy ${manifestCopy}\n`,
  );

  return { pass, manifest, manifestCopy, historyFilesBefore, historyFilesAfter };
}

// --- Checks ------------------------------------------------------------------------------------

/** A `null` condition means the check could not be evaluated: reported as vacuous, never as a pass. */
function record(id: string, condition: boolean | null, passDetail: string, failDetail: string): CheckResult {
  if (condition === null) return { id, status: 'vacuous', detail: passDetail };
  return condition ? { id, status: 'pass', detail: passDetail } : { id, status: 'fail', detail: failDetail };
}

function checkManifest(observation: PassObservation, checks: CheckResult[]): void {
  const { manifest, pass } = observation;
  const label = `pass ${pass}`;

  checks.push(
    record(
      `pass${pass}-schema`,
      manifest.schemaVersion === 2,
      'schemaVersion is 2',
      `${label}: schemaVersion is ${String(manifest.schemaVersion)}, expected 2`,
    ),
  );

  const completeness = findRunCompletenessDefect(manifest);
  checks.push(
    record(
      `pass${pass}-complete`,
      completeness === null,
      `${label}: every intended test reported`,
      `${label}: ${String(completeness)}`,
    ),
  );

  const coverage = findRunCoverageDefect(manifest);
  checks.push(
    record(
      `pass${pass}-coverage`,
      coverage === null,
      `${label}: coverage reconciles with the run plan`,
      `${label}: ${String(coverage)}`,
    ),
  );

  const green = manifest.totals.failed === 0 && manifest.totals.timedOut === 0 && manifest.totals.interrupted === 0;
  checks.push(
    record(
      `pass${pass}-green`,
      green,
      `${label}: 0 failed, 0 timed out, 0 interrupted`,
      `${label}: ${String(manifest.totals.failed)} failed, ${String(manifest.totals.timedOut)} timed out, ` +
        `${String(manifest.totals.interrupted)} interrupted`,
    ),
  );

  // The chromium-only claim is verified from the run, never assumed from the environment.
  //
  // Only `kind: 'test'` records are considered: `browserFromProjectName` derives a browser label
  // from the project name, so the setup task's project ("auth-setup") yields the label "auth", which
  // is a naming artifact rather than an engine. The setup task is checked separately, by name.
  const browsers = [
    ...new Set(manifest.tests.filter((entry) => entry.kind === 'test').map((entry) => entry.browser)),
  ].sort();
  const setupProjects = [
    ...new Set(manifest.tests.filter((entry) => entry.kind === 'setup').map((entry) => entry.project)),
  ].sort();
  checks.push(
    record(
      `pass${pass}-chromium-only`,
      browsers.length > 0 && browsers.every((browser) => browser === 'chromium'),
      `${label}: every test ran in ${JSON.stringify(browsers)}`,
      `${label}: a test ran in a non-chromium browser (${JSON.stringify(browsers)}). ` +
        'This proof is scoped to the local chromium-only matrix.',
    ),
  );
  checks.push(
    record(
      `pass${pass}-setup-projects-as-declared`,
      setupProjects.every((project) => project === AUTH_SETUP_PROJECT),
      `${label}: setup tasks belong to ${JSON.stringify(setupProjects)}`,
      `${label}: unexpected setup project(s) ${JSON.stringify(setupProjects)}; ` +
        `only "${AUTH_SETUP_PROJECT}" is a setup task.`,
    ),
  );

  // The manifest is A0-public and shareable, so it may carry the base-URL *host* but never a URL.
  const serialized = JSON.stringify(manifest);
  const leaked = serialized.includes('://') || serialized.includes(qaConfig.baseUrl);
  checks.push(
    record(
      `pass${pass}-no-url-leak`,
      !leaked,
      `${label}: the manifest carries host ${manifest.target.baseUrlHost} and no URL scheme anywhere`,
      `${label}: the manifest carries a URL, which the host-only rule forbids`,
    ),
  );
}

function checkParallelismReal(observation: PassObservation, checks: CheckResult[]): void {
  const indices = [...new Set(observation.manifest.tests.map((entry) => entry.workerIndex))].sort((a, b) => a - b);
  checks.push(
    record(
      `pass${observation.pass}-actually-parallel`,
      indices.length >= 2,
      `pass ${observation.pass}: ${String(indices.length)} distinct worker indices ` +
        `(${JSON.stringify(indices)}), so the run really was parallel`,
      `pass ${observation.pass}: only ${String(indices.length)} distinct worker index ` +
        `(${JSON.stringify(indices)}); this pass did not actually use more than one worker, so it proves nothing`,
    ),
  );
}

function checkNoDuplicateRecords(observation: PassObservation, checks: CheckResult[]): void {
  const { manifest, pass } = observation;
  const keys = manifest.tests.map((entry) =>
    [entry.project, entry.file, entry.title, String(entry.retry)].join(IDENTITY_SEPARATOR),
  );
  const duplicates = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))].sort();
  checks.push(
    record(
      `pass${pass}-no-duplicate-records`,
      duplicates.length === 0,
      `pass ${pass}: ${String(keys.length)} records, no duplicate (project, file, title, retry)`,
      `pass ${pass}: duplicate records for ${duplicates.map((key) => key.split(IDENTITY_SEPARATOR).join(' | ')).join('; ')} ` +
        '— a parallel write collided, or a test was reported twice',
    ),
  );
}

function checkEvidenceIsolation(observation: PassObservation, checks: CheckResult[]): void {
  const { manifest, pass } = observation;
  // Flattened with the owning record kept alongside, rather than by parsing a joined string, so a
  // title or path containing any delimiter cannot corrupt the attribution.
  const claims = manifest.tests.flatMap((entry) =>
    (entry.evidencePaths ?? []).map((path) => ({ path, owner: entry.catalogId ?? entry.title })),
  );
  const paths = claims.map((claim) => claim.path);
  const ownersOf = (path: string): string =>
    [...new Set(claims.filter((claim) => claim.path === path).map((claim) => claim.owner))].join(', ');

  checks.push(
    record(
      `pass${pass}-evidence-contained`,
      claims.length === 0 ? null : paths.every(isContainedEvidencePath),
      `pass ${pass}: no failing test retained evidence, so containment had nothing to check ` +
        '(vacuous on a green run — this check only bites when a test fails)',
      `pass ${pass}: evidence outside the artifacts root, or not portable-relative: ` +
        paths
          .filter((path) => !isContainedEvidencePath(path))
          .map((path) => `${path} (claimed by ${ownersOf(path)})`)
          .join('; '),
    ),
  );

  const shared = [...new Set(paths.filter((path, index) => paths.indexOf(path) !== index))].sort();
  checks.push(
    record(
      `pass${pass}-evidence-not-shared`,
      claims.length === 0 ? null : shared.length === 0,
      `pass ${pass}: no evidence path is claimed by two records (vacuous on a green run)`,
      `pass ${pass}: the same evidence path is claimed by more than one record: ` +
        shared.map((path) => `${path} (claimed by ${ownersOf(path)})`).join('; '),
    ),
  );

  // Every path the manifest claims must actually be on disk: a record pointing at evidence that is
  // not there is a dangling reference, the same defect class the history checks look for. This is
  // the one evidence check that can still bite on a green run, because the reporter removes nothing
  // it retained.
  const missing = paths.filter((path) => !existsSync(path)).sort();
  checks.push(
    record(
      `pass${pass}-evidence-present`,
      claims.length === 0 ? null : missing.length === 0,
      `pass ${pass}: every recorded evidence path exists on disk ` +
        `(vacuous on a green run — a passing test retains no evidence)`,
      `pass ${pass}: the manifest claims evidence that is not on disk: ` +
        missing.map((path) => `${path} (claimed by ${ownersOf(path)})`).join('; '),
    ),
  );
}

function checkHistory(observations: readonly PassObservation[], checks: CheckResult[]): string[] {
  const store = historyStoreForMaintenance();
  const historyPaths: string[] = [];

  let validateError: string | null = null;
  try {
    store.validate();
  } catch (error) {
    validateError = error instanceof Error ? error.message : String(error);
  }
  checks.push(
    record(
      'history-valid',
      validateError === null,
      'the history index and every indexed manifest are readable and consistent',
      `the history store failed validation: ${String(validateError)}`,
    ),
  );

  let appendOnly = false;
  let appendOnlyError: string | null = null;
  try {
    appendOnly = store.appendOnlyVerified();
  } catch (error) {
    appendOnlyError = error instanceof Error ? error.message : String(error);
  }
  checks.push(
    record(
      'history-append-only',
      appendOnlyError === null && appendOnly,
      'no run id appears twice in the history store',
      `a run id appears more than once, or the store could not be read: ${String(appendOnlyError)}`,
    ),
  );

  let inspection: HistoryRepairReport | null = null;
  let inspectError: string | null = null;
  try {
    inspection = store.inspectHistory();
  } catch (error) {
    inspectError = error instanceof Error ? error.message : String(error);
  }
  const findings = inspection ?? { valid: [], dangling: [], malformed: [], orphanManifests: [] };
  const unavailable = inspectError !== null ? `the store could not be inspected: ${inspectError}. ` : '';

  checks.push(
    record(
      'history-no-malformed',
      inspectError === null && findings.malformed.length === 0,
      'no indexed manifest is malformed or mismatched',
      `${unavailable}malformed: ${findings.malformed.join(', ')}`,
    ),
  );
  checks.push(
    record(
      'history-no-dangling',
      inspectError === null && findings.dangling.length === 0,
      'no index entry references a missing manifest',
      `${unavailable}dangling: ${findings.dangling.join(', ')}`,
    ),
  );
  checks.push(
    record(
      'history-no-orphans',
      inspectError === null && findings.orphanManifests.length === 0,
      'no unindexed manifest file is present',
      `${unavailable}orphans: ${findings.orphanManifests.join(', ')}`,
    ),
  );

  // Exactly the artifacts this proof caused, and nothing else. A leftover `.tmp` file from an
  // interrupted atomic write, or a manifest the index never learned about, shows up here.
  const first = observations[0];
  const last = observations[observations.length - 1];
  const expected = new Set<string>();
  if (first !== undefined) {
    for (const observation of observations) {
      const name = `${observation.manifest.run.runId}.manifest.json`;
      historyPaths.push(join(HISTORY_STORE_DIR, name));
      expected.add(name);
    }
    // A brand-new store has its index created by the first pass; an existing one is rewritten in
    // place and is therefore not a new artifact.
    if (!first.historyFilesBefore.includes(HISTORY_INDEX_FILE)) expected.add(HISTORY_INDEX_FILE);
  }
  const appeared =
    first === undefined || last === undefined
      ? []
      : last.historyFilesAfter.filter((name) => !first.historyFilesBefore.includes(name)).sort();
  const unexpected = appeared.filter((name) => !expected.has(name));
  const missing = [...expected].filter((name) => !appeared.includes(name)).sort();
  checks.push(
    record(
      'history-only-expected-artifacts',
      unexpected.length === 0 && missing.length === 0,
      `the proof added exactly the expected history artifacts: ${appeared.join(', ')}`,
      `history artifacts are not what the proof expected. unexpected: [${unexpected.join(', ')}] ` +
        `missing: [${missing.join(', ')}] expected: [${[...expected].sort().join(', ')}]`,
    ),
  );

  // Every run this proof made must be indexed exactly once.
  const indexed = inspection?.valid ?? [];
  for (const observation of observations) {
    const runId = observation.manifest.run.runId;
    const occurrences = indexed.filter((entry) => entry === runId).length;
    checks.push(
      record(
        `history-run-recorded-once-pass${String(observation.pass)}`,
        occurrences === 1,
        `pass ${observation.pass}: run ${runId} is indexed exactly once`,
        `pass ${observation.pass}: run ${runId} is indexed ${String(occurrences)} time(s); ` +
          'recording is not one-entry-per-run',
      ),
    );
  }

  return historyPaths;
}

function checkDeterminism(first: RunManifest, last: RunManifest, checks: CheckResult[]): void {
  const defects = compareRunProjections(first, last);
  checks.push(
    record(
      'projections-identical',
      defects.length === 0,
      `both parallel runs agree byte-for-byte on the stable projection, including record order ` +
        `(${String(first.totals.total)} records each)`,
      `the two parallel runs disagree: ${defects.join(' | ')}`,
    ),
  );
}

// --- CLI ---------------------------------------------------------------------------------------

/**
 * There are no arguments, deliberately.
 *
 * A narrowing flag is a trap here rather than a debugging aid: `--grep` selects a subset, and a
 * subset run legitimately reports a coverage gap against the full plan, so it could never produce a
 * green proof — it would only ever fail in a way that looks like a finding. `--project` is refused
 * for the same reason. Debugging a single test is `npm run qa:smoke`; this script is a gate, and a
 * gate with exactly one honest invocation is worth more than one with convenient wrong ones.
 */
/** Why these arguments cannot be honoured, or an empty list when the invocation is the real one. */
function findArgumentRefusals(argv: readonly string[]): string[] {
  if (argv.length === 0) return [];
  return [
    `this proof takes no arguments, but received ${JSON.stringify(argv)}. Narrowing the run would make the ` +
      `coverage-reconciliation check report a permanent, meaningless gap, and the worker count is fixed at ` +
      `${String(PROOF_WORKER_COUNT)} by design. Use "npm run qa:smoke" to debug a single test.`,
  ];
}

function report(
  checks: readonly CheckResult[],
  historyPaths: readonly string[],
  observations: readonly PassObservation[],
): number {
  const failures = checks.filter((result) => result.status === 'fail');
  const vacuous = checks.filter((result) => result.status === 'vacuous');
  const passed = checks.length - failures.length - vacuous.length;

  const lines: string[] = ['', 'parallel integrity proof', ''];
  for (const result of checks) {
    const marker = result.status === 'pass' ? '✓' : result.status === 'vacuous' ? '·' : '✗';
    lines.push(`  ${marker} ${result.id}: ${result.detail}`);
  }
  lines.push('');
  lines.push(
    `  ${String(passed)}/${String(checks.length)} checks passed, ${String(vacuous.length)} vacuous, ` +
      `${String(failures.length)} failed`,
  );
  if (vacuous.length > 0) {
    lines.push('  note: a "vacuous" check had nothing to evaluate on a green run. It is reported, never counted as a pass.');
  }
  lines.push('');
  lines.push('  history entries this proof appended (gitignored; remove manually if unwanted):');
  for (const path of historyPaths) lines.push(`    ${path}`);
  lines.push('  manifest copies:');
  for (const observation of observations) lines.push(`    ${observation.manifestCopy}`);
  lines.push('');
  process.stdout.write(`${lines.join('\n')}\n`);

  if (failures.length > 0) {
    process.stderr.write(`parallel integrity proof FAILED (${String(failures.length)}):\n`);
    for (const failure of failures) process.stderr.write(`  ✗ ${failure.id}: ${failure.detail}\n`);
    return 1;
  }

  process.stdout.write(
    `parallel integrity proof: OK — ${String(PROOF_PASSES)} independent parallel runs at ` +
      `${String(PROOF_WORKER_COUNT)} workers produced identical, complete, append-only evidence.\n\n`,
  );
  return 0;
}

function main(): number {
  const refusal = [...findArgumentRefusals(process.argv.slice(2)), ...assertLocalPlaceholderTarget()];
  if (refusal.length > 0) {
    process.stderr.write(
      `\nparallel integrity proof REFUSED:\n${refusal.map((problem) => `  ✗ ${problem}\n`).join('')}`,
    );
    return 1;
  }

  process.stdout.write(
    `\nparallel integrity proof · ${String(PROOF_WORKER_COUNT)} workers · ${String(PROOF_PASSES)} independent runs\n` +
      `  target        : ${qaConfig.environmentName} @ ${qaConfig.baseUrl} (host ${qaConfig.baseUrlHost})\n` +
      '  worker policy : playwright.config.ts is unchanged (workers: 1); ' +
      'parallelism comes from the --workers override only\n' +
      '  history       : the reporter appends one entry per run, so this proof adds exactly two gitignored entries\n',
  );

  const observations: PassObservation[] = [];
  for (let pass = 1; pass <= PROOF_PASSES; pass += 1) {
    try {
      observations.push(runPass(pass));
    } catch (error) {
      process.stderr.write(
        `\nparallel integrity proof FAILED: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      return 1;
    }
  }

  const first = observations[0] as PassObservation;
  const last = observations[observations.length - 1] as PassObservation;

  const checks: CheckResult[] = [];
  checkDeterminism(first.manifest, last.manifest, checks);
  for (const observation of observations) {
    checkManifest(observation, checks);
    checkParallelismReal(observation, checks);
    checkNoDuplicateRecords(observation, checks);
    checkEvidenceIsolation(observation, checks);
  }
  const historyPaths = checkHistory(observations, checks);

  return report(checks, historyPaths, observations);
}

process.exitCode = main();
