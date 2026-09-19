/**
 * OPS-003 — defect export deduplicates by catalog identity and counts recurrence in runs.
 *
 * Handing a defect to a tracker is only useful if recurrence and identity are right: five red runs
 * of one check are one defect, not five, and an untagged failure must not be merged with an
 * unrelated one. This spec pins the export engine in both directions:
 *
 *   - IDENTITY — the same catalog id across runs is one defect; an untagged failure is keyed by
 *     title so distinct failures stay distinct;
 *   - RECURRENCE — an occurrence is a run, so several records for one id in one run inflate
 *     nothing, while every record is still retained as evidence;
 *   - WINDOW — first seen and last seen are computed across the supplied runs, and run ids are
 *     chronological;
 *   - PARITY — the JSON and Markdown renderings describe the same defects, and an empty window
 *     exports cleanly.
 *
 * The engine is pure over `HistoryEntry` values, so this spec builds history in memory and never
 * writes the export to disk or turns synthetic evidence into real history.
 */

import { test, expect } from '../../fixtures/test.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import type { ManifestRecord, RunManifest } from '../../reporting/manifest.ts';
import {
  buildDefectExport,
  defectDedupeKey,
  renderDefectExportJson,
  renderDefectExportMarkdown,
} from '../../reporting/defect-export.ts';

const GENERATED_AT = '2026-09-05T00:00:00.000Z';

interface RecordSpec {
  id: string | null;
  title?: string;
  outcome: string;
  project?: string;
}

function record(spec: RecordSpec): ManifestRecord {
  return {
    catalogId: spec.id,
    kind: 'test',
    title: spec.title ?? (spec.id === null ? 'untagged check' : `${spec.id} check`),
    file: `/repo/tests/${spec.id ?? 'untagged'}.spec.ts`,
    project: spec.project ?? 'chromium-desktop',
    browser: 'chromium',
    tags: spec.id === null ? [] : [`@${spec.id}`],
    outcome: spec.outcome,
    expectedStatus: 'passed',
    durationMs: 10,
    retry: 0,
    workerIndex: 0,
    failureSummary: spec.outcome === 'failed' ? 'expected true, received false' : null,
    failureClass: spec.outcome === 'failed' ? 'assertion' : null,
    evidencePaths: [],
  };
}

