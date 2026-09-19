/**
 * Catalog entries for the DATA domain — the test data system itself.
 *
 * Test data is infrastructure that every future suite depends on, so its guarantees are tested
 * directly rather than assumed. A non-deterministic factory would make failures unreproducible, which
 * is precisely the property this project treats as a defect.
 */

import type { TestCaseDefinition } from '../types.ts';

export const dataCases: readonly TestCaseDefinition[] = [
  {
    id: 'DATA-001',
    title: 'Synthetic data is deterministic, namespaced and independent of the clock',
    feature: 'DATA',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['None. This test is pure logic and starts no browser.'],
    dataRequirements: ['Generated in-test by test-data/factories/synthetic.ts. No external data source.'],
    steps: [
      'Create a factory with a fixed seed and namespace and record a sequence of generated values.',
      'Advance the wall clock and create a second factory with the same seed and namespace.',
      'Assert the two sequences are identical, proving generation is not time-derived.',
      'Assert a different seed and a different namespace each produce different values.',
      'Assert generated addresses use the reserved example.test domain and names are visibly synthetic.',
      'Assert integer ranges, UUID shape and loud failure on misuse (empty seed, empty list, inverted range).',
    ],
    expected:
      'The same seed and namespace always produce the same sequence; different seeds or namespaces do not collide; all values stay within the reserved synthetic domain; misuse throws instead of producing misleading data.',
    tags: ['smoke', 'data', 'read-only', 'determinism'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/DATA-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Severity is LOW because no user is harmed if it fails; priority is P1 because every other test trusts this behaviour. Not productionSafe: it describes the harness, not the product.',
  },

  {
    id: 'DATA-002',
    title: 'The dataset fixture composes the factory guarantees end to end',
    feature: 'DATA',
    category: 'smoke',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['None. Pure fixture logic; no server interaction beyond fixture instantiation.'],
    dataRequirements: ['Compiled in-fixture from the worker index and a run seed. No external data source.'],
    steps: [
      'Request the qaDataset fixture and generate two users from it.',
      'Assert addresses use the reserved synthetic domain and names are visibly synthetic.',
      'Assert sequential users are distinct.',
      'Assert a reproduced dataset (same run seed, same worker slot) replays the identical sequence.',
      'Assert a different worker slot produces different values and a different namespace.',
    ],
    expected:
      'The qaDataset fixture that specs request composes determinism, namespacing, reserved-domain and worker isolation end to end, so a catalog entry declaring a data dependence can actually draw on it.',
    tags: ['smoke', 'data', 'read-only', 'fixtures', 'determinism'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/DATA-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'DATA-001 pins the factory; this pins the layer above it that specs literally depend on, making dataRequirements executable rather than decorative.',
  },

  {
    id: 'DATA-003',
    title: 'Synthetic data ownership is leased, torn down, and verified empty after teardown',
    feature: 'DATA',
    category: 'smoke',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['None. Pure dataset logic; no browser, server or external data source.'],
    dataRequirements: ['Generated in-memory from a run seed and worker index; nothing is persisted.'],
    steps: [
      'Assert a leased resource records its owner namespace, kind and id, and that user() leases automatically.',
      'Assert leasing the same id twice is idempotent rather than double-counted.',
      'Assert releasing one lease removes only that lease and releaseAll clears the ledger and reports the count.',
      'Assert teardown releases everything the dataset created and reports zero remaining, and is idempotent.',
      'Assert a reproduced dataset replays the same sequence and that separate datasets never share ownership.',
    ],
    expected:
      'Whatever a spec generates is owned by its dataset and provably released after the test: ownership is metadata, teardown discharges it, and the fixture fails if anything is left behind, so synthetic resources cannot silently accumulate.',
    tags: ['smoke', 'data', 'read-only', 'ownership', 'teardown'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/DATA-003.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The Lab owns only synthetic data, so teardown is bookkeeping plus verification rather than a destructive operation. The qaDataset fixture runs teardown after every test and fails if any lease remains.',
  },
];
