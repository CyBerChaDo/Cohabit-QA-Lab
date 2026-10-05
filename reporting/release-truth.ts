/**
 * Release-truth evidence gate — pure engine (Phase 21.1B).
 *
 * Answers one question honestly: does the repository's own machine-readable evidence agree that
 * the `v1.0.0` tag, the recorded CI run, and the accepted visual-divergence register describe the
 * same frozen tree? It is a consistency check over existing evidence, not a proof of visual
 * causality — `causalityProven` is always `false` by design (see Phase 21.1A forensics).
 *
 * Pinned expectations (Phase 21 scope):
 *   expected tag commit ... `fb9f243e21fe0137faf8e64dfa0184b16e181cdc`
 *   expected CI run ....... `36979733180` at `efd6c67235bd5fd0b31aaa1c512344d46fb1c432`
 *   ancestry .............. CI commit must be an ancestor of the tag commit
 *   accepted pixels ....... RESP-002 12715, VISUAL-002 default 12715,
 *                           details-expanded 13786, echo-submitted 13342
 *                           (as recorded in `documentation/accepted-failures.md` §3)
 *
 * The engine is pure: evidence gathering (git/file reads) lives in `scripts/release-truth.ts`;
 * this module only evaluates. Missing or malformed evidence fails closed. No clock, no randomness,
 * no locale-sensitive ordering, no writes of any kind.
 */

export const EXPECTED_TAG_COMMIT = 'fb9f243e21fe0137faf8e64dfa0184b16e181cdc';

export const EXPECTED_CI_COMMIT = 'efd6c67235bd5fd0b31aaa1c512344d46fb1c432';

export const EXPECTED_CI_RUN_ID = '36979733180';

export const EXPECTED_PIXELS = {
  resp002: 12715,
  visual002Default: 12715,
  visual002DetailsExpanded: 13786,
  visual002EchoSubmitted: 13342,
} as const;

export type ReleaseTruthPixelKey = keyof typeof EXPECTED_PIXELS;

export interface ReleaseTruthPixelEvidence {
  readonly resp002: number | null;
  readonly visual002Default: number | null;
  readonly visual002DetailsExpanded: number | null;
  readonly visual002EchoSubmitted: number | null;
  /** False when the accepted-failures register could not be read at all. */
  readonly registerReadable: boolean;
}

export interface ReleaseTruthEvidence {
  /** Resolved `v1.0.0` commit SHA, or null when the tag is missing/unresolvable/malformed. */
  readonly tagCommit: string | null;
  /** Null when CHANGELOG.md could not be read; otherwise whether it names the CI run/commit. */
  readonly changelogContainsCiRunId: boolean | null;
  readonly changelogContainsCiCommit: boolean | null;
  /** Null when the git ancestry check could not run; otherwise whether CI commit is an ancestor. */
  readonly ciCommitIsAncestorOfTag: boolean | null;
  readonly pixels: ReleaseTruthPixelEvidence;
}

export interface ReleaseTruthResult {
  readonly ok: boolean;
  readonly failures: string[];
  /**
   * Always false. This gate checks that release *evidence* is consistent; it never claims the
   * visual-divergence root cause is proven. The field exists so no consumer can mistake a
   * CONSISTENT verdict for a causality finding.
   */
  readonly causalityProven: false;
}

const SHA40 = /^[0-9a-f]{40}$/;

function validEvidence(): ReleaseTruthEvidence {
  return {
    tagCommit: EXPECTED_TAG_COMMIT,
    changelogContainsCiRunId: true,
    changelogContainsCiCommit: true,
    ciCommitIsAncestorOfTag: true,
    pixels: {
      resp002: EXPECTED_PIXELS.resp002,
      visual002Default: EXPECTED_PIXELS.visual002Default,
      visual002DetailsExpanded: EXPECTED_PIXELS.visual002DetailsExpanded,
      visual002EchoSubmitted: EXPECTED_PIXELS.visual002EchoSubmitted,
      registerReadable: true,
    },
  };
}

export function evaluateReleaseTruth(evidence: ReleaseTruthEvidence): ReleaseTruthResult {
  const failures: string[] = [];

  if (evidence.tagCommit === null || !SHA40.test(evidence.tagCommit)) {
    failures.push('tag evidence missing or malformed: v1.0.0 did not resolve to a 40-hex commit SHA');
  } else if (evidence.tagCommit !== EXPECTED_TAG_COMMIT) {
    failures.push(`tag commit mismatch: expected ${EXPECTED_TAG_COMMIT}, found ${evidence.tagCommit}`);
  }

  if (evidence.changelogContainsCiRunId === null || evidence.changelogContainsCiCommit === null) {
    failures.push('CI evidence unreadable: CHANGELOG.md could not be read');
  } else {
    if (!evidence.changelogContainsCiRunId) {
      failures.push(`CI run mismatch: CHANGELOG.md does not record run ${EXPECTED_CI_RUN_ID}`);
    }
    if (!evidence.changelogContainsCiCommit) {
      failures.push(`CI commit mismatch: CHANGELOG.md does not record commit ${EXPECTED_CI_COMMIT}`);
    }
  }

  if (evidence.ciCommitIsAncestorOfTag === null) {
    failures.push('ancestry evidence unavailable: git merge-base check could not run');
  } else if (!evidence.ciCommitIsAncestorOfTag) {
    failures.push(`ancestry mismatch: ${EXPECTED_CI_COMMIT} is not an ancestor of ${EXPECTED_TAG_COMMIT}`);
  }

  if (!evidence.pixels.registerReadable) {
    failures.push('pixel evidence unreadable: accepted-failures register could not be read');
  } else {
    const keys: readonly ReleaseTruthPixelKey[] = [
      'resp002',
      'visual002Default',
      'visual002DetailsExpanded',
      'visual002EchoSubmitted',
    ];
    for (const key of keys) {
      const found = evidence.pixels[key];
      const expected = EXPECTED_PIXELS[key];
      if (found === null) {
        failures.push(`pixel evidence malformed: no readable count for ${key}`);
      } else if (found !== expected) {
        failures.push(`pixel mismatch for ${key}: expected ${expected}, found ${found}`);
      }
    }
  }

  return { ok: failures.length === 0, failures, causalityProven: false };
}

/** Canonical fully-consistent evidence (used by the CLI happy path and the spec's valid case). */
export function buildValidReleaseTruthEvidence(): ReleaseTruthEvidence {
  return validEvidence();
}