function entry(runId: string, startedAt: string, records: ManifestRecord[]): HistoryEntry {
  const manifest = {
    schemaVersion: 2,
    generatedAt: startedAt,
    run: { runId, startedAt, durationMs: 1000, expectedTests: records.length, status: 'completed' },
    target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1:4173', production: false },
    gitCommit: null,
    catalogSnapshot: { catalogTotal: 0, automatedTotal: 0, nonRetiredTotal: 0, nonAutomated: 0 },
    projects: ['chromium-desktop'],
    artifactPolicy: {
      name: 'rich',
      trace: 'off',
      screenshot: 'off',
      video: 'off',
      storageState: 'forbidden',
      consoleLogs: 'off',
      networkBodies: 'off',
    },
    coverage: {
      catalogTotal: 0,
      nonRetiredTotal: 0,
      automatedTotal: 0,
      nonAutomated: 0,
      plannedEligible: 0,
      excludedByPolicy: 0,
      plannedCatalogIds: records.filter((item) => item.catalogId !== null).map((item) => item.catalogId as string),
    },
    risk: {},
    excludedByPolicy: [],
    nonAutomatedList: [],
    policyViolations: [],
    totals: {
      total: records.length,
      passed: records.filter((item) => item.outcome === 'passed').length,
      failed: records.filter((item) => item.outcome === 'failed').length,
      timedOut: records.filter((item) => item.outcome === 'timedOut').length,
      skipped: records.filter((item) => item.outcome === 'skipped').length,
      interrupted: 0,
      flaky: 0,
    },
    setup: { projects: [], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
    tests: records,
  };
  return { runId, startedAt, manifest: manifest as unknown as RunManifest };
}

test(
  'the same catalog id failing across runs becomes one defect with one occurrence per run',
  { tag: ['@OPS-003', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const export_ = buildDefectExport(
      [
        entry('run-1', '2026-09-01T00:00:00.000Z', [record({ id: 'OPS-003', outcome: 'failed' })]),
        entry('run-2', '2026-09-02T00:00:00.000Z', [record({ id: 'OPS-003', outcome: 'failed' })]),
        entry('run-3', '2026-09-03T00:00:00.000Z', [record({ id: 'OPS-003', outcome: 'failed' })]),
      ],
      { generatedAt: GENERATED_AT },
    );

    expect(export_.defects).toHaveLength(1);
    const defect = export_.defects[0]!;
    expect(defect.catalogId).toBe('OPS-003');
    expect(defect.occurrences).toBe(3);
    expect(defect.recordCount).toBe(3);
    expect(defect.runIds).toEqual(['run-1', 'run-2', 'run-3']);
    expect(export_.totals).toEqual({ defects: 1, occurrences: 3 });
  },
);

test(
  'several failing records for one id in one run count as one occurrence but keep every record',
  { tag: ['@OPS-003', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const export_ = buildDefectExport(
      [
        entry('run-1', '2026-09-01T00:00:00.000Z', [
          record({ id: 'OPS-001', outcome: 'failed', project: 'chromium-desktop' }),
          record({ id: 'OPS-001', outcome: 'failed', project: 'chromium-mobile' }),
        ]),
      ],
      { generatedAt: GENERATED_AT },
    );

    const defect = export_.defects[0]!;
    expect(defect.occurrences).toBe(1);
    expect(defect.recordCount).toBe(2);
    expect(defect.records).toHaveLength(2);
    expect(defect.runIds).toEqual(['run-1']);
  },
);

test(
  'untagged failures are keyed by title so distinct failures stay distinct',
  { tag: ['@OPS-003', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    expect(defectDedupeKey(null, 'first untagged')).toBe('untagged:first untagged');
    expect(defectDedupeKey('OPS-001', 'ignored title')).toBe('OPS-001');

    const export_ = buildDefectExport(
      [
        entry('run-1', '2026-09-01T00:00:00.000Z', [
          record({ id: null, title: 'first untagged', outcome: 'failed' }),
          record({ id: null, title: 'second untagged', outcome: 'failed' }),
        ]),
      ],
      { generatedAt: GENERATED_AT },
    );

    expect(export_.defects).toHaveLength(2);
    expect(export_.defects.every((defect) => defect.catalogId === null)).toBe(true);
    expect(new Set(export_.defects.map((defect) => defect.title))).toEqual(new Set(['first untagged', 'second untagged']));
  },
);

test(
  'first seen, last seen and run ids are chronological, and defects rank by recurrence',
  { tag: ['@OPS-003', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const export_ = buildDefectExport(
      [
        // Deliberately out of chronological order to prove the engine computes the window.
        entry('run-late', '2026-09-04T00:00:00.000Z', [record({ id: 'OPS-003', outcome: 'failed' })]),
        entry('run-early', '2026-09-01T00:00:00.000Z', [record({ id: 'OPS-003', outcome: 'failed' })]),
        entry('run-mid', '2026-09-03T00:00:00.000Z', [record({ id: 'OPS-001', outcome: 'failed' })]),
      ],
      { generatedAt: GENERATED_AT },
    );

    expect(export_.defects.map((defect) => defect.catalogId)).toEqual(['OPS-003', 'OPS-001']);
    expect(export_.defects[0]!.firstSeen).toBe('2026-09-01T00:00:00.000Z');
    expect(export_.defects[0]!.lastSeen).toBe('2026-09-04T00:00:00.000Z');
    expect(export_.defects[0]!.runIds).toEqual(['run-early', 'run-late']);
  },
);

test(
  'the JSON and Markdown renderings describe the same defects, and an empty window exports cleanly',
  { tag: ['@OPS-003', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const export_ = buildDefectExport(
      [
        entry('run-1', '2026-09-01T00:00:00.000Z', [
          record({ id: 'OPS-003', outcome: 'failed' }),
          record({ id: 'OPS-001', outcome: 'timedOut' }),
        ]),
      ],
      { generatedAt: GENERATED_AT, since: '2026-09-01' },
    );

    const json = JSON.parse(renderDefectExportJson(export_)) as typeof export_;
    const markdown = renderDefectExportMarkdown(export_);
    expect(json.totals).toEqual(export_.totals);
    expect(json.defects.map((defect) => defect.catalogId)).toEqual(export_.defects.map((defect) => defect.catalogId));
    expect(markdown).toContain('OPS-003');
    expect(markdown).toContain('OPS-001');
    expect(markdown).toContain('2026-09-01');
    expect(markdown).toContain('Occurrences');

    const empty = buildDefectExport([], { generatedAt: GENERATED_AT });
    expect(empty.defects).toEqual([]);
    expect(empty.totals).toEqual({ defects: 0, occurrences: 0 });
    expect(renderDefectExportMarkdown(empty)).toContain('No failing checks were recorded');
  },
);
