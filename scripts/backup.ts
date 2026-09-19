/**
 * Local artifact backup — `npm run backup`.
 *
 * Copies the repository-owned artifacts tree to a timestamped directory under `artifacts/backups/`
 * and writes a manifest carrying each file's size and SHA-256 hash. Local disk only: no network,
 * no credentials, no schedule. The backups directory is excluded from its own source tree, so a
 * backup never archives a previous backup.
 *
 *   npm run backup                          — back up artifacts/ into artifacts/backups/<timestamp>
 *   npm run backup -- --from=<dir>          — back up a different tree
 *   npm run backup -- --out=<dir>           — write the backup somewhere else
 *
 * Exit codes: 0 = backup written; 2 = an argument is invalid; 1 = the copy or manifest write failed.
 */

import { existsSync } from 'node:fs';
import { ARTIFACTS_ROOT, BACKUPS_DIR } from '../configuration/artifacts.ts';
import { writeBackup } from '../reporting/backup.ts';

const FROM_PREFIX = '--from=';
const OUT_PREFIX = '--out=';

function timestampSlug(iso: string): string {
  return iso.replace(/[:.]/g, '-');
}

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !arg.startsWith(FROM_PREFIX) && !arg.startsWith(OUT_PREFIX));
  if (unknown.length > 0) {
    process.stderr.write(
      `backup: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run backup [-- ${FROM_PREFIX}<dir>] [-- ${OUT_PREFIX}<dir>]\n`,
    );
    return 2;
  }

  const source = args.find((arg) => arg.startsWith(FROM_PREFIX))?.slice(FROM_PREFIX.length) || ARTIFACTS_ROOT;
  if (!existsSync(source)) {
    process.stderr.write(`backup: source directory does not exist: ${source}\n`);
    return 2;
  }

  const createdAt = new Date().toISOString();
  const outArg = args.find((arg) => arg.startsWith(OUT_PREFIX))?.slice(OUT_PREFIX.length) ?? null;
  const destination = outArg === null || outArg.trim() === '' ? `${BACKUPS_DIR}/${timestampSlug(createdAt)}` : outArg;

  try {
    const manifest = writeBackup(source, destination, {
      createdAt,
      exclude: (relativePath) => relativePath === 'backups' || relativePath.startsWith('backups/'),
    });
    process.stdout.write(
      `backup: ${manifest.totals.files} file(s), ${manifest.totals.bytes} byte(s) from ${source} → ${destination}\n`,
    );
    return 0;
  } catch (error) {
    process.stderr.write(`backup failed: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

process.exitCode = main();
