/**
 * Read-only comparison of two run manifests' stable projections.
 *
 * Usage: npm run qa:compare-manifests -- <manifest-a.json> <manifest-b.json>
 *
 * Prints any projection defect and exits 1 if the projections differ, 0 if byte-identical.
 * Reads only the two named files; writes nothing, constructs no store, touches no evidence.
 */

import { readFileSync } from 'node:fs';
import { compareRunProjections } from '../reporting/run-projection.ts';
import type { RunManifest } from '../reporting/manifest.ts';

const [, , manifestAPath, manifestBPath] = process.argv;

if (!manifestAPath || !manifestBPath) {
  console.error('Usage: npm run qa:compare-manifests -- <manifest-a.json> <manifest-b.json>');
  process.exit(2);
}

const a = JSON.parse(readFileSync(manifestAPath, 'utf8')) as RunManifest;
const b = JSON.parse(readFileSync(manifestBPath, 'utf8')) as RunManifest;

const defects = compareRunProjections(a, b);

if (defects.length === 0) {
  console.log('projections identical');
  process.exit(0);
}

for (const defect of defects) {
  console.log(defect);
}
process.exit(1);
