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
  type SyntheticUser,
} from '../test-data/factories/synthetic.ts';

export interface QaDataset {
  runSeed: string;
  /** Full generated namespace, e.g. `phase-1-5-default-run::worker-0`. */
  namespace: string;
  factory: SyntheticFactory;
  user(): SyntheticUser;
  email(): string;
  id(prefix: string): string;
  /** A fresh dataset derived from the same run seed and worker slot; identical sequence. */
  reproduce(): QaDataset;
}

export function createQaDataset(runSeed: string, workerIndex: number): QaDataset {
  const namespace = workerSeed(runSeed, workerIndex);
  const factory = createSyntheticFactory({ seed: namespace });
  const rebuild = (): QaDataset => createQaDataset(runSeed, workerIndex);
  return {
    runSeed,
    namespace,
    factory,
    user: () => syntheticUser(factory),
    email: () => factory.email(),
    id: (prefix) => factory.id(prefix),
    reproduce: rebuild,
  };
}