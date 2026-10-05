/**
 * Release-truth gate — `npm run release:truth`.
 *
 * READ-ONLY. Resolves the `v1.0.0` tag via git, checks the recorded CI run/commit in
 * CHANGELOG.md, verifies CI-commit ancestry of the tag commit, and pins the four accepted
 * visual-divergence pixel counts from `documentation/accepted-failures.md` §3. All evaluation
 * logic lives in `reporting/release-truth.ts`; this command only gathers evidence (read-only
 * git commands and file reads — never a write) and prints the verdict.
 *
 * Exit codes: 0 = release evidence consistent; 1 = any mismatch/unreadable evidence (fail closed);
 *   2 = invalid CLI argument. A non-zero verdict today is the honest answer when the repository
 *   does not contain machine-readable evidence for every assertion — it is not a failure of the
 *   gate itself. The gate never claims visual causality is proven (see `causalityProven: false`).
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  EXPECTED_CI_COMMIT,
  EXPECTED_CI_RUN_ID,
  EXPECTED_TAG_COMMIT,
  evaluateReleaseTruth,
  type ReleaseTruthEvidence,
} from '../reporting/release-truth.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveTagCommit(): string | null {
  try {
    const out = execFileSync('git', ['rev-parse', 'v1.0.0^{commit}'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const sha = out.trim().toLowerCase();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

function checkAncestry(ciCommit: string, tagCommit: string): boolean | null {
  try {
    const result = spawnSync('git', ['merge-base', '--is-ancestor', ciCommit, tagCommit], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    });
    if (result.error) return null;
    // merge-base --is-ancestor exits 0 when true, 1 when false; anything else is indeterminate.
    if (result.status === 0) return true;
    if (result.status === 1) return false;
    return null;
  } catch {
    return null;
  }
}

function readTextOrNull(relativePath: string): string | null {
  try {
    return readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
  } catch {
    return null;
  }
}

function parsePixelCounts(registerText: string): {
  resp002: number | null;
  visual002Default: number | null;
  visual002DetailsExpanded: number | null;
  visual002EchoSubmitted: number | null;
} {
  const none = {
    resp002: null,
    visual002Default: null,
    visual002DetailsExpanded: null,
    visual002EchoSubmitted: null,
  } as const;
  const matches = [...registerText.matchAll(/\*\*([\d,]+)\s*px\*\*/g)]
    .map((m) => Number((m[1] ?? '').replace(/,/g, '')))
    .filter((n) => Number.isInteger(n));
  // The §3 register table lists the four counts in row order:
  // RESP-002, VISUAL-002 default, details-expanded, echo-submitted.
  if (matches.length < 4) {
    return { ...none };
  }
  return {
    resp002: matches[0] ?? null,
    visual002Default: matches[1] ?? null,
    visual002DetailsExpanded: matches[2] ?? null,
    visual002EchoSubmitted: matches[3] ?? null,
  };
}

function main(): number {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    process.stderr.write('release:truth takes no arguments (read-only gate over existing evidence)\n');
    return 2;
  }

  const tagCommit = resolveTagCommit();
  const changelog = readTextOrNull('CHANGELOG.md');
  const register = readTextOrNull('documentation/accepted-failures.md');

  const evidence: ReleaseTruthEvidence = {
    tagCommit,
    changelogContainsCiRunId: changelog === null ? null : changelog.includes(EXPECTED_CI_RUN_ID),
    changelogContainsCiCommit: changelog === null ? null : changelog.includes(EXPECTED_CI_COMMIT),
    ciCommitIsAncestorOfTag:
      tagCommit === null ? null : checkAncestry(EXPECTED_CI_COMMIT, tagCommit),
    pixels:
      register === null
        ? {
            resp002: null,
            visual002Default: null,
            visual002DetailsExpanded: null,
            visual002EchoSubmitted: null,
            registerReadable: false,
          }
        : { ...parsePixelCounts(register), registerReadable: true },
  };

  const result = evaluateReleaseTruth(evidence);
  const lines = [
    '',
    '=== RELEASE TRUTH GATE ===',
    '',
    `tag v1.0.0 ............ ${evidence.tagCommit ?? '(unresolvable)'} (expected ${EXPECTED_TAG_COMMIT})`,
    `CI run in CHANGELOG .... ${evidence.changelogContainsCiRunId === null ? '(CHANGELOG unreadable)' : evidence.changelogContainsCiRunId ? EXPECTED_CI_RUN_ID : '(missing)'}`,
    `CI commit in CHANGELOG . ${evidence.changelogContainsCiCommit === null ? '(CHANGELOG unreadable)' : evidence.changelogContainsCiCommit ? EXPECTED_CI_COMMIT : '(missing)'}`,
    `CI ancestor of tag ..... ${evidence.ciCommitIsAncestorOfTag === null ? '(indeterminate)' : evidence.ciCommitIsAncestorOfTag ? 'yes' : 'no'}`,
    `pixels RESP-002 / VISUAL-002 default / details-expanded / echo-submitted: ${[
      evidence.pixels.resp002,
      evidence.pixels.visual002Default,
      evidence.pixels.visual002DetailsExpanded,
      evidence.pixels.visual002EchoSubmitted,
    ]
      .map((n) => (n === null ? '(unreadable)' : String(n)))
      .join(' / ')}`,
    `visual causality proven: no (consistency gate only, never a causality finding)`,
    '',
  ];
  if (result.ok) {
    lines.push('verdict: CONSISTENT — release evidence agrees.', '');
  } else {
    lines.push('verdict: INCONSISTENT — fail closed:', '');
    for (const failure of result.failures) lines.push(`  - ${failure}`);
    lines.push('');
  }
  process.stdout.write(lines.join('\n'));
  return result.ok ? 0 : 1;
}

process.exitCode = main();
