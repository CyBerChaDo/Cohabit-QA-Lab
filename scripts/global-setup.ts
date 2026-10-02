/**
 * Global setup.
 *
 * Runs once before any browser is launched, which makes it the right place to state what is
 * about to happen and to refuse to continue if the plan is unsafe. The safety assertion here is
 * the second enforcement layer: if a mutating test somehow survived into a production plan, the
 * run dies here rather than opening a browser.
 */

import { qaConfig } from '../configuration/env.ts';
import { assertRunPlanIsSafe, buildRunPlan } from '../configuration/plan.ts';
import { renderRunBanner } from '../configuration/banner.ts';
import { assertEnabledBrowsersAreLaunchable, projectWarnings, readLaunchReport } from '../helpers/browser-verdicts.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';

export default function globalSetup(): void {
  const plan = buildRunPlan(qaConfig, TEST_CATALOG);
  assertRunPlanIsSafe(plan);

  const launchReport = readLaunchReport();
  // Aborts before any browser is launched if an enabled browser is known not to start here.
  assertEnabledBrowsersAreLaunchable(launchReport, plan.projects);
  for (const warning of projectWarnings(launchReport, plan.projects)) plan.warnings.push(warning);

  // Runner-side placeholder-origin validation (second safety layer)
  if (!isPlaceholderOrigin(plan.baseUrl)) {
    throw new Error('Origin validation failed: not a placeholder origin');
  }

  process.stdout.write(renderRunBanner(qaConfig, plan));
}
