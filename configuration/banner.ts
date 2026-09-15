/**
 * The run banner.
 *
 * Every run states, before anything executes, what it is about to do and against what:
 * environment, base URL, browsers, projects, how many tests, and the risk classification.
 * Production gets an unmistakable warning block. The same facts are written into the run
 * manifest, so the banner is evidence rather than decoration.
 *
 * Rendered as plain text with no colour codes: colour does not survive logs, CI output or
 * a terminal on a tablet, and a safety warning must never depend on rendering.
 */

import type { QaConfig } from './env.ts';
import type { RunPlan } from './plan.ts';

const WIDTH = 66;
const RULE = '='.repeat(WIDTH);

function row(label: string, value: string): string {
  return `${label.padEnd(22)}: ${value}`;
}

export function renderRunBanner(config: QaConfig, plan: RunPlan): string {
  const lines: string[] = ['', RULE];

  if (plan.production) {
    lines.push(
      '!!!  WARNING — TARGET ENVIRONMENT IS PRODUCTION  !!!',
      '',
      'This run is restricted to read-only health checks.',
      'Automated tests never mutate production: creating, editing or',
      'deleting data, sending messages, notifications, permission changes,',
      'subscriptions, payments, listing/profile changes and moderation are',
      'blocked structurally, not by warning.',
      'No trace, video, screenshot, HAR, network body or storageState will be',
      'collected, and no mutation artifact can exist.',
      '',
      RULE,
    );
  }

  const mutationState = config.environment.permitsMutation ? 'MUTATION PERMITTED (non-production)' : 'MUTATION FORBIDDEN';
  const projects = plan.projects.map((project) => project.name);
  const browsers = [...new Set(plan.projects.map((project) => project.browser))];

  lines.push(
    plan.production ? 'QA RUN' : `QA RUN · environment : ${plan.environmentName}`,
    row('Environment', `${plan.environmentName} (${plan.safetyClass})`),
    row('Base URL', plan.baseUrl),
    row('Base URL host', plan.baseUrlHost),
    row('Base URL source', config.baseUrlSource),
    row('Execution host', plan.executionHost),
    row('Projects', projects.length > 0 ? projects.join(', ') : 'NONE ENABLED'),
    row('Browsers', browsers.length > 0 ? browsers.join(', ') : 'none'),
    row('Setup projects', plan.setupProjects.length > 0 ? plan.setupProjects.join(', ') : 'none'),
    row('Auth-reuse variants', plan.authenticatedVariants.length > 0 ? plan.authenticatedVariants.join(', ') : 'none'),
    row('Tests planned', String(plan.counts.automatedEligible)),
    row('Est. executions', `${String(plan.counts.estimatedTestExecutions)} (matrix-based)`),
    row('Excluded by policy', String(plan.counts.excludedByPolicy)),
    row('Not automated', String(plan.counts.nonAutomated)),
    row('Risk classification', mutationState),
    row('Risk mix (planned)', `read-only ${plan.riskSummary.readOnly} | mutating ${plan.riskSummary.mutating} | destructive ${plan.riskSummary.destructive}`),
    row('Artifact policy', `${config.artifactPolicy.name} (trace=${config.artifactPolicy.trace}, screenshot=${config.artifactPolicy.screenshot}, storageState=${config.artifactPolicy.storageState})`),
    row('Catalog coverage', `${plan.counts.nonRetiredTotal} non-retired entries (${plan.counts.automatedTotal} automated, ${plan.counts.nonAutomated} not automated)`),
  );

  if (plan.notes.length > 0) {
    lines.push('', 'Notes:');
    for (const note of plan.notes) lines.push(`  - ${note}`);
  }

  if (plan.excluded.length > 0) {
    lines.push('', `Not in this plan (${plan.excluded.length}):`);
    for (const entry of plan.excluded) {
      lines.push(`  - ${entry.testCase.id} [${entry.testCase.status}]: ${entry.decision.reason}`);
    }
  }

  if (plan.warnings.length > 0) {
    lines.push('', 'Configuration warnings:');
    for (const warning of plan.warnings) lines.push(`  ! ${warning}`);
  }

  lines.push(RULE, '');
  return lines.join('\n');
}
