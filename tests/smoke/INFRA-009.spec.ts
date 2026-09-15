/**
 * INFRA-009 — the no-fake-auth contract is pinned by tests.
 *
 * Real Cohabit authentication has never been supplied. The failure mode this guards against is the
 * quiet fake: something that returns a "session" without ever logging in, which would let a suite
 * report green while authenticating nothing — the most expensive kind of false confidence.
 *
 * The contract, enforced in three places and now pinned here from each angle:
 *   - `createRealSession()` always throws `AuthNotImplementedError`; it never returns a stub;
 *   - `REAL_LOGIN_IMPLEMENTED` is the single declaration that a real flow exists, and it is false;
 *   - `isAuthReuseAvailable()` refuses every non-local environment even with the explicit
 *     COHABIT_AUTH_REUSE=true opt-in, because the implementation does not exist. `local` keeps its
 *     harness-owned placeholder session plumbing unconditionally.
 *
 * Pure logic — no browser fixtures needed, like INFRA-006.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  AuthNotImplementedError,
  createRealSession,
  REAL_LOGIN_IMPLEMENTED,
  REAL_LOGIN_MISSING_INPUTS,
} from '../../helpers/cohabit/auth-adapter.ts';
import { canEstablishSession, isAuthReuseAvailable } from '../../configuration/auth.ts';
import { qaConfig } from '../../configuration/env.ts';
import { ENVIRONMENT_NAMES } from '../../configuration/environments.ts';

test(
  'no-fake-auth contract: createRealSession throws, the auth-reuse gate cannot pass for non-local, and canEstablishSession agrees',
  { tag: ['@INFRA-009', '@smoke', '@read-only', '@auth-reuse'] },
  async () => {
    // createRealSession must throw rather than return a fake session.
    let caught: unknown;
    try {
      createRealSession();
    } catch (error) {
      caught = error;
    }
    expect(
      caught,
      'createRealSession returned without throwing; a fake session would be a silent false positive',
    ).toBeInstanceOf(AuthNotImplementedError);

    // The declared state is the source of truth for the gate below. If someone flips it without
    // implementing the flow, the adapter throws a distinct configuration error and this fails.
    expect(REAL_LOGIN_IMPLEMENTED).toBe(false);

    // A real login needs a set of inputs that have not been supplied; the list is the drift-proof
    // counterpart to documentation/authentication.md.
    expect(REAL_LOGIN_MISSING_INPUTS.length).toBeGreaterThan(0);

    // Local always offers session reuse: it is harness-owned placeholder plumbing, not authentication.
    expect(isAuthReuseAvailable('local', false)).toBe(true);
    expect(isAuthReuseAvailable('local', true)).toBe(true);

    // No non-local environment can establish a session — the opt-in cannot override a missing
    // implementation, and the flag must never appear to work.
    for (const name of ENVIRONMENT_NAMES.filter((candidate) => candidate !== 'local')) {
      expect(isAuthReuseAvailable(name, false), `${name} without opt-in`).toBe(false);
      expect(isAuthReuseAvailable(name, true), `${name} with explicit opt-in`).toBe(false);
    }

    // The resolved configuration drives the same gate the planner and the setup project use.
    expect(canEstablishSession(qaConfig)).toBe(isAuthReuseAvailable(qaConfig.environmentName, qaConfig.authReuseOptIn));
  },
);