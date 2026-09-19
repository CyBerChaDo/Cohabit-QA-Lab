/**
 * INFRA-017 — fault injection is deterministic, descriptive, and confined to the local harness.
 *
 * Future resilience suites need a way to make the harness misbehave on purpose, and the mechanism
 * must be trustworthy before it is used to manufacture failure evidence. Three properties are pinned
 * here, in the same shape as INFRA-015 (the helper lives in helpers/, the checks exercise it two
 * ways):
 *
 *   - DETERMINISM — a named recipe always describes the same fault, and `recipeThumbprint` gives it a
 *     stable identity a trace can cite; an unknown recipe throws loudly rather than guessing;
 *   - CONFINEMENT — injection is refused unless the whole run is calibrated to the QA Lab's own
 *     placeholder origin, and every routed request is re-checked against that origin, so a fault can
 *     never be aimed at a real environment even through a deliberately broad pattern;
 *   - OBSERVABILITY — an applied fault actually changes what the page and the diagnostics capture
 *     observe (an aborted navigation fails; a served console error is heard), so successful evidence
 *     capture is demonstrated, not assumed.
 *
 * Pure harness logic — no Cohabit knowledge, no production claim.
 */

import { test, expect } from '../../fixtures/test.ts';
import { PLACEHOLDER_ORIGIN } from '../../configuration/environments.ts';
import {
  FAULT_RECIPES,
  applyFault,
  faultMayTarget,
  faultRecipe,
  isFaultInjectionAllowed,
  recipeThumbprint,
} from '../../helpers/fault-injection.ts';

const FOREIGN_ORIGIN = 'http://127.0.0.1:4179';
const CONFUSABLE_PORT = 'http://127.0.0.1:41730';

test(
  'the fault recipe catalogue is deterministic and loud on unknown names',
  { tag: ['@INFRA-017', '@smoke', '@read-only', '@fault-injection', '@phase3'] },
  async () => {
    expect(FAULT_RECIPES.length, 'at least one recipe must exist for the catalogue to be meaningful').toBeGreaterThan(0);

    for (const recipe of FAULT_RECIPES) {
      expect(recipe.name.trim()).not.toBe('');
      expect(recipe.description.trim()).not.toBe('');
      const resolved = faultRecipe(recipe.name);
      expect(resolved).toEqual(recipe);
    }

    // Determinism: resolving the same name twice and hashing twice both produce identical values.
    const abort = faultRecipe('abort');
    expect(faultRecipe('abort')).toEqual(abort);
    expect(recipeThumbprint(abort)).toBe(recipeThumbprint(faultRecipe('abort')));

    // Distinct recipes hash distinct: a conflated identity would make failure evidence ambiguous.
    const thumbprints = new Set(FAULT_RECIPES.map((recipe) => recipeThumbprint(recipe)));
    expect(thumbprints.size, 'each recipe must have its own thumbprint').toBe(FAULT_RECIPES.length);

    // Loud failure: a typo must not silently inject the wrong fault.
    let message = '';
    try {
      faultRecipe('does-not-exist');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('unknown fault recipe');
    expect(message).toContain('abort');
  },
);

test(
  'fault injection is confined to the QA Lab placeholder origin',
  { tag: ['@INFRA-017', '@smoke', '@read-only', '@fault-injection', '@phase3'] },
  async ({ page, qaConfig }) => {
    // Whole-run calibration: only the placeholder origin may have faults at all.
    expect(isFaultInjectionAllowed(PLACEHOLDER_ORIGIN)).toBe(true);
    expect(isFaultInjectionAllowed(FOREIGN_ORIGIN)).toBe(false);
    expect(isFaultInjectionAllowed('https://app.cohabit.example.invalid')).toBe(false);

    // Per-request guard: same-origin for the placeholder, structural equality for the confusable port.
    expect(faultMayTarget(PLACEHOLDER_ORIGIN, `${PLACEHOLDER_ORIGIN}/qa-lab-x.js`)).toBe(true);
    expect(faultMayTarget(PLACEHOLDER_ORIGIN, `${FOREIGN_ORIGIN}/qa-lab-x.js`)).toBe(false);
    expect(faultMayTarget(PLACEHOLDER_ORIGIN, `${CONFUSABLE_PORT}/qa-lab-x.js`)).toBe(false);

    // Installing a route against an uncalibrated run is refused at configuration time.
    let message = '';
    try {
      await applyFault(page, 'https://app.cohabit.example.invalid', 'abort', '**/*');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('refused');

    // The calibrated base URL of this run is the placeholder, so a route install succeeds there.
    const applied = await applyFault(page, qaConfig.baseUrl, 'abort', '**/qa-lab-fault-never-requested.js');
    expect(applied.name).toBe('abort');
    expect(applied.thumbprint).toBe(recipeThumbprint(faultRecipe('abort')));
  },
);

test(
  'an aborted-navigation fault fails the page deterministically',
  { tag: ['@INFRA-017', '@smoke', '@read-only', '@fault-injection', '@phase3'] },
  async ({ page, qaConfig }) => {
    await applyFault(page, qaConfig.baseUrl, 'abort', '**/qa-lab-fault-aborted.html');

    let navigationFailed = false;
    await page.goto('/qa-lab-fault-aborted.html').catch(() => {
      navigationFailed = true;
    });
    expect(navigationFailed, 'an aborted navigation throws rather than resolving').toBe(true);
  },
);

test(
  'a served console error is heard by the diagnostics capture',
  { tag: ['@INFRA-017', '@smoke', '@read-only', '@fault-injection', '@phase3'] },
  async ({ page, diagnostics, qaConfig }) => {
    await applyFault(page, qaConfig.baseUrl, 'inline-console-error', '**/qa-lab-fault.js');

    // The document is fulfilled in-test, and only the script resource is faulted — the same shape
    // isolation the health probes use, so the error is provably the faulted resource, nothing else.
    await page.route('**/qa-lab-fault.html', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body:
          '<!doctype html><html lang="en"><head><title>QA Lab fault-injection control</title></head>' +
          '<body><main><h1>QA Lab fault-injection control</h1>' +
          '<script src="/qa-lab-fault.js"></script></main></body></html>',
      }),
    );

    const response = await page.goto('/qa-lab-fault.html');
    expect(response?.status(), 'the fulfilled document is served successfully').toBe(200);

    const alerts = diagnostics.alerts();
    expect(
      alerts.join(' | '),
      'the diagnostics capture must observe the faulted resource emitting a console error',
    ).toContain('injected console error by fault-injection');
  },
);