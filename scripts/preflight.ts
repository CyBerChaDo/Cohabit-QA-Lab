/**
 * Preflight — answer "what would a run do right now?" without running anything.
 *
 * Usage: npm run preflight
 *
 * Exits non-zero on an invalid configuration or an unsafe plan, so it can be used as a gate.
 */

import { qaConfig } from '../configuration/env.ts';
import { assertRunPlanIsSafe, buildRunPlan } from '../configuration/plan.ts';
import { renderRunBanner } from '../configuration/banner.ts';
import { assertEnabledBrowsersAreLaunchable, projectWarnings, readLaunchReport } from '../helpers/browser-verdicts.ts';
import { summariseDisabledProjects } from '../configuration/projects.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';

function main(): number {
  const plan = buildRunPlan(qaConfig, TEST_CATALOG);
  assertRunPlanIsSafe(plan);

  const launchReport = readLaunchReport();
  // Fails preflight rather than letting an unrunnable browser produce misleading failures.
  assertEnabledBrowsersAreLaunchable(launchReport, plan.projects);
  for (const warning of projectWarnings(launchReport, plan.projects)) plan.warnings.push(warning);

  if (launchReport === null) {
    plan.notes.push(
      'No browser-launch verdict recorded yet. Run "npm run probe:browsers" to establish which browsers can start on this machine.',
    );
  }

  process.stdout.write(renderRunBanner(qaConfig, plan));

  // What will NOT run, and why. Absence of a project is otherwise indistinguishable from an
  // oversight, and the reasons differ per host (browser assignment, or viewport phasing).
  const disabledGroups = summariseDisabledProjects(plan.executionHost);
  const disabledCount = disabledGroups.reduce((total, group) => total + group.projects.length, 0);
  if (disabledCount > 0) {
    const sample = (projects: string[]): string =>
      projects.length <= 3 ? projects.join(', ') : `${projects.slice(0, 3).join(', ')} … (+${String(projects.length - 3)} more)`;
    process.stdout.write(
      [`Not enabled on the "${plan.executionHost}" host (${String(disabledCount)} projects):`]
        .concat(disabledGroups.map((group) => `  - ${String(group.projects.length)} project(s): ${group.reason}\n      ${sample(group.projects)}`))
        .concat([''])
        .join('\n'),
    );
  }

  if (plan.counts.automatedEligible === 0) {
    process.stderr.write('preflight: nothing would run — no eligible automated tests in the catalog.\n');
    return 1;
  }
  if (plan.projects.length === 0) {
    process.stderr.write('preflight: nothing would run — no enabled projects.\n');
    return 1;
  }

  process.stdout.write('preflight: OK\n');
  return 0;
}

process.exitCode = main();
