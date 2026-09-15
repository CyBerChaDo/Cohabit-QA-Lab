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
 *   3. `automated` entries name a spec that exists, binds their ID by tag, and imports the
 *      guarded test object (a spec using the base test would bypass the safety guard).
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
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { spawnSync } from 'node:child_process';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { RETIRED_TEST_IDS } from '../test-cases/retired-ids.ts';
import { isKnownDomain, TEST_ID_PATTERN, TEST_ID_TAG_SCAN, describeDomain } from '../test-cases/domains.ts';
import { assertProductionEligibilityIsSafe, PRODUCTION_FORBIDDEN_EFFECTS } from '../configuration/risk.ts';
import { isEnvironmentName } from '../configuration/environments.ts';
import { isAutomated, toRiskProfile, type TestCaseDefinition } from '../test-cases/types.ts';

const TESTS_DIR = 'tests';
const GUARDED_TEST_IMPORT = /from\s+['"][^'"]*fixtures\/test\.ts['"]/;

interface SpecScan {
  path: string;
  boundIds: string[];
  importsGuardedTest: boolean;
}

function discoverSpecFiles(dir: string = TESTS_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.spec.ts'))
    .map((entry) => posix.join(entry.parentPath.split('\\').join('/'), entry.name));
}

function scanSpec(path: string): SpecScan {
  const content = readFileSync(path, 'utf8');
  const boundIds = [...content.matchAll(TEST_ID_TAG_SCAN)]
    .map((match) => match[1])
    .filter((id): id is string => id !== undefined);
  return { path, boundIds: [...new Set(boundIds)], importsGuardedTest: GUARDED_TEST_IMPORT.test(content) };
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
  const sensitive = [
    { label: 'artifact directory', test: (p: string) => /^(artifacts|test-results|playwright-report|blob-report)\//.test(p) },
    { label: 'environment file', test: (p: string) => /(^|\/)\.env($|\.)/.test(p) && !p.endsWith('.env.example') },
    { label: 'credential store', test: (p: string) => /storage-?state.*\.json$/i.test(p) },
    { label: 'trace or HAR archive', test: (p: string) => /\.(zip|har)$/i.test(p) },
  ];
  for (const file of (result.stdout ?? '').split('\n').map((line) => line.trim()).filter((line) => line !== '')) {
    for (const rule of sensitive) {
      if (rule.test(file)) {
        failures.push(`tracked ${rule.label} in git: ${file} — sensitive evidence must never be committed`);
      }
    }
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

  // 3, 4, 5. spec ↔ catalog binding
  const specs = discoverSpecFiles().map(scanSpec);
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

  checkTrackedFiles(failures);

  const automated = TEST_CATALOG.filter(isAutomated).length;
  process.stdout.write(
    [
      '',
      `catalog verification: ${TEST_CATALOG.length} entries (${automated} automated, ${TEST_CATALOG.length - automated} not automated), ${specs.length} spec file(s)`,
      ...warnings.map((warning) => `  ! ${warning}`),
    ].join('\n') + '\n',
  );

  if (failures.length > 0) {
    process.stderr.write(`\ncatalog verification FAILED (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`  ✗ ${failure}\n`);
    process.stderr.write('\n');
    return 1;
  }

  process.stdout.write('catalog verification: OK\n\n');
  return 0;
}

process.exitCode = main();
