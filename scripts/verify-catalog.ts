/**
 * Catalog verifier — `npm run verify`.
 *
 * This is the first of the three production-safety enforcement layers and the main guard
 * against catalog drift. It is deliberately a *static* check: it reads the catalog and the spec
 * files, and it fails the build rather than warning.
 *
 * Checks:
 *   1. Every ID has a known domain and the canonical shape.
 *   2. IDs are unique.
 *   3. `automated` entries name a spec that exists, binds their ID by tag, and import test/expect
 *      only from the guarded fixtures/test.ts object — a direct import from `@playwright/test` is
 *      forbidden, because a test created on the base object would bypass the safety guard.
 *   4. Non-automated entries must not have a spec, and no spec may bind their ID.
 *   5. No spec exists that binds no catalog ID, or binds a non-automated ID (drift in both
 *      directions).
 *   6. productionSafe requires read-only with no expected side effects and an explicit
 *      declaration of the production environment.
 *   7. Status-specific fields are present and consistent.
 *   8. Retired IDs are registered permanently and never reused.
 *   9. Declared environments are non-empty and restricted to known environment names.
 *  10. No artifact, environment file or credential store is tracked by git. This check is
 *      fail-closed: unreadable Git state is a defect, not a skipped check.
 *  11. The catalog export matches TEST_CATALOG and is versioned.
 *  12. The production-safety invariant holds for read-only entries declared for production.
 *  13. History-write isolation holds: no test, fixture or probe may reach the production history
 *      default, so synthetic evidence can never enter persistent history (INFRA-014).
 *  14. No sensitive artifact path or credential-shaped content exists anywhere in git history —
 *      not just in HEAD, because a secret deleted from the working tree is still reachable from
 *      any ancestor commit.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { RETIRED_TEST_IDS } from '../test-cases/retired-ids.ts';
import { isKnownDomain, TEST_ID_PATTERN, TEST_ID_TAG_SCAN, describeDomain } from '../test-cases/domains.ts';
import { assertProductionEligibilityIsSafe, PRODUCTION_FORBIDDEN_EFFECTS } from '../configuration/risk.ts';
import { isEnvironmentName } from '../configuration/environments.ts';
import { isAutomated, toRiskProfile, type TestCaseDefinition } from '../test-cases/types.ts';
import { buildCatalogExport } from '../test-cases/export.ts';
import {
  findHistoryWriteIsolationViolations,
  type HistoryWriteSource,
} from '../reporting/history-boundary.ts';
import { MetricsStore } from '../reporting/metrics.ts';
import { FailuresStore } from '../reporting/failures.ts';

const TESTS_DIR = 'tests';

/** Directories whose TypeScript sources must not reach the production history writer. */
const HISTORY_WRITE_SCAN_DIRS = ['tests', 'fixtures', 'scripts'] as const;
const GUARDED_TEST_IMPORT = /from\s+['"][^'"]*fixtures\/test\.ts['"]/;
const BASE_PLAYWRIGHT_TEST_IMPORT = /from\s+['"]@playwright[\/\\]test['"]/;
/** Setup tasks are the one deliberate base-@playwright/test exception; they are local-only infrastructure. */
const SETUP_SOURCE_RE = /tests\/setup\/.*\.setup\.ts$/;
/**
 * Playwright's default test-file collection pattern. The verifier discovers every file Playwright
 * could execute so the verified surface can never be smaller than the execution surface.
 */
const PLAYWRIGHT_TEST_SOURCE_RE = /\.(spec|test)\.(c|m)?[jt]sx?$/;

interface SpecScan {
  path: string;
  boundIds: string[];
  importsGuardedTest: boolean;
  importsBaseTest: boolean;
}

function discoverTestSourceFiles(dir: string = TESTS_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && PLAYWRIGHT_TEST_SOURCE_RE.test(entry.name))
    .map((entry) => posix.join(entry.parentPath.split('\\').join('/'), entry.name));
}

/** The only executable test format the QA Lab verifies and guards. */
function isApprovedSpecFile(path: string): boolean {
  return path.endsWith('.spec.ts');
}

/**
 * Rejects base @playwright/test imports anywhere in the tests/ tree except the deliberate setup
 * source. A module a spec can import that reaches the base test object could register hidden tests
 * that never pass through policyGuard, so the ban applies to the whole tree, not only specs.
 */
