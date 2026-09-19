/**
 * Capture a visual baseline.
 *
 * Usage:
 *   node scripts/visual-baseline.ts --subject VISUAL-001 [--url /] [--profile desktop]
 *                                   [--dir artifacts/baselines] [--settle 150]
 *
 * A manual operator tool: it records the reference capture the VISUAL suite compares against. The
 * default target is the QA Lab's own placeholder origin, and a production environment is refused
 * outright — a reference capture is an artifact, and production never produces screenshot-class
 * evidence. Baselines live under the gitignored artifacts tree and are disposable like all evidence.
 */

import { chromium } from '@playwright/test';
import { qaConfig } from '../configuration/env.ts';
import { BASELINES_DIR } from '../configuration/artifacts.ts';
import { VIEWPORT_PROFILES, type ViewportProfileName } from '../configuration/projects.ts';
import { capturePageSnapshot } from '../helpers/visual-regression/capture.ts';
import { baselineSlug, saveBaseline } from '../helpers/visual-regression/baseline.ts';

interface ScriptArgs {
  subject: string;
  url: string;
  profile: ViewportProfileName;
  directory: string;
  settle: number;
}

function flagValue(argv: readonly string[], flag: string): string | null {
  const index = argv.indexOf(flag);
  if (index === -1) return null;
  return argv[index + 1] ?? null;
}

function parseArgs(argv: readonly string[]): ScriptArgs {
  const subject = flagValue(argv, '--subject');
  if (subject === null || subject.trim() === '') {
    throw new Error('--subject is required (the stable identity the baseline is keyed by)');
  }
  const profileName = flagValue(argv, '--profile') ?? 'desktop';
  if (!(profileName in VIEWPORT_PROFILES)) {
    throw new Error(`unknown --profile "${profileName}"; known profiles: ${Object.keys(VIEWPORT_PROFILES).join(', ')}`);
  }
  const settleRaw = flagValue(argv, '--settle');
  const settle = settleRaw === null ? 150 : Number(settleRaw);
  if (!Number.isFinite(settle) || settle < 0) throw new Error(`--settle must be a non-negative number; received ${String(settleRaw)}`);
  return {
    subject,
    url: flagValue(argv, '--url') ?? '/',
    profile: profileName as ViewportProfileName,
    directory: flagValue(argv, '--dir') ?? BASELINES_DIR,
    settle,
  };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));

  if (qaConfig.environment.safetyClass === 'production') {
    throw new Error('visual baselines are refused in production: screenshots are forbidden evidence there');
  }

  const profile = VIEWPORT_PROFILES[args.profile];
  const target = args.url.startsWith('http') ? args.url : new URL(args.url, qaConfig.baseUrl).toString();

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: profile.width, height: profile.height },
      deviceScaleFactor: profile.deviceScaleFactor,
      isMobile: profile.isMobile,
      hasTouch: profile.hasTouch,
    });
    const page = await context.newPage();
    await page.goto(target);
    const image = await capturePageSnapshot(page, { settleTimeoutMs: args.settle });
    const baseline = await saveBaseline(
      { directory: args.directory },
      { subject: args.subject, profileKey: baselineSlug(args.profile), width: profile.width, height: profile.height, image },
    );
    process.stdout.write(
      `visual baseline recorded (${baseline.subject} @ ${baseline.profileKey}, ${String(baseline.width)}x${String(baseline.height)}): ${baseline.hash}\n`,
    );
    return 0;
  } finally {
    await browser.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(`visual-baseline failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}