/**
 * DATA-002 — the qaDataset fixture composes the factory guarantees end to end.
 *
 * DATA-001 pins the factory's guarantees (determinism, reserved domain, per-worker namespacing).
 * This test pins the layer above it: the `qaDataset` fixture that specs request, which derives a
 * namespace from the worker index and the configured run seed. Until now `qaWorker` and `workerSeed`
 * existed but no spec consumed them; this is what makes a catalog entry's `dataRequirements`
 * executable.
 *
 * The run seed itself is configuration, not fixture trivia: COHABIT_QA_RUN_SEED is resolved into
 * qaConfig.runSeed (blank/absent resolves to the documented default), and the fixture consumes that
 * resolved value. This test pins the whole chain — the same seed replays identically, a different
 * seed cannot collide with previous runs, and the fixture is always bound to the resolved config.
 */

import { test, expect } from '../../fixtures/test.ts';
import { createQaDataset, type QaDataset } from '../../fixtures/dataset.ts';
import {
  ConfigurationError,
  DEFAULT_QA_RUN_SEED,
  loadConfig,
  qaConfig,
} from '../../configuration/env.ts';
import { RUN_SEED_ENV_VAR, TEST_ENVIRONMENT_ENV_VAR } from '../../configuration/environments.ts';
import { SYNTHETIC_EMAIL_DOMAIN } from '../../test-data/factories/synthetic.ts';

test(
  'dataset fixture composes namespaced, deterministic synthetic data per worker',
  { tag: ['@DATA-002', '@smoke', '@data', '@read-only', '@fixtures', '@phase15'] },
  async ({ qaDataset, qaWorker }) => {
    const first = qaDataset.user();
    const second = qaDataset.user();

    // Never real user data: reserved domain, visibly synthetic names.
    expect(first.email.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)).toBe(true);
    expect(first.email).toContain('worker-');
    expect(first.displayName).toMatch(/Synthetic|Generated|Placeholder|Sample|Fixture|Notreal/);

    // Sequential users are distinct.
    expect(second.id).not.toBe(first.id);
    expect(second.email).not.toBe(first.email);

    // The fixture is always bound to the configured run seed, so a run is reproducible as loaded.
    expect(qaDataset.runSeed).toBe(qaConfig.runSeed);

    // Reproducibility: the same run seed + worker slot replays the identical sequence.
    expect(qaDataset.reproduce().user()).toEqual(first);

    // Different worker slot ⇒ different values, so parallel workers cannot collide. The slot is
    // derived from the fixture's own worker identity rather than a hardcoded index, so the control
    // stays a different slot even when the run executes with a single worker.
    const otherWorkerIndex = qaWorker.index === 0 ? 1 : 0;
    const otherWorker: QaDataset = createQaDataset(qaConfig.runSeed, otherWorkerIndex);
    expect(otherWorker.user().email).not.toBe(first.email);
    expect(otherWorker.user().id).not.toBe(first.id);
    expect(otherWorker.namespace).not.toBe(qaDataset.namespace);

    // Different run seed ⇒ different sequence, so a reseeded run is provably a different dataset.
    const reseeded: QaDataset = createQaDataset('a-different-run-seed', 0);
    expect(reseeded.user().email).not.toBe(first.email);
    expect(reseeded.user().id).not.toBe(first.id);
    expect(reseeded.namespace).not.toBe(qaDataset.namespace);
  },
);

test(
  'run seed configuration contract: default when unset, honored when set, blank treated as unset',
  { tag: ['@DATA-002', '@smoke', '@data', '@read-only', '@configuration', '@phase15'] },
  async () => {
    const base: NodeJS.ProcessEnv = { [TEST_ENVIRONMENT_ENV_VAR]: 'local' };

    // Absent ⇒ the documented default.
    expect(loadConfig(base).runSeed).toBe(DEFAULT_QA_RUN_SEED);

    // Blank and whitespace-only are treated as unset (a common CI expansion), never as a literal seed.
    expect(loadConfig({ ...base, [RUN_SEED_ENV_VAR]: '' }).runSeed).toBe(DEFAULT_QA_RUN_SEED);
    expect(loadConfig({ ...base, [RUN_SEED_ENV_VAR]: '   ' }).runSeed).toBe(DEFAULT_QA_RUN_SEED);

    // A set seed is honored verbatim (trimmed, never empty).
    const custom = loadConfig({ ...base, [RUN_SEED_ENV_VAR]: '  run-42  ' });
    expect(custom.runSeed).toBe('run-42');

    // A seed config that cannot load for an unrelated reason still fails loudly.
    expect(() =>
      loadConfig({ ...base, [RUN_SEED_ENV_VAR]: 'run-42', [TEST_ENVIRONMENT_ENV_VAR]: 'not-an-environment' }),
    ).toThrow(ConfigurationError);
  },
);