/**
 * OPS-005 — the release-truth gate reports evidence consistency without proving visual causality.
 *
 * A frozen-tree gate is only trustworthy if it fails closed: a mismatch anywhere (tag, CI
 * run/commit, ancestry, accepted pixel counts) or unreadable evidence must read as INCONSISTENT,
 * and a CONSISTENT verdict must never be mistaken for a proven visual root cause. This spec pins
 * the pure evaluator in `reporting/release-truth.ts` in all six required directions:
 *
 *   - VALID — fully consistent evidence is CONSISTENT, with causalityProven false;
 *   - WRONG TAG / WRONG CI / ANCESTRY / PIXELS — each mismatch fails closed;
 *   - MALFORMED — missing/unresolvable/unreadable evidence fails closed.
 *
 * The engine is pure over in-memory evidence fixtures, so this spec builds every case in memory
 * and never resolves a tag, runs git, or reads CHANGELOG, the register, or any Cohabit page.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  buildValidReleaseTruthEvidence,
  EXPECTED_CI_COMMIT,
  EXPECTED_TAG_COMMIT,
  evaluateReleaseTruth,
  type ReleaseTruthEvidence,
} from '../../reporting/release-truth.ts';

function evidence(): ReleaseTruthEvidence {
  const valid = buildValidReleaseTruthEvidence();
  return {
    tagCommit: valid.tagCommit,
    changelogContainsCiRunId: valid.changelogContainsCiRunId,
    changelogContainsCiCommit: valid.changelogContainsCiCommit,
    ciCommitIsAncestorOfTag: valid.ciCommitIsAncestorOfTag,
    pixels: { ...valid.pixels },
  };
}

test(
  'valid matching evidence evaluates CONSISTENT without ever claiming visual causality',
  { tag: ['@OPS-005', '@smoke', '@read-only', '@governance', '@phase21'] },
  async () => {
    const result = evaluateReleaseTruth(evidence());
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.causalityProven).toBe(false);
  },
);

test(
  'a wrong tag commit fails closed',
  { tag: ['@OPS-005', '@read-only', '@governance', '@phase21'] },
  async () => {
    const result = evaluateReleaseTruth({
      ...evidence(),
      tagCommit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    });
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('tag commit mismatch'))).toBe(true);
    expect(result.failures.some((f) => f.includes(EXPECTED_TAG_COMMIT))).toBe(true);
  },
);

test(
  'a wrong CI commit record fails closed',
  { tag: ['@OPS-005', '@read-only', '@governance', '@phase21'] },
  async () => {
    const missingCommit = evaluateReleaseTruth({ ...evidence(), changelogContainsCiCommit: false });
    expect(missingCommit.ok).toBe(false);
    expect(missingCommit.failures.some((f) => f.includes(EXPECTED_CI_COMMIT))).toBe(true);

    const missingRun = evaluateReleaseTruth({ ...evidence(), changelogContainsCiRunId: false });
    expect(missingRun.ok).toBe(false);
    expect(missingRun.failures.some((f) => f.includes('CI run mismatch'))).toBe(true);
  },
);

test(
  'an ancestry mismatch fails closed',
  { tag: ['@OPS-005', '@read-only', '@governance', '@phase21'] },
  async () => {
    const result = evaluateReleaseTruth({ ...evidence(), ciCommitIsAncestorOfTag: false });
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('ancestry mismatch'))).toBe(true);
  },
);

test(
  'a pixel-count drift fails closed',
  { tag: ['@OPS-005', '@read-only', '@governance', '@phase21'] },
  async () => {
    const drifted = evidence();
    const result = evaluateReleaseTruth({
      ...drifted,
      pixels: { ...drifted.pixels, visual002DetailsExpanded: 13787 },
    });
    expect(result.ok).toBe(false);
    expect(
      result.failures.some((f) => f.includes('visual002DetailsExpanded') && f.includes('13786')),
    ).toBe(true);
  },
);

test(
  'malformed or missing evidence fails closed',
  { tag: ['@OPS-005', '@read-only', '@governance', '@phase21'] },
  async () => {
    const noTag = evaluateReleaseTruth({ ...evidence(), tagCommit: null });
    expect(noTag.ok).toBe(false);
    expect(noTag.failures.some((f) => f.includes('tag evidence missing or malformed'))).toBe(true);

    const malformedTag = evaluateReleaseTruth({ ...evidence(), tagCommit: 'not-a-sha' });
    expect(malformedTag.ok).toBe(false);
    expect(malformedTag.failures.some((f) => f.includes('tag evidence missing or malformed'))).toBe(
      true,
    );

    const noChangelog = evaluateReleaseTruth({
      ...evidence(),
      changelogContainsCiRunId: null,
      changelogContainsCiCommit: null,
    });
    expect(noChangelog.ok).toBe(false);
    expect(noChangelog.failures.some((f) => f.includes('CHANGELOG.md could not be read'))).toBe(
      true,
    );

    const noAncestry = evaluateReleaseTruth({ ...evidence(), ciCommitIsAncestorOfTag: null });
    expect(noAncestry.ok).toBe(false);
    expect(noAncestry.failures.some((f) => f.includes('ancestry evidence unavailable'))).toBe(true);

    const noRegister = evaluateReleaseTruth({
      ...evidence(),
      pixels: {
        resp002: null,
        visual002Default: null,
        visual002DetailsExpanded: null,
        visual002EchoSubmitted: null,
        registerReadable: false,
      },
    });
    expect(noRegister.ok).toBe(false);
    expect(noRegister.failures.some((f) => f.includes('register could not be read'))).toBe(true);
  },
);
