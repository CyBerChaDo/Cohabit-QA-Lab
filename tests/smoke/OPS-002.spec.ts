/**
 * OPS-002 — backup and restore verify integrity, reproduce state, and refuse to clobber or escape.
 *
 * A backup that has never been restored is a hope, not a recovery plan. This drill exercises the
 * real engine against throwaway temp directories and pins the properties that make recovery safe:
 *
 *   - MANIFESTED — a backup records every file's size and content hash, so "it is backed up" is a
 *     checkable claim;
 *   - FAIL-CLOSED — a tampered backup fails verification and restore refuses to write from it, so a
 *     corrupt backup can never overwrite good state while claiming to be recovery;
 *   - REPRODUCIBLE — a verified restore rebuilds the tree in a fresh target;
 *   - NON-DESTRUCTIVE — existing files are kept unless the caller explicitly opts into overwriting;
 *   - CONTAINED — a manifest entry that tries to escape the target is refused, not followed.
 *
 * Everything happens in `mkdtemp` directories; no real artifact, history store or Cohabit page is
 * touched, and the temp trees are removed after each test.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { test, expect } from '../../fixtures/test.ts';
import {
  BACKUP_MANIFEST_NAME,
  BackupIntegrityError,
  readBackupManifest,
  restoreBackup,
  verifyBackup,
  writeBackup,
  writeBackupManifest,
} from '../../reporting/backup.ts';

const TEMP_ROOTS: string[] = [];

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  TEMP_ROOTS.push(dir);
  return dir;
}

function writeFile(root: string, relativePath: string, content: string): void {
  const absolute = join(root, ...relativePath.split('/'));
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content, 'utf8');
}

test.afterEach(() => {
  for (const dir of TEMP_ROOTS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test(
  'a backup manifests every file with size and content hash, and verifies clean',
  { tag: ['@OPS-002', '@smoke', '@read-only', '@recovery', '@phase3'] },
  async () => {
    const source = tempRoot('qa-backup-src-');
    writeFile(source, 'a.txt', 'alpha');
    writeFile(source, 'nested/b.txt', 'beta');
    const backup = join(tempRoot('qa-backup-dst-'), 'backup');

    const manifest = writeBackup(source, backup, { createdAt: '2026-09-01T00:00:00.000Z' });

    expect(manifest.totals).toEqual({ files: 2, bytes: 'alpha'.length + 'beta'.length });
    expect(manifest.entries.map((entry) => entry.path)).toEqual(['a.txt', 'nested/b.txt']);
    expect(manifest.entries.every((entry) => entry.sha256.length === 64)).toBe(true);
    expect(existsSync(join(backup, BACKUP_MANIFEST_NAME))).toBe(true);
    expect(readBackupManifest(backup).totals.files).toBe(2);
    expect(verifyBackup(backup)).toEqual([]);
  },
);

test(
  'a tampered backup fails verification and restore refuses to write from it',
  { tag: ['@OPS-002', '@smoke', '@read-only', '@recovery', '@phase3'] },
  async () => {
    const source = tempRoot('qa-backup-src-');
    writeFile(source, 'a.txt', 'alpha');
    const backup = join(tempRoot('qa-backup-dst-'), 'backup');
    writeBackup(source, backup);

    writeFileSync(join(backup, 'a.txt'), 'ALPHA-TAMPERED', 'utf8');
    const problems = verifyBackup(backup);
    expect(problems.length).toBeGreaterThan(0);

    const target = tempRoot('qa-backup-target-');
    expect(() => restoreBackup(backup, target)).toThrow(BackupIntegrityError);
    expect(existsSync(join(target, 'a.txt')), 'a corrupt backup must not leave partial state').toBe(false);
  },
);

test(
  'a verified restore reproduces the backed-up files in a fresh target',
  { tag: ['@OPS-002', '@smoke', '@read-only', '@recovery', '@phase3'] },
  async () => {
    const source = tempRoot('qa-backup-src-');
    writeFile(source, 'a.txt', 'alpha');
    writeFile(source, 'nested/b.txt', 'beta');
    const backup = join(tempRoot('qa-backup-dst-'), 'backup');
    writeBackup(source, backup);

    const target = tempRoot('qa-backup-target-');
    const report = restoreBackup(backup, target);

    expect(report.restored.sort()).toEqual(['a.txt', 'nested/b.txt']);
    expect(report.skipped).toEqual([]);
    expect(readFileSync(join(target, 'a.txt'), 'utf8')).toBe('alpha');
    expect(readFileSync(join(target, 'nested', 'b.txt'), 'utf8')).toBe('beta');
  },
);

test(
  'existing target files are preserved by default and replaced only with overwrite',
  { tag: ['@OPS-002', '@smoke', '@read-only', '@recovery', '@phase3'] },
  async () => {
    const source = tempRoot('qa-backup-src-');
    writeFile(source, 'a.txt', 'from-backup');
    const backup = join(tempRoot('qa-backup-dst-'), 'backup');
    writeBackup(source, backup);

    const target = tempRoot('qa-backup-target-');
    writeFile(target, 'a.txt', 'keep me');

    const first = restoreBackup(backup, target);
    expect(first.skipped).toEqual(['a.txt']);
    expect(first.restored).toEqual([]);
    expect(readFileSync(join(target, 'a.txt'), 'utf8')).toBe('keep me');

    const forced = restoreBackup(backup, target, { overwrite: true });
    expect(forced.restored).toEqual(['a.txt']);
    expect(readFileSync(join(target, 'a.txt'), 'utf8')).toBe('from-backup');
  },
);

test(
  'a manifest entry that tries to escape the target is refused, not followed',
  { tag: ['@OPS-002', '@smoke', '@read-only', '@recovery', '@phase3'] },
  async () => {
    const backup = tempRoot('qa-backup-bad-');
    writeBackupManifest(backup, {
      schemaVersion: 1,
      createdAt: '2026-09-01T00:00:00.000Z',
      sourceRoot: 'elsewhere',
      entries: [{ path: '../escape.txt', bytes: 4, sha256: '0'.repeat(64) }],
      totals: { files: 1, bytes: 4 },
    });

    expect(() => readBackupManifest(backup)).toThrow(BackupIntegrityError);
    expect(() => restoreBackup(backup, tempRoot('qa-backup-target-'))).toThrow(BackupIntegrityError);
  },
);