function findUnguardedTestTreeImports(): string[] {
  if (!existsSync(TESTS_DIR)) return [];
  const offenders: string[] = [];
  for (const entry of readdirSync(TESTS_DIR, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const path = posix.join(entry.parentPath.split('\\').join('/'), entry.name);
    if (SETUP_SOURCE_RE.test(path)) continue;
    if (BASE_PLAYWRIGHT_TEST_IMPORT.test(readFileSync(path, 'utf8'))) offenders.push(path);
  }
  return offenders;
}

function scanSpec(path: string): SpecScan {
  const content = readFileSync(path, 'utf8');
  const boundIds = [...content.matchAll(TEST_ID_TAG_SCAN)]
    .map((match) => match[1])
    .filter((id): id is string => id !== undefined);
  return {
    path,
    boundIds: [...new Set(boundIds)],
    importsGuardedTest: GUARDED_TEST_IMPORT.test(content),
    importsBaseTest: BASE_PLAYWRIGHT_TEST_IMPORT.test(content),
  };
}

/**
 * The sources the history-write isolation rule runs against: every TypeScript file under tests,
 * fixtures and scripts. Probes and one-off scripts live in scripts/, so "other synthetic records"
 * are covered as well as specs and fixtures. Read errors propagate: an unreadable source is a
 * defect, and this verifier fails closed.
 */
function discoverHistoryWriteSources(): HistoryWriteSource[] {
  const sources: HistoryWriteSource[] = [];
  for (const dir of HISTORY_WRITE_SCAN_DIRS) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
      const path = posix.join(entry.parentPath.split('\\').join('/'), entry.name);
      sources.push({ path, content: readFileSync(path, 'utf8') });
    }
  }
  return sources;
}

function checkEntryShape(entry: TestCaseDefinition, failures: string[]): void {
  if (!TEST_ID_PATTERN.test(entry.id)) {
    failures.push(`${entry.id}: malformed ID (expected <DOMAIN>-<NNN>, e.g. AUTH-001)`);
    return;
  }
  const domain = entry.id.split('-')[0] ?? '';
  if (!isKnownDomain(domain)) failures.push(`${entry.id}: ${describeDomain(domain)}`);
  if (entry.feature !== domain) {
    failures.push(`${entry.id}: feature "${entry.feature}" does not match the ID domain "${domain}"`);
  }

  if (entry.status === 'automated') {
    if (entry.specPath === null) failures.push(`${entry.id}: status is automated but specPath is null`);
    if (entry.blockedReason !== null) failures.push(`${entry.id}: automated entries must not carry blockedReason`);
    if (entry.retiredReason !== null) failures.push(`${entry.id}: automated entries must not carry retiredReason`);
  } else {
    if (entry.specPath !== null) failures.push(`${entry.id}: status is "${entry.status}" so specPath must be null`);
  }
  if (entry.status === 'blocked' && (entry.blockedReason ?? '').trim() === '') {
    failures.push(`${entry.id}: status is blocked but blockedReason is empty`);
  }
  if (entry.status === 'retired' && (entry.retiredReason ?? '').trim() === '') {
    failures.push(`${entry.id}: status is retired but retiredReason is empty`);
  }
  if (entry.status !== 'blocked' && entry.blockedReason !== null) {
    failures.push(`${entry.id}: blockedReason is only meaningful when status is blocked`);
  }
  if (entry.status !== 'retired' && entry.retiredReason !== null) {
    failures.push(`${entry.id}: retiredReason is only meaningful when status is retired`);
  }

  if (entry.riskClass === 'read-only' && PRODUCTION_FORBIDDEN_EFFECTS.includes(entry.expectedSideEffects)) {
    failures.push(
      `${entry.id}: riskClass is read-only but expectedSideEffects is "${entry.expectedSideEffects}", which is a mutation`,
    );
  }
  if (entry.steps.length === 0) failures.push(`${entry.id}: steps must not be empty (the catalog is the reproduction record)`);
  if (entry.expected.trim() === '') failures.push(`${entry.id}: expected result must not be empty`);

  if (entry.environments.length === 0) {
    failures.push(`${entry.id}: environments must not be empty (eligibility uses the declared set)`);
  }
  for (const name of entry.environments) {
    if (!isEnvironmentName(name)) {
      failures.push(`${entry.id}: unknown environment "${name}" in the declared environments`);
    }
  }
}

