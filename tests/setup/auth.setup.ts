/**
 * Auth setup project.
 *
 * Runs once before any project that declares it as a dependency, and writes session state that only
 * those projects load. It produces no test cases, so it has no catalog ID: it is a setup task, and the
 * run manifest records it as such rather than counting it as coverage.
 *
 * For `local` this establishes a harness-owned placeholder session, which verifies the plumbing
 * (ordering, file location, reuse, and — critically — non-reuse) without any Cohabit connection. For
 * any real environment it calls the adapter, which throws: the login flow has never been supplied,
 * and a stub that pretended otherwise would let the suite report green while testing nothing.
 */

import { test as setup, expect } from '@playwright/test';
import { qaConfig } from '../../configuration/env.ts';
import {
  AUTH_SETUP_PROJECT,
  assertStorageStateAllowed,
  canEstablishSession,
  storageStatePath,
} from '../../configuration/auth.ts';
import { createPlaceholderSession, createRealSession } from '../../helpers/cohabit/auth-adapter.ts';

setup(`establish session state for ${qaConfig.environmentName}`, async ({ page, context }) => {
  // Credential-equivalent state is forbidden wherever real user data exists.
  assertStorageStateAllowed(qaConfig);

  if (!canEstablishSession(qaConfig)) {
    // Fails loudly: real Cohabit authentication has not been supplied.
    createRealSession();
  }

  await page.goto('/');
  const session = await createPlaceholderSession(context, page);
  expect(session.markerValue).toBe('set-by-auth-setup');

  const statePath = storageStatePath(qaConfig.environmentName);
  await context.storageState({ path: statePath });

  // Recorded so no reader can mistake this for authentication of the system under test.
  setup.info().annotations.push({
    type: 'auth-scope',
    description: `${session.note} Environment: ${qaConfig.environmentName}. State file: ${statePath}`,
  });
});

// Referenced so the project name constant and this file cannot drift apart unnoticed.
void AUTH_SETUP_PROJECT;
