/**
 * Catalog export writer — `npm run catalog:export`.
 *
 * Emits the machine-readable catalog mirror so the dashboard and AI-assisted
 * analysis can consume a stable contract without importing TypeScript.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildCatalogExport, type CatalogExport } from '../test-cases/export.ts';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';

const OUTPUT_FILE = join(ARTIFACTS_ROOT, 'catalog', 'catalog.json');

function main(): number {
  const export_: CatalogExport = buildCatalogExport();
  mkdirSync(dirname(OUTPUT_FILE), { recursive: true });
  writeFileSync(OUTPUT_FILE, `${JSON.stringify(export_, null, 2)}\n`, 'utf8');
  process.stdout.write(`catalog export: ${export_.catalog.length} entries → ${OUTPUT_FILE}\n`);
  process.stdout.write(`  total ${export_.counts.total}, automated ${export_.counts.automated}, non-automated ${export_.counts.nonAutomated}\n`);
  process.exitCode = 0;
  return 0;
}

process.exitCode = main();
