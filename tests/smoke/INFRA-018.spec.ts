/**
 * INFRA-018 — manifest record ordering is a deterministic total order, not a race.
 *
 * The run manifest is the contractual input to failure clustering, defect export and regression
 * triage, and all of those engines claim deterministic, reproducible output from the same input
 * evidence (ADR-0025). That claim had exactly one hole: the reporter collects records in
 * `onTestEnd` order, which is *completion* order. With `workers: 1` that is the schedule; with a
 * second worker it is a race, and the same set of results would serialize differently run to run.
 * A representative failure sampled as "the first one seen" and a cluster list in first-encounter
 * order both depend on it.
 *
 * This spec pins the fix at the source — `reporting/manifest.ts` orders `tests` by record identity
 * — in three parts:
 *
 *  1. SHUFFLED INPUT. Every permutation of a record set yields the same serialized order, so the
 *     order is a function of the record set and not of how the records arrived.
 *  2. EQUAL TIMESTAMPS. A record carries no timestamp of its own, so a time-based key cannot break
 *     a tie; this proves the order is invariant to the run timestamp instead of depending on it.
 *  3. A TOTAL, LOCALE-INDEPENDENT ORDER. The comparator is antisymmetric and transitive, uses
 *     code-unit (not locale) ordering, and — for a realistic record set — never falls through to
 *     the whole-record tiebreak that would reintroduce duration variance.
 *
 * Pure logic — no browser fixtures needed, like INFRA-006.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  buildManifest,
  compareManifestRecords,
  manifestRecordOrderKey,
  sortManifestRecords,
  type ManifestRecord,
  type RunManifest,
} from '../../reporting/manifest.ts';
import { buildRunPlan } from '../../configuration/plan.ts';
import { qaConfig } from '../../configuration/env.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';

/**
 * The catalog verifier counts every literal "@<ID>" in this file as a bound identity, so fabricated
 * ids are built through this helper and the file binds only its own catalog ID.
 */
const idTag = (id: string): string => `@${id}`;

/** Absolute, in-repo-looking spec paths: the shape the reporter actually produces. */
const SPEC_A = '/repo/tests/smoke/alpha.spec.ts';
const SPEC_B = '/repo/tests/smoke/beta.spec.ts';
const SPEC_C = '/repo/tests/gamma.spec.ts';

/** A record with every field stated, so a test can vary exactly one thing at a time. */
function record(overrides: Partial<ManifestRecord> & Pick<ManifestRecord, 'title'>): ManifestRecord {
  return {
    catalogId: null,
    kind: 'test',
    file: SPEC_A,
    project: 'chromium-desktop',
    browser: 'chromium',
    tags: [],
    outcome: 'passed',
    expectedStatus: 'passed',
    durationMs: 10,
    retry: 0,
    workerIndex: 0,
    failureSummary: null,
    ...overrides,
  };
}

/**
 * A record set that stresses every part of the order key: several projects, several files, mixed
 * case in titles, a setup task, a retry attempt, and a failure carrying a class and a summary.
 */
function realisticRecords(): ManifestRecord[] {
  return [
    record({ catalogId: 'FAB-P-001', title: 'a plain pass', tags: [idTag('FAB-P-001')] }),
    record({ catalogId: 'FAB-P-002', title: 'B uppercase sorts first', file: SPEC_B }),
    record({ catalogId: 'FAB-P-003', title: 'a lowercase title sorts later', file: SPEC_B }),
    record({
      catalogId: 'FAB-P-004',
      title: 'a failure with a summary',
      file: SPEC_C,
      outcome: 'failed',
      failureSummary: 'expected 2 to be 3',
      failureClass: 'assertion',
    }),
    record({
      catalogId: 'FAB-P-005',
      title: 'establish session state for local',
      file: '/repo/tests/setup/auth.setup.ts',
      project: 'auth-setup',
      kind: 'setup',
      browser: null,
    }),
    record({ catalogId: 'FAB-P-006', title: 'a retried attempt', retry: 1, outcome: 'passed' }),
  ];
}

/** All orderings of a small set. Bounded: only used with a handful of elements. */
function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += 1) {
    const head = items[index] as T;
    const rest = [...items.slice(0, index), ...items.slice(index + 1)];
    for (const tail of permutations(rest)) result.push([head, ...tail]);
  }
  return result;
}

