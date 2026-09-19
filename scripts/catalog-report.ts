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

import { TEST_CATALOG } from '../test-cases/index.ts';
import { countsTowardTotalCoverage, isAutomated, type TestCaseDefinition } from '../test-cases/types.ts';
import { DOMAINS } from '../test-cases/domains.ts';

function percent(part: number, total: number): string {
  if (total === 0) return 'n/a';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function countBy<T extends string>(entries: readonly TestCaseDefinition[], key: (entry: TestCaseDefinition) => T): Map<T, number> {
  const counts = new Map<T, number>();
  for (const entry of entries) counts.set(key(entry), (counts.get(key(entry)) ?? 0) + 1);
  return counts;
}

function table(title: string, rows: [string, string, string][]): string[] {
  const lines = ['', title];
  const widthA = Math.max(...rows.map(([a]) => a.length), 6);
  const widthB = Math.max(...rows.map(([, b]) => b.length), 8);
  for (const [a, b, c] of rows) lines.push(`  ${a.padEnd(widthA)}  ${b.padStart(widthB)}  ${c}`);
  return lines;
}

function main(): void {
  const live = TEST_CATALOG.filter(countsTowardTotalCoverage);
  const retired = TEST_CATALOG.filter((entry) => entry.status === 'retired');
  const automated = live.filter(isAutomated);

  const lines: string[] = ['', '=== QA COVERAGE REPORT ===', ''];

  lines.push(
    `total QA coverage    : ${live.length} entries (all non-retired)`,
    `automation coverage  : ${automated.length} entries (${percent(automated.length, live.length)} of total QA coverage)`,
    `not yet automated    : ${live.length - automated.length} entries`,
    `retired (excluded)   : ${retired.length} entries`,
  );

  const statusCounts = countBy(live, (entry) => entry.status);
  lines.push(
    ...table(
      'by status (non-retired)',
      (['automated', 'manual', 'planned', 'blocked'] as const).map(
        (status): [string, string, string] => [status, String(statusCounts.get(status) ?? 0), ''],
      ),
    ),
  );

  const domainRows: [string, string, string][] = DOMAINS.map((domain) => {
    const inDomain = live.filter((entry) => entry.feature === domain.code);
    const autoInDomain = inDomain.filter(isAutomated);
    return [
      `${domain.code} (${domain.title})`,
      `${autoInDomain.length} / ${inDomain.length}`,
      inDomain.length === 0 ? 'no entries yet' : `${percent(autoInDomain.length, inDomain.length)} automated`,
    ];
  });
  lines.push(...table('by domain (automated / total)', domainRows));

  const categoryRows = [...countBy(live, (entry) => entry.category).entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category, count]): [string, string, string] => {
      const auto = live.filter((entry) => entry.category === category && isAutomated(entry)).length;
      return [category, `${auto} / ${count}`, ''];
    });
  lines.push(...table('by category (automated / total)', categoryRows));

  const riskRows: [string, string, string][] = (['read-only', 'mutating', 'destructive'] as const).map(
    (risk): [string, string, string] => [
      risk,
      String(live.filter((entry) => entry.riskClass === risk).length),
      risk === 'read-only' ? 'production-eligible candidates' : 'never production-eligible',
    ],
  );
  lines.push(...table('by risk class', riskRows));

  const priorityRows: [string, string, string][] = (['P1', 'P2', 'P3', 'P4'] as const).map(
    (priority): [string, string, string] => [
      priority,
      String(live.filter((entry) => entry.priority === priority).length),
      '',
    ],
  );
  lines.push(...table('by priority', priorityRows));

  const severityRows: [string, string, string][] = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const).map(
    (severity): [string, string, string] => [
      severity,
      String(live.filter((entry) => entry.severity === severity).length),
      '',
    ],
  );
  lines.push(...table('by severity', severityRows));

  const unfinished = live.filter((entry) => !isAutomated(entry));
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
