/**
 * Catalog entries for the VISUAL domain — pixel-level layout stability.
 *
 * VISUAL-001 pins the QA Lab's own visual-regression engine: captures are byte-stable, baselines
 * are keyed by subject and viewport profile, drift is reported rather than swallowed, and a corrupt
 * baseline is refused. It is infrastructure today, by the same reasoning as INFRA-017 and NETW-001.
 * The domain stays reserved for real product layout baselines once Cohabit pages exist to compare.
 */

import type { TestCaseDefinition } from '../types.ts';

export const visualCases: readonly TestCaseDefinition[] = [
  {
    id: 'VISUAL-001',
    title: 'Visual captures are byte-stable, baselines are keyed and confined, and drift is reported',
    feature: 'VISUAL',
    category: 'visual',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The QA Lab placeholder server is running for the capture controls; the hashing and baseline-store checks are pure logic and start no browser.',
    ],
    dataRequirements: [
      'None. Captures are of repository-owned harness pages, baselines are written to a temp directory owned by the test and removed afterwards, and no Cohabit page is involved.',
    ],
    steps: [
      'Assert the visual hash is stable for identical bytes and changes on a single-byte difference.',
      'Assert a baseline round-trips by subject and profile, that a missing baseline is absent rather than an error, and that a corrupt record is refused.',
      'Assert a subject slug can never traverse out of the baseline store directory.',
      'Capture the harness page and assert an immediate recapture compares equal.',
      'Change the page and assert the drift is detected with differing hashes.',
    ],
    expected:
      'The visual-regression engine is proven in both directions: an unchanged page compares equal, a changed page is reported as drift, baselines are keyed and confined to their store, and a corrupt baseline cannot be silently recreated. A future green visual run therefore means something, because the same engine has been shown to go red.',
    tags: ['visual', 'read-only', 'phase3'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/VISUAL-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Baselines are reference captures (artifact class A1), never failure evidence, and live under the gitignored artifacts tree. Comparison is by content hash rather than pixel decoding, which is sufficient because every capture comes from the same browser engine in this harness. Not productionSafe: it describes the QA Lab visual engine and screenshots are forbidden evidence in production.',
  },
];