/** The order `buildManifest` actually serializes, as catalog id / project / file / title. */
function serializedOrder(manifest: RunManifest): string[] {
  return manifest.tests.map((entry) => `${entry.project}|${entry.file}|${entry.title}`);
}

/**
 * Built once: the permutation loops rebuild a manifest hundreds of times, and the plan is an input
 * to the manifest contract, not a variable under test. Deterministic, so sharing it is safe.
 */
const PLAN = buildRunPlan(qaConfig, TEST_CATALOG);

function buildWith(records: readonly ManifestRecord[], startedAtIso = '2026-09-15T00:00:00.000Z'): RunManifest {
  return buildManifest({
    startedAtIso,
    durationMs: 1234,
    expectedTests: records.length,
    runStatus: 'passed',
    configProjects: ['auth-setup', 'chromium-desktop'],
    records,
    plan: PLAN,
    artifactPolicy: qaConfig.artifactPolicy,
  });
}

test(
  'shuffled input produces one canonical order, and the schema is unchanged',
  { tag: ['@INFRA-018', '@smoke', '@read-only', '@reporting', '@phase14'] },
  async () => {
    const records = realisticRecords();
    const expected = serializedOrder(buildWith(records));

    // Every permutation of the same set serializes identically: the order is a function of the
    // record set, not of arrival order. This is the property a second worker would otherwise break.
    const orderings = permutations(records);
    expect(orderings.length).toBeGreaterThan(1);
    for (const permutation of orderings) {
      expect(serializedOrder(buildWith(permutation))).toEqual(expected);
    }

    // The canonical order is the one the key describes: project, then file, then title — and the
    // comparison is code-unit, so an uppercase title precedes a lowercase one ("B" < "a" in
    // code units, the reverse of the usual English collation). Locale-sensitive comparison would
    // order the same evidence differently on the development machine and on a CI runner.
    expect(expected).toEqual([
      'auth-setup|/repo/tests/setup/auth.setup.ts|establish session state for local',
      'chromium-desktop|/repo/tests/gamma.spec.ts|a failure with a summary',
      'chromium-desktop|/repo/tests/smoke/alpha.spec.ts|a plain pass',
      'chromium-desktop|/repo/tests/smoke/alpha.spec.ts|a retried attempt',
      'chromium-desktop|/repo/tests/smoke/beta.spec.ts|B uppercase sorts first',
      'chromium-desktop|/repo/tests/smoke/beta.spec.ts|a lowercase title sorts later',
    ]);

    // Ordering is pure: the caller's array is untouched, so a reporter cannot be corrupted by
    // having its buffer sorted underneath it.
    const input = realisticRecords();
    const before = input.map((entry) => entry.title);
    sortManifestRecords(input);
    expect(input.map((entry) => entry.title)).toEqual(before);

    // Behaviour preserved: the schema, the record count and the per-record normalization are
    // unchanged by the addition of an order. Totals are computed from the same set as before, and
    // ordering does not blur a failure class into its neighbours.
    const manifest = buildWith(records);
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.tests).toHaveLength(records.length);
    expect(manifest.totals.total).toBe(records.filter((entry) => entry.kind === 'test').length);
    expect(manifest.setup.totals.total).toBe(records.filter((entry) => entry.kind === 'setup').length);
    const failure = manifest.tests.find((entry) => entry.catalogId === 'FAB-P-004');
    expect(failure?.failureClass).toBe('assertion');
    expect(manifest.tests.filter((entry) => entry.failureClass !== null)).toHaveLength(1);
    expect(manifest.tests.every((entry) => Array.isArray(entry.evidencePaths))).toBe(true);
  },
);

