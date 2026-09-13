/**
 * Deterministic synthetic test data.
 *
 * Two rules drive everything here:
 *
 *  1. **Never real user data.** Generated values use the reserved `example.test` domain, which
 *     cannot receive mail and does not belong to any real user.
 *  2. **Reproducible on demand.** Every value derives from an explicit seed, so a failing run can be
 *     replayed exactly. Nothing draws on `Math.random()` or wall-clock time, because a failure you
 *     cannot reproduce is a failure you cannot investigate.
 *
 * This deliberately exposes *primitives* plus a generic `user` factory rather than entity factories
 * for roommates, listings or messages. Those entity shapes belong to Cohabit, and Cohabit's data
 * model has not been supplied — inventing `budget` or `compatibilityScore` fields here would
 * fabricate a contract and quietly encode assumptions that may be wrong. Entity factories compose
 * these primitives once the real model is known.
 *
 * The sequence of calls is part of the contract: the same seed with the same call order produces the
 * same values. That is what makes a generated dataset replayable.
 */

/** Reserved for documentation and examples; cannot receive real mail. */
export const SYNTHETIC_EMAIL_DOMAIN = 'example.test';

export interface SyntheticFactory {
  /** Stable, namespaced identifier with a caller-chosen prefix, e.g. `usr-qa-run-0001`. */
  id(prefix: string): string;
  /** Unique address under the reserved domain, safe to log (extractability is a design goal). */
  email(): string;
  /** Display name — synthetic, never derived from a real person. */
  displayName(): string;
  /** Deterministic integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Deterministic choice; throws on an empty list rather than returning undefined. */
  pick<T>(values: readonly T[]): T;
  /** Deterministic RFC-4122-shaped identifier (version 4 layout, but derived from the seed). */
  uuid(): string;
}

/**
 * FNV-1a — a small, stable string hash. Chosen for determinism across platforms and Node versions:
 * a hash that changed between environments would break replay.
 */
function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * mulberry32 — a compact, well-distributed seeded PRNG. Not cryptographic, and does not need to be:
 * nothing here is a credential or a secret.
 */
function createRandomGenerator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lowercase, filesystem- and email-safe token derived from arbitrary text. */
function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export interface FactoryOptions {
  /** Required. Determinism is impossible to guarantee without an explicit seed. */
  seed: string;
  /**
   * Namespaces every generated value so parallel workers and separate runs cannot collide.
   * Defaults to the seed.
   */
  namespace?: string;
}

export function createSyntheticFactory(options: FactoryOptions): SyntheticFactory {
  if (options.seed.trim() === '') {
    throw new Error('createSyntheticFactory requires a non-empty seed; determinism cannot be implied');
  }
  const namespace = slug(options.namespace ?? options.seed);
  const random = createRandomGenerator(hashSeed(`${options.seed}::${namespace}`));
  let sequence = 0;

  const nextSequence = (): number => {
    sequence += 1;
    return sequence;
  };

  return {
    id(prefix: string): string {
      const safePrefix = slug(prefix) === '' ? 'id' : slug(prefix);
      return `${safePrefix}-${namespace}-${String(nextSequence()).padStart(4, '0')}`;
    },

    email(): string {
      return `qa+${namespace}-${String(nextSequence()).padStart(4, '0')}@${SYNTHETIC_EMAIL_DOMAIN}`;
    },

    displayName(): string {
      const given = ['Avery', 'Riley', 'Jordan', 'Casey', 'Rowan', 'Quinn', 'Sasha', 'Devon'];
      const family = ['Synthetic', 'Generated', 'Placeholder', 'Sample', 'Fixture', 'Notreal'];
      // Generated names are visibly synthetic so nobody mistakes them for real people in a trace.
      return `${given[Math.floor(random() * given.length)] ?? 'Synthetic'} ${family[Math.floor(random() * family.length)] ?? 'Generated'}`;
    },

    int(min: number, max: number): number {
      if (!Number.isInteger(min) || !Number.isInteger(max)) {
        throw new Error(`int(min, max) requires integers; received ${min}, ${max}`);
      }
      if (max < min) throw new Error(`int(min, max) requires min <= max; received ${min}, ${max}`);
      return min + Math.floor(random() * (max - min + 1));
    },

    pick<T>(values: readonly T[]): T {
      if (values.length === 0) throw new Error('pick requires a non-empty list');
      const chosen = values[Math.floor(random() * values.length)];
      if (chosen === undefined) throw new Error('pick produced no value; this indicates a generator fault');
      return chosen;
    },

    uuid(): string {
      const hex = (): string => Math.floor(random() * 16).toString(16);
      const run = (length: number): string => Array.from({ length }, hex).join('');
      return `${run(8)}-${run(4)}-4${run(3)}-${['8', '9', 'a', 'b'][Math.floor(random() * 4)] ?? '8'}${run(3)}-${run(12)}`;
    },
  };
}

/**
 * A minimal synthetic user. Fields are intentionally generic: Cohabit's real user model has not been
 * supplied, so this provides identity-shaped data and nothing more.
 */
export interface SyntheticUser {
  id: string;
  email: string;
  displayName: string;
}

export function syntheticUser(factory: SyntheticFactory): SyntheticUser {
  return { id: factory.id('usr'), email: factory.email(), displayName: factory.displayName() };
}

/**
 * Derives a per-worker seed so parallel workers never generate overlapping data, while remaining
 * reproducible: the same worker index and run seed always produce the same dataset.
 */
export function workerSeed(runSeed: string, workerIndex: number): string {
  return `${runSeed}::worker-${String(workerIndex)}`;
}
