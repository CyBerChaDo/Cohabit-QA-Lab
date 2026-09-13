/**
 * DATA-001 — synthetic data is reproducible, namespaced and free of real user data.
 *
 * Determinism is a correctness property of the test system, not a nicety: a failure that cannot be
 * replayed cannot be investigated. This test pins the guarantees the factory claims, including the one
 * that is easiest to lose by accident — independence from wall-clock time, which would creep in the
 * moment anyone reached for `Date.now()`.
 *
 * It asserts no Cohabit behaviour, so it needs no browser fixtures and runs in milliseconds.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  createSyntheticFactory,
  syntheticUser,
  workerSeed,
} from '../../test-data/factories/synthetic.ts';
import { SYNTHETIC_EMAIL_DOMAIN } from '../../test-data/factories/synthetic.ts';

test(
  'synthetic data is deterministic, namespaced and independent of the clock',
  { tag: ['@DATA-001', '@smoke', '@read-only'] },
  async () => {
    const options = { seed: 'run-alpha', namespace: 'worker-1' } as const;
    const first = createSyntheticFactory(options);

    // Same seed and namespace ⇒ identical sequence, even after time passes.
    const before = { id: first.id('usr'), email: first.email(), name: first.displayName(), n: first.int(1, 100) };
    await new Promise((resolve) => {
      // A deliberate clock shift, not a wait for behaviour: it proves nothing is time-derived.
      setTimeout(resolve, 5);
    });
    const second = createSyntheticFactory(options);
    const after = { id: second.id('usr'), email: second.email(), name: second.displayName(), n: second.int(1, 100) };
    expect(after).toEqual(before);

    // Different seed ⇒ different values, so the seed genuinely drives generation.
    const other = createSyntheticFactory({ seed: 'run-beta', namespace: 'worker-1' });
    expect(other.email()).not.toBe(before.email);

    // Different namespace ⇒ different values, so parallel workers cannot collide.
    const otherNamespace = createSyntheticFactory({ seed: 'run-alpha', namespace: 'worker-2' });
    expect(otherNamespace.email()).not.toBe(before.email);

    // Never real user data: the reserved domain cannot receive mail.
    const user = syntheticUser(createSyntheticFactory(options));
    expect(user.email.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)).toBe(true);
    expect(user.email).toContain('worker-1');

    // Generated names are visibly synthetic, so nobody mistakes one for a real person in a trace.
    expect(user.displayName).toMatch(/Synthetic|Generated|Placeholder|Sample|Fixture|Notreal/);

    // Range and shape guarantees.
    const ranged = createSyntheticFactory(options);
    for (let index = 0; index < 25; index += 1) {
      const value = ranged.int(5, 9);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(5);
      expect(value).toBeLessThanOrEqual(9);
    }
    expect(createSyntheticFactory(options).uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    // Misuse fails loudly rather than producing misleading data.
    expect(() => createSyntheticFactory({ seed: '   ' })).toThrow(/non-empty seed/);
    expect(() => createSyntheticFactory(options).pick([])).toThrow(/non-empty list/);
    expect(() => createSyntheticFactory(options).int(10, 1)).toThrow(/min <= max/);

    // Per-worker seeds are reproducible and distinct.
    expect(workerSeed('run-alpha', 0)).toBe(workerSeed('run-alpha', 0));
    expect(workerSeed('run-alpha', 0)).not.toBe(workerSeed('run-alpha', 1));
  },
);