function checkRetiredRegistry(failures: string[]): void {
  for (const entry of TEST_CATALOG) {
    if (entry.status === 'retired' && !RETIRED_TEST_IDS.includes(entry.id)) {
      failures.push(`${entry.id}: retired but missing from test-cases/retired-ids.ts; add it so the ID can never be reused`);
    }
    if (entry.status !== 'retired' && RETIRED_TEST_IDS.includes(entry.id)) {
      failures.push(`${entry.id}: appears in the retired registry but is live; IDs are never reused`);
    }
  }
  for (const id of RETIRED_TEST_IDS) {
    const live = TEST_CATALOG.find((entry) => entry.id === id);
    if (live !== undefined && live.status !== 'retired') {
      failures.push(`${id}: listed as retired but catalog status is "${live.status}"`);
    }
    if (live === undefined) {
      failures.push(`${id}: registered as retired but has no catalog entry; retired entries are kept, not deleted`);
    }
  }
}

/** Sensitive path rules shared by the working-tree check and the full-history scan. */
const SENSITIVE_PATH_RULES: readonly { label: string; test: (path: string) => boolean }[] = [
  { label: 'artifact directory', test: (p) => /^(artifacts|test-results|playwright-report|blob-report)\//.test(p) },
  { label: 'environment file', test: (p) => /(^|\/)\.env($|\.)/.test(p) && !p.endsWith('.env.example') },
  { label: 'credential store', test: (p) => /storage-?state.*\.json$/i.test(p) },
  { label: 'trace or HAR archive', test: (p) => /\.(zip|har)$/i.test(p) },
  { label: 'private key or keystore', test: (p) => /\.(pem|key|p12|pfx|jks)$/i.test(p) || /id_(rsa|ed25519|ecdsa|dsa)$/.test(p) },
];

/**
 * High-signal credential shapes to search for in committed content. Token prefixes are platform
 * specific enough that a match is not a plausible local variable, and private-key headers are
 * unambiguous. Generic terms like "password" are deliberately excluded so documentation examples
 * do not burn the build.
 */
const HISTORY_SECRET_CONTENT_PATTERNS: readonly string[] = [
  '-----BEGIN (RSA|EC|OPENSSH|PGP|DSA|ENCRYPTED) PRIVATE KEY-----',
  'ghp_[A-Za-z0-9]{30,}',
  'gho_[A-Za-z0-9]{30,}',
  'github_pat_[A-Za-z0-9_]{20,}',
  'glpat-[A-Za-z0-9_-]{20,}',
  'xox[baprs]-[A-Za-z0-9-]{10,}',
  'AKIA[0-9A-Z]{16}',
  'sk_live_[0-9A-Za-z]{16,}',
  'sk_test_[0-9A-Za-z]{16,}',
  'AIza[0-9A-Za-z_-]{35}',
];

/**
 * Fails if any sensitive artifact or environment file has been committed.
 *
 * Fail-closed: this repository is under version control, so Git state is expected to be readable.
 * If it cannot be read, the verifier refuses to certify the catalog rather than silently dropping
 * the artifact-commit check — a warning would let evidence leak without anyone noticing.
 */
function checkTrackedFiles(failures: string[]): void {
  const result = spawnSync('git', ['ls-files'], { encoding: 'utf8', timeout: 20_000 });
  if (result.error || result.status !== 0) {
    failures.push(
      'git ls-files could not be read, so the artifact-commit check cannot run; refusing to certify the catalog. ' +
        'The verifier must run in a context where the git working tree is readable.',
    );
    return;
  }
  for (const file of (result.stdout ?? '').split('\n').map((line) => line.trim()).filter((line) => line !== '')) {
    for (const rule of SENSITIVE_PATH_RULES) {
      if (rule.test(file)) {
        failures.push(`tracked ${rule.label} in git: ${file} — sensitive evidence must never be committed`);
      }
    }
  }
}

/**
  * Fails if any tracked PNG exists outside the committed snapshot directory pattern.
  *
  * Reference snapshots are committed under the per-subject snapshot directory
  * (ADR-0033). Runtime mismatch evidence (generated by toHaveScreenshot on
  * failure) stays gitignored as A1 evidence and must never be committed. This
  * check enforces the boundary at the working-tree level.
  */
function checkSnapshotPngConfinement(failures: string[]): void {
  const result = spawnSync('git', ['ls-files'], { encoding: 'utf8', timeout: 20_000 });
  if (result.error || result.status !== 0) return;
  const SNAPSHOT_DIR_RE = /tests\/.*-snapshots\//;
  for (const file of (result.stdout ?? '').split('\n').map((line) => line.trim()).filter((line) => line !== '')) {
    if (file.endsWith('.png') && !SNAPSHOT_DIR_RE.test(file)) {
      failures.push(`tracked PNG outside tests/**/*-snapshots/: ${file} — reference snapshots must live under tests/**/*-snapshots/`);
    }
  }
}

/**
 * Fails if a sensitive path or credential-shaped content exists at any point in git history.
 *
 * The working-tree check above only proves what HEAD tracks; a file deleted from the working tree
 * is still reachable from any ancestor commit, where it is one `git checkout <old-commit>` away
 * from leaking. This scan therefore looks at the full reachable history:
 *
 *   - every path ever present in any commit, matched against the same sensitive-path rules, and
 *   - every committed text blob, matched against the high-signal credential patterns.
 *
 * Playwright's own generated storage state never reaches the repository, and stale telemetry files
 * were historically a risk, so both surfaces fail closed: unreadable Git state is a defect, not a
 * skipped check. A repository with no commits has no history to scan.
 */
function checkGitHistorySecrets(failures: string[]): void {
  const readCommits = spawnSync('git', ['rev-list', '--all'], { encoding: 'utf8', timeout: 30_000 });
  if (readCommits.error || readCommits.status !== 0) {
    failures.push(
      'git rev-list could not be read, so the git-history secret scan cannot run; refusing to certify the catalog. ' +
        'A secret cleaned from the working tree but present in an ancestor commit is still reachable.',
    );
    return;
  }
  const commits = (readCommits.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (commits.length === 0) return;

  const readPaths = spawnSync('git', ['log', '--all', '--name-only', '--pretty=format:'], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (readPaths.error || readPaths.status !== 0) {
    failures.push(
      'git log --name-only could not be read, so the git-history path scan cannot run; refusing to certify the catalog.',
    );
    return;
  }
  const everTrackedPaths = new Set<string>();
  for (const line of (readPaths.stdout ?? '').split('\n')) {
    const path = line.trim();
    if (path === '' || path.startsWith('"')) continue;
    everTrackedPaths.add(path);
  }
  for (const path of everTrackedPaths) {
    for (const rule of SENSITIVE_PATH_RULES) {
      if (rule.test(path)) {
        failures.push(
          `git-history secret scan: ${rule.label} present in a past commit: ${path} — it must be purged from history, not merely deleted from HEAD`,
        );
      }
    }
  }

  const contentPattern = `(${HISTORY_SECRET_CONTENT_PATTERNS.join('|')})`;
  // Keep each git-grep invocation bounded for constrained local hosts (notably Termux/PRoot),
  // while still scanning every reachable commit. Smaller batches avoid a single large packfile
  // search exhausting the child-process timeout and incorrectly turning a readable history into
  // an unverifiable state.
  const COMMIT_BATCH_SIZE = 20;
  const matches: string[] = [];
  for (let index = 0; index < commits.length; index += COMMIT_BATCH_SIZE) {
    const batch = commits.slice(index, index + COMMIT_BATCH_SIZE);
    const grep = spawnSync('git', ['grep', '-I', '-E', '-n', contentPattern, ...batch], {
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (grep.error) {
      failures.push(
        `git-history secret scan: could not search committed content (${grep.error.message}); refusing to certify the catalog`,
      );
      return;
    }
    if (grep.status === 0) {
      for (const line of (grep.stdout ?? '').split('\n')) {
        if (line.trim() !== '') matches.push(line);
      }
    } else if (grep.status !== 1) {
      failures.push(
        `git-history secret scan: git grep exited ${grep.status} (${(grep.stderr ?? '').trim()}); refusing to certify the catalog`,
      );
      return;
    }
  }
  for (const match of matches) {
    failures.push(`git-history secret scan: credential-shaped content in a past commit: ${match}`);
  }
}

function main(): number {
  const failures: string[] = [];
  const warnings: string[] = [];

  // 2. unique IDs
  const seen = new Map<string, number>();
  for (const entry of TEST_CATALOG) seen.set(entry.id, (seen.get(entry.id) ?? 0) + 1);
  for (const [id, count] of seen) {
    if (count > 1) failures.push(`${id}: duplicated ${count} times in the catalog`);
  }

  for (const entry of TEST_CATALOG) checkEntryShape(entry, failures);

  // 6. production safety invariant
  try {
    assertProductionEligibilityIsSafe(TEST_CATALOG.map(toRiskProfile));
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  checkRetiredRegistry(failures);

  // 11. The machine-readable catalog export matches TEST_CATALOG and is versioned.
  try {
    const export_ = buildCatalogExport();
    if (export_.schemaVersion !== 1) failures.push(`catalog export schemaVersion is ${export_.schemaVersion}, expected 1`);
    if (export_.catalog.length !== TEST_CATALOG.length) failures.push(`catalog export has ${export_.catalog.length} entries, catalog has ${TEST_CATALOG.length}`);
    for (const entry of TEST_CATALOG) {
      const exp = export_.catalog.find((c) => c.id === entry.id);
      if (!exp) failures.push(`catalog export missing entry ${entry.id}`);
      else if (exp.title !== entry.title || exp.status !== entry.status || exp.priority !== entry.priority || exp.severity !== entry.severity) {
        failures.push(`catalog export entry ${entry.id} diverges from TEST_CATALOG`);
      }
    }
    const counts = export_.counts;
    if (counts.total !== TEST_CATALOG.length) failures.push(`catalog export total ${counts.total} != catalog ${TEST_CATALOG.length}`);
    if (counts.automated !== TEST_CATALOG.filter(isAutomated).length) failures.push('catalog export automated count diverges');
    if (counts.nonAutomated !== TEST_CATALOG.filter((e) => !isAutomated(e)).length) failures.push('catalog export non-automated count diverges');
  } catch (error) {
    failures.push(`catalog export could not be built: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 12. Production-safety invariant: read-only entries declared for production must have productionSafe=true.
  for (const entry of TEST_CATALOG.filter(isAutomated)) {
    if (
      entry.environments.includes('production') &&
      entry.riskClass === 'read-only' &&
      entry.expectedSideEffects === 'none' &&
      entry.productionSafe !== true
    ) {
      failures.push(
        `${entry.id}: productionSafe must be true when riskClass is read-only and environments includes production`
      );
    }
  }

  // 3, 4, 5. spec ↔ catalog binding
  // The discovery surface matches what Playwright would collect, so verification and execution can
  // never diverge: any collected source that is not an approved *.spec.ts files fails closed.
  const testSources = discoverTestSourceFiles();
  for (const path of testSources) {
    if (!isApprovedSpecFile(path)) {
      failures.push(
        `${path}: matches Playwright's test-file collection pattern but is not an approved *.spec.ts file; ` +
          'tests must use *.spec.ts so they are catalog-verified and guarded',
      );
    }
  }
  const specs = testSources.filter(isApprovedSpecFile).map(scanSpec);
  const specByPath = new Map(specs.map((spec) => [spec.path, spec]));

  for (const entry of TEST_CATALOG.filter(isAutomated)) {
    const specPath = entry.specPath;
    if (specPath === null) continue;
    const spec = specByPath.get(specPath);
    if (spec === undefined) {
      failures.push(`${entry.id}: declared spec ${specPath} does not exist`);
      continue;
    }
    if (!spec.boundIds.includes(entry.id)) {
      failures.push(`${entry.id}: ${specPath} does not bind this ID (expected a tag such as "@${entry.id}")`);
    }
    if (!spec.importsGuardedTest) {
      failures.push(
        `${entry.id}: ${specPath} does not import fixtures/test.ts, so the safety guard would not run for it`,
      );
    }
  }

  for (const spec of specs) {
    if (spec.importsBaseTest) {
      failures.push(
        `${spec.path}: imports the base @playwright/test module; specs must obtain test/expect only from ` +
          'fixtures/test.ts (the base test would bypass the safety guard)',
      );
    }
    if (spec.boundIds.length === 0) {
      failures.push(`${spec.path}: binds no catalog ID; add a tag and a catalog entry (tests must have stable identities)`);
      continue;
    }
    if (spec.boundIds.length > 1) {
      failures.push(
        `${spec.path}: binds ${spec.boundIds.length} catalog IDs (${spec.boundIds.join(', ')}); this project's ` +
          'convention is one test case per spec file, which keeps each ID traceable to exactly one file',
      );
    }
    for (const id of spec.boundIds) {
      const entry = TEST_CATALOG.find((candidate) => candidate.id === id);
      if (entry === undefined) {
        failures.push(`${spec.path}: binds ${id}, which is not in the catalog`);
      } else if (!isAutomated(entry)) {
        failures.push(`${spec.path}: binds ${id}, whose catalog status is "${entry.status}"; non-automated entries must not have specs`);
      } else if (entry.specPath !== spec.path) {
        failures.push(`${spec.path}: binds ${id}, but the catalog points at ${String(entry.specPath)}`);
      }
    }
  }

  // The whole tests/ tree is the executable surface: any module a spec can import that reaches the
  // base @playwright/test could register hidden tests outside the safety guard. Setup tasks are the
  // single deliberate exception (local-only infrastructure).
  for (const path of findUnguardedTestTreeImports()) {
    failures.push(
      `${path}: imports the base @playwright/test module; every test under tests/ must be created from ` +
        'fixtures/test.ts so it stays guarded — a module imported by a spec would otherwise register unguarded tests',
    );
  }

  checkTrackedFiles(failures);
  checkSnapshotPngConfinement(failures);

  // 14. Git-history secret scan: a secret deleted from HEAD is still reachable from any ancestor.
  checkGitHistorySecrets(failures);

  // 13. History-write isolation: the pure rule lives in the library module, not here.
  const isolationViolations = findHistoryWriteIsolationViolations(discoverHistoryWriteSources());
  for (const violation of isolationViolations) {
    failures.push(`history-write isolation violated — ${violation}`);
  }

  // Metrics store check (pinned by METRICS-001): schema, index/record consistency,
  // immutability. If the store is not yet seeded (fresh checkout) the check warns
  // and skips rather than failing; once seeded any corruption is fail-closed.
  const metricsDir = join(process.cwd(), 'reporting', 'metrics');
  const metricsStorePath = join(metricsDir, 'metrics-store.json');
  if (existsSync(metricsStorePath)) {
    const metricsStore = new MetricsStore(metricsDir);
    const metricsFailures = metricsStore.validateStore();
    for (const f of metricsFailures) failures.push(`metrics store: ${f}`);
    // Immutability: no duplicate run ids across records.
    const index = metricsStore.loadIndex();
    const ids = index.records.map((f) => f.replace(/\.json$/, ''));
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) failures.push(`metrics store: duplicate run id ${id}`);
      seen.add(id);
    }
  } else {
    warnings.push('metrics store not yet seeded (metrics:record has not run); skipping metrics-store check');
  }

  // Failures cluster store check (pinned by AF-001): schema, index/record
  // consistency, immutability, exact-signature clustering, duplicate cluster ids.
  // If the store is not yet seeded (fresh checkout) the check warns and skips
  // rather than failing; once seeded any corruption is fail-closed.
  const failuresDir = join(process.cwd(), 'reporting', 'failures');
  const failuresIndexPath = join(failuresDir, 'cluster-index.json');
  if (existsSync(failuresIndexPath)) {
    const failuresStore = new FailuresStore(failuresDir);
    const failuresCheck = failuresStore.validateStore();
    for (const f of failuresCheck) failures.push(`failures cluster store: ${f}`);
  } else {
    warnings.push('failures cluster store not yet seeded (failures:cluster has not run); skipping failures cluster-store check');
  }

  const automated = TEST_CATALOG.filter(isAutomated).length;
  process.stdout.write(
    [
      '',
      `catalog verification: ${TEST_CATALOG.length} entries (${automated} automated, ${TEST_CATALOG.length - automated} not automated), ${specs.length} spec file(s)`,
      ...warnings.map((warning) => `  ! ${warning}`),
    ].join('\n') + '\n',
  );

  // Quality Intelligence dashboard route check: verify /api/quality-intelligence
  // is wired in dashboard/server.ts and the AI-001 catalog entry exists.
  const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
  if (!serverSource.includes('/api/quality-intelligence')) {
    failures.push('dashboard server.ts: missing /api/quality-intelligence route');
  }
  if (!serverSource.includes('buildQualityIntelligenceState')) {
    failures.push('dashboard server.ts: missing buildQualityIntelligenceState function');
  }
  const qiEntry = TEST_CATALOG.find((c) => c.id === 'AI-001');
  if (!qiEntry) {
    failures.push('AI-001 catalog entry missing (required by quality intelligence dashboard)');
  }

  if (failures.length > 0) {
    process.stderr.write(`\ncatalog verification FAILED (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`  ✗ ${failure}\n`);
    process.stderr.write('\n');
    return 1;
  }

process.stdout.write(
    'catalog verification: OK (catalog, IDs, spec bindings, artifact hygiene, git-history scan, history-write isolation, metrics store, failures cluster store, quality-intelligence dashboard route)\n\n',
    );
  return 0;
}

process.exitCode = main();
