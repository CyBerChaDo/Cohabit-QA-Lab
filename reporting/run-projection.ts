/**
 * The part of a manifest two runs of the same suite must agree on, byte for byte.
 *
 * Removed, because two executions of identical code legitimately differ in them: the run id, the
 * generated-at stamp, the wall-clock start, the elapsed time, and each test's measured duration. The
 * record *array order* is deliberately kept — that is the property under proof, and a projection
 * that discarded it would happily pass a run whose records were serialized in a different sequence.
 */

import type { RunManifest } from './manifest.ts';

export function runProjection(manifest: RunManifest): Record<string, unknown> {
  return {
    schemaVersion: manifest.schemaVersion,
    target: manifest.target,
    projects: manifest.projects,
    artifactPolicy: manifest.artifactPolicy,
    catalogSnapshot: manifest.catalogSnapshot,
    plannedCatalogIds: manifest.coverage.plannedCatalogIds,
    risk: manifest.risk,
    excludedByPolicy: manifest.excludedByPolicy.map((entry) => entry.id),
    nonAutomatedCatalogIds: manifest.nonAutomatedList.map((entry) => entry.id),
    policyViolations: manifest.policyViolations,
    setup: manifest.setup,
    totals: manifest.totals,
    tests: manifest.tests.map((entry) => ({
      catalogId: entry.catalogId,
      kind: entry.kind,
      title: entry.title,
      file: entry.file,
      project: entry.project,
      browser: entry.browser,
      outcome: entry.outcome,
      expectedStatus: entry.expectedStatus,
      retry: entry.retry,
      failureClass: entry.failureClass ?? null,
      failureSummary: entry.failureSummary ?? null,
      evidencePaths: entry.evidencePaths ?? [],
      tags: entry.tags,
    })),
  };
}

/**
 * Why two projections disagree, or an empty array when they agree.
 *
 * A set-identical but order-different difference is reported as its own defect: that is precisely
 * the failure this build exists to prevent, and a generic "tests differ" message would hide it
 * behind what looks like a flake.
 */
export function compareRunProjections(left: RunManifest, right: RunManifest): string[] {
  const defects: string[] = [];
  const leftProjection = runProjection(left);
  const rightProjection = runProjection(right);

  for (const key of Object.keys(leftProjection)) {
    if (key === 'tests') continue;
    if (JSON.stringify(leftProjection[key]) !== JSON.stringify(rightProjection[key])) {
      defects.push(`${key} differs between the two parallel runs`);
    }
  }

  const leftTests = (leftProjection.tests as unknown[]).map((entry) => JSON.stringify(entry));
  const rightTests = (rightProjection.tests as unknown[]).map((entry) => JSON.stringify(entry));

  if (leftTests.length !== rightTests.length) {
    defects.push(`record count differs between the two runs: ${leftTests.length} vs ${rightTests.length}`);
    return defects;
  }

  const leftSerialized = JSON.stringify(leftTests);
  const rightSerialized = JSON.stringify(rightTests);

  if (leftSerialized === rightSerialized) {
    return defects;
  }

  if (JSON.stringify([...leftTests].sort()) === JSON.stringify([...rightTests].sort())) {
    defects.push(
      'the two runs produced the SAME records in a DIFFERENT ORDER — manifest ordering is not deterministic, ' +
        'so a parallel run cannot be reproduced',
    );
    return defects;
  }

  let shown = 0;
  for (let index = 0; index < leftTests.length && shown < 3; index += 1) {
    if (leftTests[index] !== rightTests[index]) {
      defects.push(`record ${index} differs: run 1 ${String(leftTests[index])} vs run 2 ${String(rightTests[index])}`);
      shown += 1;
    }
  }
  return defects;
}
