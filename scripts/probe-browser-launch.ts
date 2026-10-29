/**
 * Phase 0 · Step 2 — browser-launch capability probe.
 *
 * The one question this answers: can a real browser start on this machine and drive a page?
 * Presence of a download on disk does not answer it, so the probe actually launches a browser,
 * renders a page and reads the DOM back.
 *
 * Rules this script follows deliberately:
 *  - It installs NOTHING. Missing browsers and missing libraries are reported with the exact
 *    command that would fix them, for a human to approve. Blindly installing system packages on
 *    an unknown distribution is how a "feasibility check" turns into an unplanned system change.
 *  - It never assumes a distribution. Missing libraries are reported as library names plus
 *    suggested package names for the package manager that was actually detected.
 *  - Verdicts are per browser and honest: `runs`, `runs-with-args`, `not-installed`, `fails`.
 *
 * Usage:
 *   npm run probe:browsers                  # chromium, then firefox/webkit if chromium works
 *   node scripts/probe-browser-launch.ts chromium firefox
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium, firefox, webkit } from '@playwright/test';
import type { BrowserVerdict, BrowserVerdictRecord, LaunchReport } from '../helpers/browser-verdicts.ts';
import { qaConfig } from '../configuration/env.ts';
import { enabledProjects, executionHostFor, CHROMIUM_EXECUTABLE_PATH_ENV_VAR, browserLaunchOptions } from '../configuration/projects.ts';

type BrowserLauncher = typeof chromium;
type BrowserName = 'chromium' | 'firefox' | 'webkit';

interface Attempt {
  label: string;
  launchArgs: string[];
  ok: boolean;
  launchMs: number | null;
  pageRenderMs: number | null;
  /** Did a page actually render and answer a DOM query? Launching alone proves little. */
  rendered: boolean;
  error: string | null;
  missingLibraries: string[];
  notInstalled: boolean;
}

interface BrowserProbeResult extends BrowserVerdictRecord {
  attempts: Attempt[];
  executablePath: string | null;
  executableExists: boolean;
  notes: string[];
  /** Result of Playwright's own install-deps resolver, run read-only. */
  systemDependencies: SystemDependencyProbe | null;
}

interface SystemDependencyProbe {
  /** The browser target passed to install-deps. */
  target: string;
  /** `install-deps --dry-run` exits non-zero when packages are missing. */
  exitCode: number | null;
  missingCount: number;
  missingPackages: string[];
  /** Trimmed raw output, kept so a reviewer can see exactly what the resolver reported. */
  outputHead: string | null;
  error: string | null;
}

const LAUNCHERS: Record<BrowserName, BrowserLauncher> = { chromium, firefox, webkit };
const BROWSER_ORDER: BrowserName[] = ['chromium', 'firefox', 'webkit'];

const ARTIFACTS_DIR = resolve('artifacts', 'env');
const REPORT_PATH = join(ARTIFACTS_DIR, 'browser-launch-report.json');

/** Fallback launch arguments, tried only after a default launch fails. */
const FALLBACK_ARGS: Record<BrowserName, string[]> = {
  /*
   * Note: on this machine Playwright already passes --no-sandbox and --disable-dev-shm-usage by
   * default (observed in the launch command line), so this chromium fallback is expected to be
   * redundant. It is kept so that a failure genuinely caused by sandboxing or /dev/shm is still
   * distinguishable from a failure caused by a missing library.
   */
  chromium: ['--no-sandbox', '--disable-dev-shm-usage'],
  firefox: [],
  webkit: [],
};

/**
 * install-deps target: `--only-shell` installs the chromium headless shell, which is the binary
 * headless runs actually launch, so that is the dependency set that matters for chromium.
 */
const DEPS_TARGET: Record<BrowserName, string> = {
  chromium: 'chromium-headless-shell',
  firefox: 'firefox',
  webkit: 'webkit',
};

/**
 * Asks Playwright which system packages this browser needs, WITHOUT installing anything.
 *
 * This deliberately delegates to Playwright's own resolver rather than a hand-written library-to-
 * package table: the resolver knows the detected distribution and its current package naming
 * (Debian 13's t64 transition, for example), and it stays correct across Playwright upgrades. A
 * table maintained here would silently rot and could name a package that does not exist.
 */
