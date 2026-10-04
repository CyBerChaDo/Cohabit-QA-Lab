/**
 * The catalog, aggregated.
 *
 * Every catalog entry in the project is reachable from here, which is what allows planning,
 * verification and coverage reporting to work from one list rather than from filenames.
 */

import { infraCases } from './catalog/infra.ts';
import { dataCases } from './catalog/data.ts';
import { a11yCases } from './catalog/a11y.ts';
import { respCases } from './catalog/resp.ts';
import { healthCases } from './catalog/health.ts';
import { networkCases } from './catalog/network.ts';
import { visualCases } from './catalog/visual.ts';
import { operationsCases } from './catalog/operations.ts';
import { cohabitCases } from './catalog/cohabit.ts';
import { metricsCases } from './catalog/metrics.ts';
import { performanceCases } from './catalog/performance.ts';
import { failuresCases } from './catalog/failures.ts';
import { flakeCases } from './catalog/flake.ts';
import { sloCases } from './catalog/slo.ts';
import { aiCases } from './catalog/ai.ts';
import { recommendationsCases } from './catalog/recommendations.ts';
import { riskCases } from './catalog/risk.ts';
import { observatoryCases } from './catalog/observatory.ts';
import { isAutomated, type TestCaseDefinition } from './types.ts';

export const TEST_CATALOG: readonly TestCaseDefinition[] = [
  ...infraCases,
  ...dataCases,
  ...a11yCases,
  ...respCases,
  ...healthCases,
  ...networkCases,
  ...visualCases,
  ...operationsCases,
  ...cohabitCases,
  ...metricsCases,
  ...performanceCases,
  ...failuresCases,
  ...flakeCases,
  ...sloCases,
  ...aiCases,
  ...recommendationsCases,
  ...riskCases,
  ...observatoryCases,
];

export function findTestCase(id: string): TestCaseDefinition | null {
  return TEST_CATALOG.find((testCase) => testCase.id === id) ?? null;
}

export function automatedTestCases(): TestCaseDefinition[] {
  return TEST_CATALOG.filter(isAutomated);
}

export function nonAutomatedTestCases(): TestCaseDefinition[] {
  return TEST_CATALOG.filter((testCase) => !isAutomated(testCase));
}

/** All specs that the catalog says should exist. Used by the verifier. */
export function declaredSpecPaths(): string[] {
  return TEST_CATALOG.map((testCase) => testCase.specPath).filter((path): path is string => path !== null);
}