test(
  'equal run timestamps cannot make the record order ambiguous',
  { tag: ['@INFRA-018', '@smoke', '@read-only', '@reporting', '@phase14'] },
  async () => {
    const records = realisticRecords();
    const atMidnight = serializedOrder(buildWith(records, '2026-09-15T00:00:00.000Z'));
    const atSameInstant = serializedOrder(buildWith(records, '2026-09-15T00:00:00.000Z'));
    const muchLater = serializedOrder(buildWith(records, '2031-12-31T23:59:59.999Z'));

    // Every record shares the run's single startedAt, so a time-based key has nothing to
    // discriminate with. Two runs at the same instant agree — and so do two runs years apart,
    // which is what proves the timestamp is not consulted at all rather than merely agreeing.
    expect(atSameInstant).toEqual(atMidnight);
    expect(muchLater).toEqual(atMidnight);

    // The ambiguity case in its strongest form: the same set arriving in every possible order,
    // at one identical timestamp, still yields one sequence.
    for (const permutation of permutations(records)) {
      expect(serializedOrder(buildWith(permutation, '2026-09-15T00:00:00.000Z'))).toEqual(atMidnight);
    }

    // The manifest offers no per-record timestamp to order by, which is precisely why identity
    // ordering is required. A structural assertion, not a comment: no top-level field is a time
    // field at all, and the single timestamp a run has is nested under `run` and shared by every
    // record.
    const manifest = buildWith(records);
    const isTimeField = (key: string): boolean => /started|finished|time/i.test(key);
    expect(Object.keys(manifest).filter(isTimeField)).toEqual([]);
    expect(Object.keys(manifest.run).filter(isTimeField)).toEqual(['startedAt']);
    expect(manifest.tests.every((entry) => !('startedAt' in entry))).toBe(true);

    // Equality is decided by identity, not by arrival: a record and an exact copy of it compare
    // equal, while changing any single field makes the comparison strict. That is what makes the
    // order total rather than stable-with-ties.
    const first = records[0] as ManifestRecord;
    expect(first).toBeDefined();
    const copy = record({ ...first });
    expect(compareManifestRecords(first, copy)).toBe(0);
    expect(compareManifestRecords(first, record({ ...first, durationMs: 11 }))).not.toBe(0);
    expect(compareManifestRecords(first, record({ ...first, workerIndex: 1 }))).not.toBe(0);
  },
);

test(
  'the record comparator is a total order and never leans on locale or duration',
  { tag: ['@INFRA-018', '@smoke', '@read-only', '@reporting', '@phase14'] },
  async () => {
    const records = realisticRecords();

    // A total order: reflexive, antisymmetric, and transitive across every triple in the set.
    for (const a of records) {
      expect(compareManifestRecords(a, a)).toBe(0);
    }
    for (let i = 0; i < records.length; i += 1) {
      for (let j = 0; j < records.length; j += 1) {
        // The diagonal is skipped: `compare(x, x)` is 0, and `toBe` uses Object.is, which
        // distinguishes 0 from -0 — so an antisymmetry assertion on the diagonal would fail for a
        // reason that has nothing to do with the order.
        if (i === j) continue;
        const a = records[i] as ManifestRecord;
        const b = records[j] as ManifestRecord;
        expect(compareManifestRecords(a, b)).toBe(-compareManifestRecords(b, a));
        for (const c of records) {
          if (compareManifestRecords(a, b) < 0 && compareManifestRecords(b, c) < 0) {
            expect(compareManifestRecords(a, c)).toBeLessThan(0);
          }
        }
      }
    }

    // For a realistic record set no two records share an order key, so the whole-record tiebreak
    // is never reached. That matters: the tiebreak reads `durationMs` and `workerIndex`, which
    // differ between runs. Playwright test titles are unique within a file, so identity ordering
    // is always sufficient and duration can never influence the manifest.
    for (let left = 0; left < records.length; left += 1) {
      for (let right = left + 1; right < records.length; right += 1) {
        expect(manifestRecordOrderKey(records[left] as ManifestRecord)).not.toBe(
          manifestRecordOrderKey(records[right] as ManifestRecord),
        );
      }
    }

    // The key is identity-first, in a documented field order.
    const keyed = manifestRecordOrderKey(records[0] as ManifestRecord);
    const fields = keyed.split('\u0000');
    expect(fields[0]).toBe(records[0]?.project);
    expect(fields[1]).toBe(records[0]?.file);
    expect(fields[2]).toBe(records[0]?.title);

    // The attempt number orders numerically rather than lexically, so a tenth retry cannot sort
    // before a second one.
    const second = record({ title: 'attempted', retry: 2 });
    const tenth = record({ title: 'attempted', retry: 10 });
    expect(manifestRecordOrderKey(second) < manifestRecordOrderKey(tenth)).toBe(true);
    expect(compareManifestRecords(second, tenth)).toBeLessThan(0);
  },
);
