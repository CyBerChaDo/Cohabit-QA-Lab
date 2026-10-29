/**
 * INFRA-020 — three remaining helper contracts are pinned by direct tests.
 *
 * These helpers are the configuration glue that keeps the QA Lab's server, project
 * matrix, and run banner consistent. Like INFRA-009/INFRA-019 they are pure logic
 * (no browser fixtures), so they run on any host including Alpine/musl.
 *
 * Contracts pinned here:
 *   - `placeholderServerFor` returns a Playwright webServer config only for the
 *     placeholder origin, never for real Cohabit targets;
 *   - `assertProjectMatrixCoherent` validates the ADR-0001 browser/host assignment
 *     and throws on any misclassification;
 *   - `renderRunBanner` produces deterministic, plain-text output containing the
 *     key run facts, with an unmistakable production warning block.
 */

import { test, expect } from '../../fixtures/test.ts';
import { placeholderServerFor } from '../../configuration/web-server.ts';
import { assertProjectMatrixCoherent } from '../../configuration/projects.ts';
import { renderRunBanner } from '../../configuration/banner.ts';
import { qaConfig } from '../../configuration/env.ts';
import { buildRunPlan } from '../../configuration/plan.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';



// ---------------------------------------------------------------------------
// placeholderServerFor
// ---------------------------------------------------------------------------
test(
  'placeholderServerFor: returns config only for placeholder origin, never for real targets',
  { tag: ['@INFRA-020', '@smoke', '@read-only', '@web-server'] },
  async () => {
    // Placeholder origin → config returned, reuse forbidden, command correct.
    const placeholderConfig = placeholderServerFor({ baseUrl: 'http://127.0.0.1:4173' });
    expect(placeholderConfig, 'placeholder origin must produce a server config').not.toBeUndefined();
    expect(placeholderConfig!.command).toBe('tsx scripts/serve-local-placeholder.ts');
    expect(placeholderConfig!.url).toBe('http://127.0.0.1:4173');
    expect(placeholderConfig!.reuseExistingServer).toBe(false);
    expect(placeholderConfig!.timeout).toBe(30_000);
    expect(placeholderConfig!.stdout).toBe('ignore');
    expect(placeholderConfig!.stderr).toBe('pipe');

    // Real Cohabit target → undefined (no server started or adopted).
    expect(placeholderServerFor({ baseUrl: 'https://cohabit.example.com' })).toBeUndefined();
    expect(placeholderServerFor({ baseUrl: 'http://localhost:3000' })).toBeUndefined();
    expect(placeholderServerFor({ baseUrl: 'http://127.0.0.1:4173/' })).not.toBeUndefined();
  },
);

// ---------------------------------------------------------------------------
// assertProjectMatrixCoherent
// ---------------------------------------------------------------------------
test(
  'assertProjectMatrixCoherent: current ADR-0001 assignment passes without throwing',
  { tag: ['@INFRA-020', '@smoke', '@read-only', '@project-matrix'] },
  async () => {
    // The current matrix must be coherent — if this throws, the ADR-0001
    // assignment has drifted from the browser matrix.
    expect(() => assertProjectMatrixCoherent()).not.toThrow();
  },
);

// ---------------------------------------------------------------------------
// renderRunBanner
// ---------------------------------------------------------------------------
test(
  'renderRunBanner: production target emits unmistakable warning block and key facts',
  { tag: ['@INFRA-020', '@smoke', '@read-only', '@banner'] },
  async () => {
    // Build a production run plan to test the production warning path.
    const productionConfig = {
      ...qaConfig,
      environmentName: 'production' as const,
      baseUrl: 'https://cohabit.example.com',
      environment: {
        ...qaConfig.environment,
        name: 'production' as const,
        safetyClass: 'production' as const,
        permitsMutation: false,
      },
      safetyClass: 'production' as const,
      productionAcknowledged: true,
      artifactPolicy: qaConfig.artifactPolicy,
    };
    const plan = buildRunPlan(productionConfig, TEST_CATALOG);
    const banner = renderRunBanner(productionConfig, plan);

    // Production warning must be unmistakable and structural.
    expect(banner).toContain('!!!  WARNING — TARGET ENVIRONMENT IS PRODUCTION  !!!');
    expect(banner).toContain('This run is restricted to read-only health checks.');
    expect(banner).toContain('blocked structurally, not by warning.');
    expect(banner).toContain('No trace, video, screenshot, HAR, network body or storageState');
    expect(banner).not.toContain('MUTATION PERMITTED');

    // Key run facts must be present.
    expect(banner).toContain('Base URL');
    expect(banner).toContain('Environment');
    expect(banner).toContain('Base URL host');
    expect(banner).toContain('Execution host');
    expect(banner).toContain('Tests planned');
    expect(banner).toContain('Risk classification');
    expect(banner).toContain('Artifact policy');
    expect(banner).toContain('Catalog coverage');

    // Plain text — no colour codes.
    expect(banner).not.toMatch(/\x1b\[/);
    expect(banner).not.toMatch(/\\u001b/);
  },
);

test(
  'renderRunBanner: non-production target shows environment name and mutation state',
  { tag: ['@INFRA-020', '@smoke', '@read-only', '@banner'] },
  async () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const banner = renderRunBanner(qaConfig, plan);

    // Non-production banner includes environment name in the header line.
    expect(banner).toContain(`QA RUN · environment : ${plan.environmentName}`);
    expect(banner).toContain('MUTATION PERMITTED (non-production)');
    expect(banner).toContain('Base URL');
    expect(banner).toContain('Tests planned');
    expect(banner).not.toContain('!!!  WARNING — TARGET ENVIRONMENT IS PRODUCTION  !!!');
  },
);