function probeSystemDependencies(browser: BrowserName, onlyIfFailing: boolean): SystemDependencyProbe | null {
  if (onlyIfFailing) return null;
  const target = DEPS_TARGET[browser];
  const result = spawnSync('npx', ['--no-install', 'playwright', 'install-deps', '--dry-run', target], {
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 4 * 1024 * 1024,
  });

  if (result.error) {
    return { target, exitCode: null, missingCount: 0, missingPackages: [], outputHead: null, error: result.error.message };
  }

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  const missingPackages = output
    .split('\n')
    .filter((line) => /^ {2}[a-z0-9][a-z0-9+.-]*$/.test(line))
    .map((line) => line.trim());

  return {
    target,
    exitCode: result.status,
    missingCount: missingPackages.length,
    missingPackages,
    outputHead: output.split('\n').slice(0, 12).join('\n'),
    error: null,
  };
}

function parseMissingLibraries(message: string): string[] {
  const found = new Set<string>();
  for (const match of message.matchAll(/([\w.+-]+\.so(?:\.\d+)*)/g)) {
    const name = match[1];
    if (name !== undefined) found.add(name);
  }
  return [...found];
}

function isNotInstalledError(message: string): boolean {
  return /Executable doesn't exist|does not exist at|Please run the following command to download/i.test(message);
}

async function attemptLaunch(
  browser: BrowserName,
  label: string,
  launchArgs: string[],
): Promise<Attempt> {
  const launcher = LAUNCHERS[browser];
  const startedAt = Date.now();
  let launchMs: number | null = null;
  let pageRenderMs: number | null = null;

  try {
    // The same override the project configuration applies, so the verdict is measured against the
    // binary — and the arguments — the suite will actually launch. See browserLaunchOptions in
    // configuration/projects.ts. Fallback attempts append their extra arguments to the configured set.
    const configured = browserLaunchOptions(browser);
    const instance = await launcher.launch({
      ...configured,
      args: [...(configured.args ?? []), ...launchArgs],
    });
    launchMs = Date.now() - startedAt;
    try {
      const page = await instance.newPage();
      const renderStart = Date.now();
      await page.setContent('<h1 id="probe">browser probe</h1>');
      const text = await page.textContent('#probe');
      pageRenderMs = Date.now() - renderStart;
      const rendered = text === 'browser probe';
      if (!rendered) {
        return {
          label,
          launchArgs,
          ok: false,
          launchMs,
          pageRenderMs,
          rendered: false,
          error: `page rendered unexpected content: ${JSON.stringify(text)}`,
          missingLibraries: [],
          notInstalled: false,
        };
      }
      return { label, launchArgs, ok: true, launchMs, pageRenderMs, rendered: true, error: null, missingLibraries: [], notInstalled: false };
    } finally {
      await instance.close();
    }
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return {
      label,
      launchArgs,
      ok: false,
      launchMs,
      pageRenderMs,
      rendered: false,
      // Enough lines to retain the complete "Missing libraries" block, which is the evidence a
      // dependency decision depends on.
      error: message.split('\n').slice(0, 40).join('\n'),
      missingLibraries: parseMissingLibraries(message),
      notInstalled: isNotInstalledError(message),
    };
  }
}

function buildErrorSignature(failureText: string | null, missingLibraries: readonly string[]): string | null {
  if (failureText === null) return null;
  if (missingLibraries.length > 0) {
    const shown = missingLibraries.slice(0, 6).join(', ');
    const rest = missingLibraries.length > 6 ? ` (+${missingLibraries.length - 6} more)` : '';
    return `missing shared libraries: ${shown}${rest}`;
  }
  return failureText.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? 'unknown launch failure';
}

