/**
 * Browser-launch verdicts.
 *
 * Phase 0 establishes which browsers can actually run on this machine; scripts/probe-browser-launch.ts
 * records the verdict. Reading it back here lets preflight warn when the configured project
 * matrix includes a browser that is known not to start — which would otherwise show up as a
 * pile of failures describing the environment rather than the product.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserName, ProjectDefinition } from '../configuration/projects.ts';

export class BrowserUnavailableError extends Error {
  override readonly name = 'BrowserUnavailableError';
}

/** `not-installed` is deliberately distinct from `fails`: an undownloaded browser is not a broken one. */
export type BrowserVerdict = 'runs' | 'runs-with-args' | 'not-installed' | 'fails' | 'not-attempted' | 'unknown';

export interface BrowserVerdictRecord {
  browser: string;
  verdict: BrowserVerdict;
  requiredLaunchArgs: string[];
  errorSignature: string | null;
}

export interface LaunchReport {
  generatedAt: string;
  playwrightVersion: string | null;
  results: BrowserVerdictRecord[];
}

export const LAUNCH_REPORT_FILE = join('artifacts', 'env', 'browser-launch-report.json');

/** Returns null when the probe has not been run yet — absence is expected before Phase 0 Step 2. */
export function readLaunchReport(root: string = process.cwd()): LaunchReport | null {
  let raw: string;
  try {
    raw = readFileSync(join(root, LAUNCH_REPORT_FILE), 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as LaunchReport;
    if (!Array.isArray(parsed.results)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function verdictFor(report: LaunchReport | null, browser: BrowserName): BrowserVerdictRecord | null {
  if (report === null) return null;
  return report.results.find((result) => result.browser === browser) ?? null;
}

/**
 * Warnings about enabled projects whose browser cannot start here. Empty when the probe has not
 * been run, because "not measured yet" is not the same as "broken".
 */
export function projectWarnings(report: LaunchReport | null, projects: readonly ProjectDefinition[]): string[] {
  if (report === null) return [];
  const warnings: string[] = [];
  for (const browser of new Set(projects.map((project) => project.browser))) {
    const verdict = verdictFor(report, browser);
    if (verdict === null) continue;
    if (verdict.verdict === 'fails') {
      warnings.push(
        `enabled projects use browser "${browser}", which failed to launch on this machine (${verdict.errorSignature ?? 'no signature recorded'}); expect environment failures rather than product failures`,
      );
    }
    if (verdict.verdict === 'not-installed') {
      warnings.push(
        `enabled projects use browser "${browser}", which is not downloaded on this machine; run "npx playwright install ${browser}" first`,
      );
    }
  }
  return warnings;
}

/**
 * Hard stop: an enabled project whose browser is *measured* as unable to run here.
 *
 * This is the falsifiable counterpart to the structural invariants in configuration/projects.ts. It
 * compares the configuration against the recorded probe verdict rather than against itself, so it can
 * actually fire — and it will, the moment someone enables Firefox or WebKit locally without installing
 * their dependencies first.
 *
 * Failing the run is the point: the alternative is a suite full of failures that describe this
 * machine's missing libraries rather than Cohabit's behaviour. Deliberately silent when no verdict has
 * been recorded, because "not measured yet" is not the same as "broken".
 */
export function assertEnabledBrowsersAreLaunchable(
  report: LaunchReport | null,
  projects: readonly ProjectDefinition[],
): void {
  if (report === null) return;
  const problems: string[] = [];
  for (const browser of new Set(projects.map((project) => project.browser))) {
    const verdict = verdictFor(report, browser);
    if (verdict === null) continue;
    if (verdict.verdict === 'fails' || verdict.verdict === 'not-installed') {
      const enabledOnes = projects.filter((project) => project.browser === browser).map((project) => project.name);
      problems.push(
        `${browser} is enabled on this host for ${enabledOnes.join(', ')} but is recorded as "${verdict.verdict}" ` +
          `(${verdict.errorSignature ?? 'no signature'})`,
      );
    }
  }
  if (problems.length > 0) {
    throw new BrowserUnavailableError(
      `refusing to run against a browser this machine cannot start:\n  - ${problems.join('\n  - ')}\n` +
        'Either install the dependencies (npm run probe:browsers lists them) and re-record the verdict, ' +
        'or assign the browser to the remote/CI host (ADR-0001 in documentation/decisions.md).',
    );
  }
}
