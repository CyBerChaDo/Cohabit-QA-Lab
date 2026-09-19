/**
 * Backup and restore — local recovery for the QA Lab's own artifacts.
 *
 * The artifacts tree is the QA Lab's evidence: run manifests, the append-only history, baselines,
 * catalog exports. A corrupted or accidentally deleted store is recoverable only if a verifiable
 * copy exists, so this module implements the smallest honest version of that:
 *
 *   - A BACKUP IS MANIFESTED. Every backed-up file is recorded with its size and SHA-256 content
 *     hash, so a backup is not "some files" but a claim that can be checked.
 *   - RESTORE VERIFIES FIRST, THEN WRITES. A restore refuses to run against a backup that fails
 *     verification — a corrupt backup must never be allowed to overwrite good state pretending to
 *     be recovery. It also refuses path traversal and, by default, never clobbers a file that
 *     already exists.
 *   - LOCAL ONLY. Everything is plain filesystem copying under an injected directory. There is no
 *     network, no cloud, no credentials, no schedule: backups are performed by an operator and the
 *     drill is exercised in tests against temp directories.
 *
 * The functions are rooted at explicit directories so the drill can own an isolated tree and never
 * touch real artifacts.
 */

import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export const BACKUP_MANIFEST_NAME = 'backup-manifest.json';

export interface BackupEntry {
  /** POSIX path relative to the backup root; always safe (no absolute, no `..`). */
  path: string;
  bytes: number;
  sha256: string;
}

export interface BackupManifest {
  schemaVersion: 1;
  createdAt: string;
  sourceRoot: string;
  entries: BackupEntry[];
  totals: { files: number; bytes: number };
}

export interface BackupOptions {
  /** Injectable so a backup manifest is reproducible in tests. */
  createdAt?: string;
  /** Skip a relative path (and its subtree); used to keep a backup out of its own source tree. */
  exclude?: (relativePath: string) => boolean;
}

export interface RestoreOptions {
  /** Overwrite files that already exist in the target. Off by default: restore must not clobber silently. */
  overwrite?: boolean;
}

export interface RestoreReport {
  restored: string[];
  skipped: string[];
}

/** Raised when a backup is missing, malformed, or fails its own integrity claim. */
export class BackupIntegrityError extends Error {
  override readonly name = 'BackupIntegrityError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** True for a safe repository-relative POSIX path: no absolute path, no backslash, no `..` segment. */
export function isSafeRelativePath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function toAbsolute(root: string, relativePath: string): string {
  return join(root, ...relativePath.split('/'));
}

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function walkFiles(root: string, prefix: string, exclude?: (relativePath: string) => boolean): string[] {
  const dir = prefix === '' ? root : join(root, ...prefix.split('/'));
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const name of names.sort()) {
    const relativePath = prefix === '' ? name : `${prefix}/${name}`;
    if (exclude !== undefined && exclude(relativePath)) continue;
    const absolute = toAbsolute(root, relativePath);
    const info = statSync(absolute);
    if (info.isDirectory()) found.push(...walkFiles(root, relativePath, exclude));
    else if (info.isFile()) found.push(relativePath);
  }
  return found;
}

/** Every regular file under `root`, as deterministic, hash-bearing entries. Symlinks are ignored. */
export function collectBackupEntries(root: string, options: BackupOptions = {}): BackupEntry[] {
  return walkFiles(root, '', options.exclude).map((relativePath) => {
    const absolute = toAbsolute(root, relativePath);
    return { path: relativePath, bytes: statSync(absolute).size, sha256: sha256File(absolute) };
  });
}

export function buildBackupManifest(root: string, options: BackupOptions = {}): BackupManifest {
  const entries = collectBackupEntries(root, options);
  return {
    schemaVersion: 1,
    createdAt: options.createdAt ?? new Date().toISOString(),
    sourceRoot: root,
    entries,
    totals: {
      files: entries.length,
      bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    },
  };
}

function copyFileAtomically(source: string, destination: string): void {
  const tmp = `${destination}.tmp.${Date.now()}.${Math.random().toString(36).slice(2)}`;
  try {
    copyFileSync(source, tmp);
    renameSync(tmp, destination);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // Best-effort cleanup of the abandoned temp file.
    }
    throw error;
  }
}

