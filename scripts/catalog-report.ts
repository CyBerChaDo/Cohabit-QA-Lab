/**
 * Coverage report — `npm run catalog:report`.
 *
 * Reports two different numbers on purpose:
 *
 *   total QA coverage  — everything the QA system claims responsibility for, including tests
 *                        that are manual, planned or blocked;
 *   automation coverage — the subset that actually executes.
 *
 * Conflating these is how a project convinces itself it has coverage it does not have. Blocked
 * and planned entries are listed explicitly so the gap is visible rather than inferred.
 */

import { buildCatalogReport } from '../reporting/catalog-report.ts';

function percent(part: number, total: number): string {
  if (total === 0) return 'n/a';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function table(title: string, rows: [string, string, string][]): string[] {
  const lines = ['', title];
  const widthA = Math.max(...rows.map(([a]) => a.length), 6);
  const widthB = Math.max(...rows.map(([, b]) => b.length), 8);
  for (const [a, b, c] of rows) lines.push(`  ${a.padEnd(widthA)}  ${b.padStart(widthB)}  ${c}`);
  return lines;
}

function main(): void {
  // Phase 18.4 (S3): all coverage math comes from reporting/catalog-report.ts — this command
  // owns text formatting and stdout only. `byStatus` intentionally counts the FULL catalog
  // (including retired), per the pinned S3 authority; every other grouping is live-only,
  // exactly as before.
  const report = buildCatalogReport();

  const lines: string[] = ['', '=== QA COVERAGE REPORT ===', ''];

  lines.push(
    `total QA coverage    : ${report.nonRetiredTotal} entries (all non-retired)`,
    `automation coverage  : ${report.automatedTotal} entries (${percent(report.automatedTotal, report.nonRetiredTotal)} of total QA coverage)`,
    `not yet automated    : ${report.nonAutomatedTotal} entries`,
    `retired (excluded)   : ${report.retiredTotal} entries`,
  );

  lines.push(
    ...table(
      'by status (full catalog)',
      (['automated', 'manual', 'planned', 'blocked', 'retired'] as const).map(
        (status): [string, string, string] => [status, String(report.byStatus[status] ?? 0), ''],
      ),
    ),
  );

  const domainRows: [string, string, string][] = report.byDomain.map((domain) => [
    `${domain.code} (${domain.title})`,
    `${domain.automated} / ${domain.total}`,
    domain.total === 0 ? 'no entries yet' : `${percent(domain.automated, domain.total)} automated`,
  ]);
  lines.push(...table('by domain (automated / total)', domainRows));

  const categoryRows: [string, string, string][] = report.byCategory.map(
    ({ category, automated, total }): [string, string, string] => [category, `${automated} / ${total}`, ''],
  );
  lines.push(...table('by category (automated / total)', categoryRows));

  const riskRows: [string, string, string][] = report.byRisk.map(
    ({ risk, count }): [string, string, string] => [
      risk,
      String(count),
      risk === 'read-only' ? 'production-eligible candidates' : 'never production-eligible',
    ],
  );
  lines.push(...table('by risk class', riskRows));

  const priorityRows: [string, string, string][] = report.byPriority.map(
    ({ priority, count }): [string, string, string] => [priority, String(count), ''],
  );
  lines.push(...table('by priority', priorityRows));

  const severityRows: [string, string, string][] = report.bySeverity.map(
    ({ severity, count }): [string, string, string] => [severity, String(count), ''],
  );
  lines.push(...table('by severity', severityRows));

  const unfinished = report.unfinished;
  lines.push('', `not yet automated (${unfinished.length}):`);
  if (unfinished.length === 0) {
    lines.push('  none');
  } else {
    for (const entry of unfinished) {
      const reason = entry.blockedReason ?? entry.retiredReason ?? '';
      lines.push(`  ${entry.id} [${entry.status}/${entry.priority}/${entry.severity}] ${entry.title}${reason === '' ? '' : ` — ${reason}`}`);
    }
  }

  lines.push('', 'Reminder: total QA coverage is not product coverage. It counts what the QA system tracks,', 'not what Cohabit actually does correctly.', '');
  process.stdout.write(lines.join('\n'));
}

main();
