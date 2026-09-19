import type { TestCaseDefinition } from "../types.ts";

export const flakeCases: readonly TestCaseDefinition[] = [
  {
    id: "AG-001",
    title: "Flake analytics identifies repeated passed-after-retry executions and reports advisory quarantine state",
    feature: "AG",
    category: "reliability",
    priority: "P1",
    severity: "MEDIUM",
    roles: [],
    environments: ["local"],
    preconditions: ["Run history and the current run manifest are available."],
    dataRequirements: ["Deterministic synthetic history is used by the smoke contract; repository history is read-only analytics input."],
    steps: [
      "Assert the flake analytics schema version and fixed candidate thresholds.",
      "Assert passed-after-retry is the flaky signal and ordinary failures are not counted as flaky.",
      "Assert repeated flaky evidence produces a deterministic candidate with run IDs preserved.",
      "Assert approved quarantine entries are reported advisory-only and never alter the run plan.",
      "Assert expired quarantine entries are excluded when evaluated against an explicit asOf timestamp."
    ],
    expected: "Flake analytics is deterministic and evidence-preserving: flaky executions are derived from passed-after-retry records, candidate generation uses fixed thresholds, quarantine is advisory and explicit, and no test is silently removed from execution.",
    tags: ["flake", "quarantine", "analytics", "phase5"],
    status: "automated",
    regression: "active",
    riskClass: "read-only",
    productionSafe: false,
    expectedSideEffects: "none",
    specPath: "tests/smoke/AG-001.spec.ts",
    blockedReason: null,
    retiredReason: null,
    notes: "Standalone Phase 5 enrichment. The quarantine registry requires human approval and never mutates the execution plan."
  }
 ] as const;
