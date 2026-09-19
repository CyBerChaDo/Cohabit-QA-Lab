/**
 * Defect-handoff export — tracker-neutral JSON and Markdown over recorded history.
 *
 * QA output that dies in the dashboard never fixes anything. This module turns recorded failures
 * into a deduplicated, human- and machine-readable defect list that can be attached to any issue
 * tracker. It is pure: it derives everything from `HistoryEntry` values and returns strings, so the
 * CLI can write files and tests can pin the shape without touching the filesystem.
 *
 * Two rules keep the export honest:
 *
 *  - DEDUPE BY CATALOG IDENTITY. The same catalog id failing in five runs is one defect that
 *    occurred five times, not five defects. An untagged failure has no stable identity, so it is
 *    keyed by its title instead of being merged with unrelated failures.
 *  - AN OCCURRENCE IS A RUN. A catalog id can fail several times inside one run across projects;
 *    that is still one occurrence, with the individual records kept as its evidence. Counting
 *    records as occurrences would inflate recurrence and hide which runs were actually red.
 *
 * Exports carry failure summaries and catalog ids, which are A1-internal, and are written under the
 * gitignored artifacts tree. They never carry evidence payloads — only the manifest's truncated
 * single-line reason.
 */

import type { HistoryEntry } from './history.ts';

export interface DefectRecord {
  runId: string;
  startedAt: string;
  project: string;
  browser: string | null;
  outcome: string;
  failureClass: string | null;
  failureSummary: string | null;
}

export interface ExportedDefect {
  catalogId: string | null;
  /** The identity used for deduplication: the catalog id when present, otherwise a title key. */
  dedupeKey: string;
  title: string;
  /** Number of distinct runs in which this defect occurred. */
  occurrences: number;
  /** Total failing records across those runs (>= occurrences; a run may fail the same id twice). */
  recordCount: number;
  firstSeen: string;
  lastSeen: string;
  runIds: string[];
  records: DefectRecord[];
}

export interface DefectExport {
  schemaVersion: 1;
  generatedAt: string;
  since: string | null;
  entriesExamined: number;
  defects: ExportedDefect[];
  totals: { defects: number; occurrences: number };
}

export interface DefectExportOptions {
  /** Defaults to now; injectable so an export is reproducible in tests. */
  generatedAt?: string;
  /** Display-only: the `--since` window the caller applied before building the export. */
  since?: string | null;
}

function isDefectOutcome(outcome: string): boolean {
  return outcome === 'failed' || outcome === 'timedOut';
}

/** The dedupe identity of a failing record: its catalog id, or a title key for untagged failures. */
export function defectDedupeKey(catalogId: string | null, title: string): string {
  if (catalogId !== null && catalogId.trim() !== '') return catalogId;
  return `untagged:${title.trim()}`;
}

/**
 * Build a deduplicated defect export from recorded history. Execution runs and invocations are both
 * inspected (an invocation has no failing records by construction, so it contributes nothing), and
 * records without a catalog id are kept under a title key.
 */
