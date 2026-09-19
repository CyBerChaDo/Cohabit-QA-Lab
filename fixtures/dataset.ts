/**
 * The qaDataset fixture: compiles namespaced, deterministic synthetic data for a test to use.
 *
 * Gives every spec a data source whose guarantees are already pinned by DATA-001 (factory) and
 * DATA-002 (this layer): never real user data, reproducible, and namespaced per parallel worker so
 * nothing can collide. Specs consume `qaDataset` from the guarded test object rather than building
 * their own factories, which is what makes a catalog entry's dataRequirements executable.
 *
 * The run seed comes from the typed configuration (qaConfig.runSeed), resolved from
 * COHABIT_QA_RUN_SEED with a documented default in configuration/env.ts, so determinism is
 * configurable without a spec ever reading process.env.
 */

import {
  createSyntheticFactory,
  syntheticUser,
  workerSeed,
  type SyntheticFactory,
  type SyntheticLease,
  type SyntheticUser,
} from '../test-data/factories/synthetic.ts';

/** What a teardown did, returned so the fixture can verify the dataset left nothing behind. */
export interface DatasetTeardownReport {
  namespace: string;
  released: number;
  /** Leases still held after teardown. Always zero for a correct teardown; surfaced so it can be asserted. */
  remaining: number;
}

export interface QaDataset {
  runSeed: string;
  /** The slugged namespace shared by the factory and every lease it owns, e.g. `phase-1-5-default-run-worker-0`. */
  namespace: string;
  factory: SyntheticFactory;
  user(): SyntheticUser;
  email(): string;
  id(prefix: string): string;
  /** Record a generated resource as owned by this dataset, so teardown can account for it. */
  lease(kind: string, id: string): SyntheticLease;
  /** Every resource this dataset has leased, in creation order. */
  leases(): readonly SyntheticLease[];
  /**
   * Release every resource this dataset created and report what remains. Ownership is only real if
   * it is discharged: the fixture calls this after every test and verifies `remaining === 0`.
   */
  teardown(): DatasetTeardownReport;
  /** A fresh dataset derived from the same run seed and worker slot; identical sequence. */
  reproduce(): QaDataset;
}

export function createQaDataset(runSeed: string, workerIndex: number): QaDataset {
  const factory = createSyntheticFactory({ seed: workerSeed(runSeed, workerIndex) });
  const namespace = factory.namespace;
  const rebuild = (): QaDataset => createQaDataset(runSeed, workerIndex);
  return {
    runSeed,
    namespace,
    factory,
    user: () => {
      const created = syntheticUser(factory);
      factory.lease('user', created.id);
      return created;
    },
    email: () => factory.email(),
    id: (prefix) => factory.id(prefix),
    lease: (kind, id) => factory.lease(kind, id),
    leases: () => factory.leases(),
    teardown: () => {
      const released = factory.releaseAll();
      return { namespace, released, remaining: factory.leases().length };
    },
    reproduce: rebuild,
  };
}