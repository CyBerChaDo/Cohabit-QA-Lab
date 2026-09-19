/**
 * DATA-003 — synthetic data ownership is leased, torn down, and verified empty after teardown.
 *
 * Determinism (DATA-001) and composition (DATA-002) say what a dataset *generates*. This pins the
 * other half of the contract: that a dataset is accountable for what it generates. A leak here is
 * invisible — a fixture that forgets to release a synthetic resource looks identical to one that
 * does not, until something accretes — so the guarantee is made explicit:
 *
 *   - LEASED — every generated entity records its owner namespace, kind and id;
 *   - DISCHARGED — releasing removes exactly one lease, releaseAll clears the ledger and reports
 *     how many were released;
 *   - VERIFIED — teardown reports how many leases remain, and the qaDataset fixture fails a test
 *     that leaves any behind;
 *   - ISOLATED — a reproduced dataset replays the same sequence, and two datasets never share a
 *     ledger.
 *
 * Pure in-memory logic: no browser, no server, nothing persisted.
 */

import { test, expect } from '../../fixtures/test.ts';
import { createQaDataset } from '../../fixtures/dataset.ts';

test(
  'a leased resource records its owner, kind and id, and user() leases automatically',
  { tag: ['@DATA-003', '@smoke', '@read-only', '@data', '@teardown'] },
  async () => {
    const dataset = createQaDataset('data-003-run', 0);
    const user = dataset.user();

    const leases = dataset.leases();
    expect(leases).toHaveLength(1);
    expect(leases[0]).toEqual({ owner: dataset.namespace, kind: 'user', id: user.id });

    const manual = dataset.lease('listing', 'listing-1');
    expect(manual.owner).toBe(dataset.namespace);
    expect(dataset.lease('listing', 'listing-1')).toEqual(manual);
    expect(dataset.leases(), 'leasing the same id twice is idempotent').toHaveLength(2);
  },
);

test(
  'release removes exactly one lease and releaseAll clears the ledger and reports the count',
  { tag: ['@DATA-003', '@smoke', '@read-only', '@data', '@teardown'] },
  async () => {
    const dataset = createQaDataset('data-003-run', 0);
    dataset.lease('user', 'user-a');
    dataset.lease('user', 'user-b');

    expect(dataset.factory.release('user-a')).toBe(true);
    expect(dataset.factory.release('does-not-exist')).toBe(false);
    expect(dataset.factory.leases().map((lease) => lease.id)).toEqual(['user-b']);

    expect(dataset.factory.releaseAll()).toBe(1);
    expect(dataset.factory.leases()).toEqual([]);
  },
);

test(
  'teardown releases everything the dataset created and verifies nothing remains',
  { tag: ['@DATA-003', '@smoke', '@read-only', '@data', '@teardown'] },
  async () => {
    const dataset = createQaDataset('data-003-run', 3);
    dataset.user();
    dataset.user();
    dataset.lease('listing', 'listing-1');
    expect(dataset.leases()).toHaveLength(3);

    const report = dataset.teardown();
    expect(report).toEqual({ namespace: dataset.namespace, released: 3, remaining: 0 });
    expect(dataset.leases()).toEqual([]);

    const again = dataset.teardown();
    expect(again, 'teardown is idempotent').toEqual({ namespace: dataset.namespace, released: 0, remaining: 0 });
  },
);

test(
  'a reproduced dataset replays the same sequence from the same seed and worker slot',
  { tag: ['@DATA-003', '@smoke', '@read-only', '@data', '@teardown'] },
  async () => {
    const first = createQaDataset('data-003-run', 2);
    const firstIds = [first.id('room'), first.id('room'), first.id('room')];

    const replay = first.reproduce();
    const replayIds = [replay.id('room'), replay.id('room'), replay.id('room')];

    expect(replay.namespace).toBe(first.namespace);
    expect(replayIds).toEqual(firstIds);
  },
);

test(
  'separate datasets never share ownership',
  { tag: ['@DATA-003', '@smoke', '@read-only', '@data', '@teardown'] },
  async () => {
    const first = createQaDataset('data-003-run-a', 0);
    const second = createQaDataset('data-003-run-b', 0);

    first.lease('user', 'shared-id');
    expect(first.leases()).toHaveLength(1);
    expect(second.leases(), 'a lease is scoped to its owning dataset').toEqual([]);
    expect(second.teardown()).toEqual({ namespace: second.namespace, released: 0, remaining: 0 });
    expect(first.leases()).toHaveLength(1);
  },
);