async function probeBrowser(browser: BrowserName): Promise<BrowserProbeResult> {
  const launcher = LAUNCHERS[browser];
  const launchOptions = browserLaunchOptions(browser);
  const executablePath = launchOptions.executablePath ?? launcher.executablePath();
  const executableExists = existsSync(executablePath);
  const notes: string[] = [];

  if (launchOptions.executablePath !== undefined) {
    notes.push(
      `executable overridden by ${CHROMIUM_EXECUTABLE_PATH_ENV_VAR}=${launchOptions.executablePath}; ` +
        'the verdict below describes that binary, which is the one the suite will launch',
    );
  }

  const attempts: Attempt[] = [];
  const first = await attemptLaunch(browser, 'configured', []);
  attempts.push(first);

  let verdict: BrowserVerdict;
  let requiredLaunchArgs: string[] = [];

  if (first.ok) {
    verdict = 'runs';
  } else if (first.notInstalled) {
    verdict = 'not-installed';
    notes.push(`not downloaded; to install: npx playwright install ${browser}`);
  } else {
    const fallbackArgs = FALLBACK_ARGS[browser];
    if (fallbackArgs.length === 0) {
      verdict = 'fails';
    } else {
      const second = await attemptLaunch(browser, `with ${fallbackArgs.join(' ')}`, fallbackArgs);
      attempts.push(second);
      if (second.ok) {
        verdict = 'runs-with-args';
        requiredLaunchArgs = fallbackArgs;
      } else {
        verdict = 'fails';
      }
    }
  }

  const failure = [...attempts].reverse().find((candidate) => !candidate.ok);
  const missingLibraries = [...new Set(attempts.flatMap((candidate) => candidate.missingLibraries))];

  // The signature is a one-line summary for banners and warnings. The complete error text is
  // retained in attempts[].error, so nothing is lost by keeping this short. For a
  // missing-library failure the library list is far more informative than the raw first line
  // (which for firefox and webkit is just the header of a multi-line message).
  const failureText = failure?.error ?? null;
  const errorSignature = buildErrorSignature(failureText, missingLibraries);

  if (browser === 'chromium' && !executableExists) {
    notes.push(
      'the full chromium build is not installed (--only-shell); headless runs use chrome-headless-shell, which is the binary the attempt above launched',
    );
  }
  if (verdict === 'fails' && missingLibraries.length > 0) {
    notes.push('missing shared libraries detected; system package installation is required and was NOT attempted by this script');
  }
  if (verdict === 'runs-with-args') {
    notes.push('launches only with non-default arguments, which must be reflected in the project configuration');
  }

  // A working browser needs no dependency report; a failing one does.
  const needsDeps = verdict === 'fails' && missingLibraries.length > 0;
  const systemDependencies = probeSystemDependencies(browser, !needsDeps);

  return {
    browser,
    verdict,
    requiredLaunchArgs,
    errorSignature,
    attempts,
    executablePath,
    executableExists,
    notes,
    systemDependencies,
  };
}

function suggestPackages(results: readonly BrowserProbeResult[]): string[] {
  const withMissing = results.filter((result) => (result.systemDependencies?.missingCount ?? 0) > 0);
  if (withMissing.length === 0) return [];

  const lines = [
    '',
    'System packages required (NOT installed — approval required before any install):',
  ];
  for (const result of withMissing) {
    const deps = result.systemDependencies;
    if (deps === null) continue;
    lines.push(
      `  ${result.browser}: ${deps.missingCount} package(s) missing (install-deps target "${deps.target}")`,
      `    to install: npx playwright install-deps ${deps.target}`,
    );
  }
  const union = new Set(withMissing.flatMap((result) => result.systemDependencies?.missingPackages ?? []));
  lines.push('', `  distinct packages across all browsers: ${union.size}`);
  return lines;
}

