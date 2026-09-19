/**
 * Local artifact restore — `npm run restore`.
 *
 * Restores a backup produced by `npm run backup`. The backup is verified against its manifest
 * before anything is written; a backup that does not verify is refused outright rather than allowed
 * to overwrite good state. Existing files are left untouched unless `--force` is given, so a restore
 * is never a silent clobber.
 *
 *   npm run restore -- --from=artifacts/backups/<timestamp>        — restore into artifacts/
 *   npm run restore -- --from=<dir> --into=<dir>
 *   npm run restore -- --from=<dir> --force                        — overwrite existing files
 *
 * Exit codes: 0 = restore completed; 2 = an argument is invalid; 1 = the backup failed verification
 * or the restore could not be written.
 */

import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { restoreBackup } from '../reporting/backup.ts';

const FROM_PREFIX = '--from=';
const INTO_PREFIX = '--into=';
const FORCE = '--force';

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter(
    (arg) => !arg.startsWith(FROM_PREFIX) && !arg.startsWith(INTO_PREFIX) && arg !== FORCE,
  );
  if (unknown.length > 0) {
    process.stderr.write(
      `restore: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run restore -- ${FROM_PREFIX}<backupDir> [-- ${INTO_PREFIX}<dir>] [-- ${FORCE}]\n`,
    );
    return 2;
  }

  const fromArg = args.find((arg) => arg.startsWith(FROM_PREFIX))?.slice(FROM_PREFIX.length) ?? null;
  if (fromArg === null || fromArg.trim() === '') {
    process.stderr.write(`restore: ${FROM_PREFIX}<backupDir> is required\n`);
    return 2;
  }
  const target = args.find((arg) => arg.startsWith(INTO_PREFIX))?.slice(INTO_PREFIX.length) || ARTIFACTS_ROOT;
  const overwrite = args.includes(FORCE);

  try {
    const report = restoreBackup(fromArg, target, { overwrite });
    process.stdout.write(
      `restore: ${report.restored.length} file(s) restored into ${target}, ${report.skipped.length} skipped` +
        (report.skipped.length > 0 ? ' (existing files kept; use --force to overwrite)' : '') +
        '\n',
    );
    return 0;
  } catch (error) {
    process.stderr.write(`restore failed: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

process.exitCode = main();
