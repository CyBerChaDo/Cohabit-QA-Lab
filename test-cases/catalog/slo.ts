import type { TestCaseDefinition } from "./../types.ts";

export const sloCases: readonly TestCaseDefinition[] = [{
  id: "AH-001",
  title: "SLO and observed defect-density analytics are deterministic and evidence-scoped",
  feature: "AH",
  category: "reliability",
  priority: "P1",
  severity: "MEDIUM",
  roles: [],
  environments: ["local"],
  preconditions: ["Execution history and existing AF/AG evidence stores are readable."],
  dataRequirements: ["Synthetic QA Lab history only; no product or production telemetry."],
  steps: [
    "Assert the SLO schema and fixed 99 percent target.",
    "Assert retries do not inflate the evaluated-test denominator.",
    "Assert hard failures consume the fixed 1 percent error budget.",
    "Assert defect-density output is explicitly a proxy and reports AF evidence coverage.",
    "Assert the catalog binds AH-001 to its smoke spec."
  ],
  expected: "AH produces deterministic advisory SLO and observed defect-density proxy analytics from QA Lab execution evidence without mutating stores or making production claims.",
  tags: ["slo","defect-density","analytics","phase5"],
  status: "automated",
  regression: "active",
  riskClass: "read-only",
  productionSafe: false,
  expectedSideEffects: "none",
  specPath: "tests/smoke/AH-001.spec.ts",
  blockedReason: null,
  retiredReason: null,
  notes: "Standalone Phase 5 analytics for the QA Lab itself. The defect-density value is an observed failure proxy, not proof of product defects."
}];