async function main(): Promise<number> {
  const requested = process.argv.slice(2).filter((value): value is BrowserName => BROWSER_ORDER.includes(value as BrowserName));
  const order = requested.length > 0 ? requested : BROWSER_ORDER;

  const results: BrowserProbeResult[] = [];
  for (const browser of order) {
    process.stdout.write(`probing ${browser} … `);
    const result = await probeBrowser(browser);
    results.push(result);
    const measured = result.attempts.find((attempt) => attempt.ok);
    process.stdout.write(
      `${result.verdict}${measured?.launchMs === undefined || measured.launchMs === null ? '' : ` (launch ${measured.launchMs} ms, render ${String(measured.pageRenderMs)} ms)`}\n`,
    );
  }

  /*
   * Every requested browser is attempted, even after another one fails.
   *
   * The original plan was to stop at the first failure to avoid spending downloads. Because
   * `playwright install --only-shell` downloads the default browser set, all three binaries were
   * already on disk, so attempting the rest costs nothing and produces the complete list of
   * missing libraries — which is what a single, well-informed installation decision needs.
   */

  let playwrightVersion: string | null = null;
  try {
    const pkg = JSON.parse(readFileSync(join('node_modules', '@playwright', 'test', 'package.json'), 'utf8')) as { version?: string };
    playwrightVersion = pkg.version ?? null;
  } catch {
    playwrightVersion = null;
  }

  const report: LaunchReport = {
    generatedAt: new Date().toISOString(),
    playwrightVersion,
    results,
  };

  mkdirSync(ARTIFACTS_DIR, { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const summaryLines = [
    '',
    '=== BROWSER LAUNCH PROBE (Phase 0 · Step 2) ===',
    `playwright ${playwrightVersion ?? 'unknown'} · report ${REPORT_PATH}`,
    '',
  ];
  for (const result of results) {
    const measured = result.attempts.find((attempt) => attempt.ok);
    summaryLines.push(
      `${result.browser.padEnd(9)}: ${result.verdict}${measured?.launchMs == null ? '' : ` · launch ${measured.launchMs} ms · render ${String(measured.pageRenderMs)} ms`}`,
      `  executable: ${result.executableExists ? 'present' : 'absent'} (${String(result.executablePath)})`,
    );
    if (result.requiredLaunchArgs.length > 0) summaryLines.push(`  required args: ${result.requiredLaunchArgs.join(' ')}`);
    if (result.systemDependencies !== null) {
      summaryLines.push(
        `  system deps: ${result.systemDependencies.missingCount} missing (target "${result.systemDependencies.target}", install-deps exit ${String(result.systemDependencies.exitCode)})`,
      );
    }
    for (const note of result.notes) summaryLines.push(`  note: ${note}`);
    const failure = result.attempts.find((attempt) => !attempt.ok);
    if (failure !== undefined && failure.error !== null) {
      summaryLines.push(`  first failure (${failure.label}): ${failure.error.split('\n')[0] ?? ''}`);
      for (const line of failure.error.split('\n').slice(1)) summaryLines.push(`    ${line}`);
    }
  }
  summaryLines.push(...suggestPackages(results));

  /*
   * Exit status reflects only the browsers this host actually requires.
   *
   * The probe deliberately launches every browser so the findings are complete, but a browser that
   * ADR-0001 assigns to another host is *expected* not to start here — failing the build for a
   * deliberate decision would make the gate permanently red and therefore ignored. CI, where all three
   * browsers are enabled, still fails loudly if one cannot start.
   */
  const host = executionHostFor(qaConfig.isCi);
  const requiredBrowsers = new Set(enabledProjects(host).map((project) => project.browser));
  const blocked = results.filter(
    (result) => (result.verdict === 'fails' || result.verdict === 'not-installed') && requiredBrowsers.has(result.browser as BrowserName),
  );
  const deferred = results.filter(
    (result) => (result.verdict === 'fails' || result.verdict === 'not-installed') && !requiredBrowsers.has(result.browser as BrowserName),
  );

  summaryLines.push('');
  if (deferred.length > 0) {
    summaryLines.push(
      `Not runnable here but not required on the "${host}" host (assigned elsewhere by ADR-0001): ` +
        `${deferred.map((result) => result.browser).join(', ')}.`,
    );
  }
  if (blocked.length > 0) {
    summaryLines.push(
      `ACTION REQUIRED — ${host} host needs these browsers and they cannot start: ${blocked.map((result) => result.browser).join(', ')}`,
      'This script changed nothing on the system.',
      `  - install missing browsers: npx playwright install ${blocked.map((result) => result.browser).join(' ')}`,
      '  - if shared libraries are missing, review the packages listed above and approve an install',
      '',
    );
  } else {
    const requiredLabel = [...requiredBrowsers].join(', ');
    summaryLines.push(`Every browser required on the "${host}" host launched and rendered a page (${requiredLabel}).`, '');
  }
  summaryLines.push('=== END BROWSER LAUNCH PROBE ===', '');

  process.stdout.write(summaryLines.join('\n'));
  return blocked.length > 0 ? 1 : 0;
}

process.exitCode = await main();