/** Persist a manifest next to the copied files. Injectable shape so tests can pin a tampered one. */
export function writeBackupManifest(backupDir: string, manifest: BackupManifest): void {
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, BACKUP_MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * Copy every file under `sourceRoot` into `destinationDir`, then write the manifest. The caller
 * supplies `exclude` to keep a backup from archiving itself when the destination lives inside the
 * source tree.
 */
export function writeBackup(sourceRoot: string, destinationDir: string, options: BackupOptions = {}): BackupManifest {
  if (!existsSync(sourceRoot)) throw new Error(`backup source does not exist: ${sourceRoot}`);
  const manifest = buildBackupManifest(sourceRoot, options);
  for (const entry of manifest.entries) {
    const destination = toAbsolute(destinationDir, entry.path);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileAtomically(toAbsolute(sourceRoot, entry.path), destination);
  }
  writeBackupManifest(destinationDir, manifest);
  return manifest;
}

/** Read and validate a backup manifest. A missing or malformed manifest is refused, not guessed at. */
export function readBackupManifest(backupDir: string): BackupManifest {
  const path = join(backupDir, BACKUP_MANIFEST_NAME);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new BackupIntegrityError(`backup manifest is missing or unreadable: ${path}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BackupIntegrityError(`backup manifest is malformed: ${path}`);
  }
  if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) {
    throw new BackupIntegrityError(`backup manifest has an unexpected shape: ${path}`);
  }
  for (const value of parsed.entries) {
    if (
      !isRecord(value) ||
      typeof value.path !== 'string' ||
      !isSafeRelativePath(value.path) ||
      typeof value.bytes !== 'number' ||
      typeof value.sha256 !== 'string'
    ) {
      throw new BackupIntegrityError(`backup manifest contains an invalid entry: ${path}`);
    }
  }
  return parsed as unknown as BackupManifest;
}

/** Verify every file against the manifest. Returns one human-readable problem per violation. */
export function verifyBackup(backupDir: string, manifest?: BackupManifest): string[] {
  const resolved = manifest ?? readBackupManifest(backupDir);
  const problems: string[] = [];
  for (const entry of resolved.entries) {
    const absolute = toAbsolute(backupDir, entry.path);
    if (!existsSync(absolute)) {
      problems.push(`${entry.path}: missing from the backup`);
      continue;
    }
    const size = statSync(absolute).size;
    if (size !== entry.bytes) problems.push(`${entry.path}: size ${size} != recorded ${entry.bytes}`);
    const hash = sha256File(absolute);
    if (hash !== entry.sha256) problems.push(`${entry.path}: content hash differs from the manifest`);
  }
  return problems;
}

/**
 * Restore a verified backup into `targetRoot`. Fails closed when the backup does not verify, and
 * refuses path traversal even if a manifest somehow passed validation. Existing files are skipped
 * unless `overwrite` is set.
 */
export function restoreBackup(
  backupDir: string,
  targetRoot: string,
  options: RestoreOptions = {},
): RestoreReport {
  const manifest = readBackupManifest(backupDir);
  const problems = verifyBackup(backupDir, manifest);
  if (problems.length > 0) {
    throw new BackupIntegrityError(
      `refusing to restore a backup that fails verification:\n  ${problems.join('\n  ')}`,
    );
  }
  const restored: string[] = [];
  const skipped: string[] = [];
  for (const entry of manifest.entries) {
    if (!isSafeRelativePath(entry.path)) {
      throw new BackupIntegrityError(`refusing to restore unsafe path "${entry.path}"`);
    }
    const destination = toAbsolute(targetRoot, entry.path);
    if (existsSync(destination) && options.overwrite !== true) {
      skipped.push(entry.path);
      continue;
    }
    mkdirSync(dirname(destination), { recursive: true });
    copyFileAtomically(toAbsolute(backupDir, entry.path), destination);
    restored.push(entry.path);
  }
  return { restored, skipped };
}