export function buildDefectExport(
  entries: readonly HistoryEntry[],
  options: DefectExportOptions = {},
): DefectExport {
  const byKey = new Map<string, ExportedDefect>();

  for (const entry of entries) {
    for (const record of entry.manifest.tests) {
      if (record.kind !== 'test' || !isDefectOutcome(record.outcome)) continue;
      const catalogId = record.catalogId;
      const key = defectDedupeKey(catalogId, record.title);
      const existing = byKey.get(key);
      const defectRecord: DefectRecord = {
        runId: entry.runId,
        startedAt: entry.startedAt,
        project: record.project,
        browser: record.browser,
        outcome: record.outcome,
        failureClass: record.failureClass ?? null,
        failureSummary: record.failureSummary,
      };

      if (existing === undefined) {
        byKey.set(key, {
          catalogId,
          dedupeKey: key,
          title: record.title,
          occurrences: 1,
          recordCount: 1,
          firstSeen: entry.startedAt,
          lastSeen: entry.startedAt,
          runIds: [entry.runId],
          records: [defectRecord],
        });
        continue;
      }

      // A defect is already known: add evidence, but count the run only once.
      const alreadySeenRun = existing.runIds.includes(entry.runId);
      if (!alreadySeenRun) {
        existing.runIds.push(entry.runId);
        existing.occurrences++;
      }
      existing.recordCount++;
      existing.records.push(defectRecord);
      if (Date.parse(entry.startedAt) < Date.parse(existing.firstSeen)) existing.firstSeen = entry.startedAt;
      if (Date.parse(entry.startedAt) > Date.parse(existing.lastSeen)) existing.lastSeen = entry.startedAt;
    }
  }

  for (const defect of byKey.values()) {
    const startedAtOf = new Map<string, string>();
    for (const record of defect.records) if (!startedAtOf.has(record.runId)) startedAtOf.set(record.runId, record.startedAt);
    defect.runIds.sort((a, b) => Date.parse(startedAtOf.get(a) ?? '') - Date.parse(startedAtOf.get(b) ?? ''));
  }

  const defects = [...byKey.values()].sort((a, b) => {
    if (b.occurrences !== a.occurrences) return b.occurrences - a.occurrences;
    const byLastSeen = Date.parse(b.lastSeen) - Date.parse(a.lastSeen);
    if (byLastSeen !== 0) return byLastSeen;
    return a.dedupeKey.localeCompare(b.dedupeKey);
  });

  return {
    schemaVersion: 1,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    since: options.since ?? null,
    entriesExamined: entries.length,
    defects,
    totals: {
      defects: defects.length,
      occurrences: defects.reduce((sum, defect) => sum + defect.occurrences, 0),
    },
  };
}

/** Stable, pretty-printed JSON for machine consumers. */
export function renderDefectExportJson(export_: DefectExport): string {
  return `${JSON.stringify(export_, null, 2)}\n`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
}

/** A hand-off ready Markdown table plus per-defect evidence, newest and most frequent first. */
export function renderDefectExportMarkdown(export_: DefectExport): string {
  const window = export_.since ? `entries started at/after ${export_.since}` : 'all recorded history';
  const lines: string[] = [
    '# Defect handoff export',
    '',
    `Generated: ${export_.generatedAt}`,
    `Window: ${window} (${export_.entriesExamined} history entr${export_.entriesExamined === 1 ? 'y' : 'ies'} examined)`,
    `Defects: ${export_.totals.defects} — occurrences across runs: ${export_.totals.occurrences}`,
    '',
  ];

  if (export_.defects.length === 0) {
    lines.push('No failing checks were recorded in this window.', '');
    return lines.join('\n');
  }

  lines.push('| Catalog id | Title | Runs | First seen | Last seen | Latest reason |');
  lines.push('|---|---|---|---|---|---|');
  for (const defect of export_.defects) {
    const latest = [...defect.records].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
    lines.push(
      `| ${escapeCell(defect.catalogId ?? '— (untagged)')} | ${escapeCell(defect.title)} | ${defect.occurrences} | ` +
        `${escapeCell(defect.firstSeen)} | ${escapeCell(defect.lastSeen)} | ${escapeCell(latest?.failureSummary ?? 'not recorded')} |`,
    );
  }
  lines.push('');

  lines.push('## Defect detail', '');
  for (const defect of export_.defects) {
    lines.push(`### ${defect.catalogId ?? '(untagged)'} — ${defect.title}`);
    lines.push(
      `Occurrences: ${defect.occurrences} run(s), ${defect.recordCount} failing record(s). First seen ${defect.firstSeen}; last seen ${defect.lastSeen}.`,
    );
    lines.push('');
    lines.push(`Runs: ${defect.runIds.join(', ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
