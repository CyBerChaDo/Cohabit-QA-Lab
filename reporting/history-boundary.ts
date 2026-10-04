/**
 * History write boundary — the single controlled entrance to persistent evidence history.
 *
 * `HistoryStore` (reporting/history.ts) is deliberately a plain class rooted at an explicit
 * directory; that is what lets a test own an isolated store (INFRA-011). But a plain class also
 * means *any* module could construct one on the repository directory and write into it, which is
 * exactly how fabricated evidence entered persistent history once before. The capability was
 * ambient, so nothing about the call site said "this writes real evidence".
 *
 * This module removes the capability rather than policing it:
 *
 *  - `recordRunToHistory` is the ONLY production recording entry point, and it is shaped for real
 *    runs: it refuses a manifest with no run id and refuses records whose spec path is not
 *    absolute (a synthetic or fixture-built manifest). It writes to `HISTORY_STORE_DIR` unless a
 *    directory is injected, which only tests and the reporter ever do.
 *  - `historyStoreForMaintenance` is the read/maintenance surface for the CLI tools. It is typed
 *    without `recordManifest` and, because it is a plain object rather than the store itself, it
 *    cannot expose the writer even at runtime.
 *  - `findHistoryWriteIsolationViolations` is the pure, statically checkable rule that keeps the
 *    boundary honest: no test, fixture or probe may reach the production recording default. It is
 *    enforced by `npm run verify` and pinned by INFRA-014.
 *
 * Nothing here changes `HistoryStore` internals, the manifest schema, or repair semantics.
 */

import { isAbsolute, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { isRunManifest, type RunManifest } from './manifest.ts';
import {
  HistoryStore,
  type HistoryEntry,
  type HistoryRepairReport,
} from './history.ts';

/** The repository's persistent evidence history. Gitignored, never committed. */
export const HISTORY_STORE_DIR = join(ARTIFACTS_ROOT, 'history');

/**
 * Raised when a manifest is refused at the write boundary: it is not shaped like the output of a
 * real run, so recording it would put synthetic evidence into persistent history.
 */
export class HistoryWriteError extends Error {
  override readonly name = 'HistoryWriteError';
}

/**
 * The read/maintenance surface of a history store: everything except recording. Deliberately
 * narrower than `HistoryStore` so the CLI tools cannot write evidence even by accident.
 */
export type HistoryMaintenanceStore = Omit<HistoryStore, 'recordManifest'>;

/**
 * A store an operator tool may read and repair. The returned object is a plain wrapper, not the
 * store itself, so `recordManifest` is absent at runtime as well as in the type.
 */
export function historyStoreForMaintenance(dir: string = HISTORY_STORE_DIR): HistoryMaintenanceStore {
  const store = new HistoryStore(dir);
  return {
    dir: store.dir,
    loadHistory: (): HistoryEntry[] => store.loadHistory(),
    validate: (): void => store.validate(),
    appendOnlyVerified: (): boolean => store.appendOnlyVerified(),
    inspectHistory: (): HistoryRepairReport => store.inspectHistory(),
    repairHistory: (apply: boolean): HistoryRepairReport => store.repairHistory(apply),
  };
}

/**
 * Refuses anything that is not shaped like a real reporter-built manifest.
 *
 * A real run's records come from Playwright, where `test.location.file` is always an absolute
 * path. Synthetic and fixture-built manifests use relative spec paths (for example
 * `tests/a.spec.ts`), which is exactly the shape that leaked into history before. A missing run id
 * is refused because the run id is the history key: without it, the record cannot be correlated
 * with the run that produced it.
 */
function assertRecordableRunManifest(manifest: RunManifest): void {
  const runId = manifest.run?.runId;
  if (typeof runId !== 'string' || runId.trim() === '') {
    throw new HistoryWriteError(
      'refusing to record a manifest with no run id: the run id is the history key and must come from a real run',
    );
  }
  const synthetic = manifest.tests.find((record) => typeof record.file !== 'string' || !isAbsolute(record.file));
  if (synthetic !== undefined) {
    throw new HistoryWriteError(
      `refusing to record a manifest that is not a real run: record file "${String(synthetic.file)}" is not an absolute path. ` +
        'Synthetic or fixture-built manifests must never enter persistent history.',
    );
  }
}

/**
 * The single production recording entry point. The run-manifest reporter is the only caller that
 * omits `storeDir`; tests inject a temp directory so nothing they write can reach real evidence.
 */
export function recordRunToHistory(manifest: RunManifest, storeDir: string = HISTORY_STORE_DIR): void {
  assertRecordableRunManifest(manifest);
  new HistoryStore(storeDir).recordManifest(manifest);
}

/** Run ids are single path segments: letters, digits, dots, underscores and dashes. Anything
 * else — including traversal — is not a recorded run. */
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Phase 18.4 (S8) — the single authority for reading one recorded run manifest.
 *
 * Read-only companion to the write boundary above: it opens no store and writes nothing.
 * An invalid run id, a missing file, or a malformed manifest all yield null (the caller's
 * 404/empty path), so readers never disagree on what counts as a recorded run. Validation is
 * `isRunManifest` from reporting/manifest.ts; `HistoryStore` semantics are untouched.
 */
export function getRunManifest(historyDir: string, runId: string): RunManifest | null {
  if (!RUN_ID_PATTERN.test(runId)) return null;
  let raw: string;
  try {
    raw = readFileSync(join(historyDir, `${runId}.manifest.json`), 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRunManifest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One source file offered to the isolation rule. `path` is repository-relative and POSIX-shaped. */
export interface HistoryWriteSource {
  path: string;
  content: string;
}

/** The single module allowed to reach the production history default: the run-manifest reporter. */
export const HISTORY_WRITE_OWNER = 'reporting/run-manifest-reporter.ts';

/** Modules that define or legitimately reach the production default, exempt from the rule. */
export const HISTORY_WRITE_EXEMPT_PATHS: readonly string[] = [HISTORY_WRITE_OWNER, 'reporting/history-boundary.ts'];

/**
 * Replaces the *contents* of comments and string/template literals with nothing, so the scan
 * cannot be fooled by prose or by a test that quotes a violating call as a fixture. The quote
 * characters are kept so the surrounding token positions still read naturally.
 *
 * Deliberate limitation: a template literal's `${...}` interpolation is removed with its literal.
 * A violating call written only inside an interpolation is therefore not detected; the rule is a
 * guard against the realistic mistake (a test or probe calling the recorder), not an adversary.
 */
function stripLiteralsAndComments(source: string): string {
  let out = '';
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') index++;
      continue;
    }
    if (ch === '/' && source[index + 1] === '*') {
      index += 2;
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index++;
      index += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      out += ch;
      index++;
      while (index < source.length) {
        if (source[index] === '\\') {
          index += 2;
          continue;
        }
        if (source[index] === ch) break;
        index++;
      }
      index++;
      out += ch;
      continue;
    }
    out += ch;
    index++;
  }
  return out;
}

/** Indexes of the `(` that opens each call to `callee` in already-stripped code. */
function callOpenParens(code: string, callee: string): number[] {
  const pattern = new RegExp(`\\b${callee}\\s*\\(`, 'g');
  const opens: number[] = [];
  for (let match = pattern.exec(code); match !== null; match = pattern.exec(code)) {
    opens.push(match.index + match[0].length - 1);
  }
  return opens;
}

/** True when the call at `openParen` passes a second argument (an injected store directory). */
function hasSecondArgument(code: string, openParen: number): boolean {
  let depth = 0;
  for (let index = openParen; index < code.length; index++) {
    const ch = code[index];
    if (ch === '(') {
      depth++;
      continue;
    }
    if (ch === ')') {
      depth--;
      if (depth === 0) return false;
      continue;
    }
    if (ch === ',' && depth === 1) return true;
  }
  return false;
}

/**
 * Pure isolation rule: reports every source that could write synthetic evidence into persistent
 * history. It is deliberately lexical and dependency-free so `npm run verify` can run it without
 * a browser, a store or any filesystem side effects.
 *
 * A source violates isolation when it:
 *  - calls `recordRunToHistory` without injecting a store directory (it would fall back to the
 *    production default);
 *  - references `defaultHistoryStore`, the removed ambient accessor;
 *  - constructs `new HistoryStore(HISTORY_STORE_DIR)` — a store rooted on real history.
 *
 * Reading `HISTORY_STORE_DIR` is allowed: only *writing* to the production directory is a
 * violation. The reporter and this boundary module are exempt by path.
 */
export function findHistoryWriteIsolationViolations(sources: readonly HistoryWriteSource[]): string[] {
  const violations: string[] = [];
  for (const source of sources) {
    if (HISTORY_WRITE_EXEMPT_PATHS.includes(source.path)) continue;
    const code = stripLiteralsAndComments(source.content);

    if (/\bdefaultHistoryStore\b/.test(code)) {
      violations.push(
        `${source.path}: references the removed ambient history-store accessor (defaultHistoryStore); ` +
          'persistent history has exactly one writer and it is reached only through recordRunToHistory',
      );
    }
    if (/\bnew\s+HistoryStore\s*\(\s*HISTORY_STORE_DIR\b/.test(code)) {
      violations.push(
        `${source.path}: constructs a HistoryStore on HISTORY_STORE_DIR, the production evidence directory; ` +
          'tests must inject a temp directory and operator tools must use historyStoreForMaintenance()',
      );
    }
    for (const open of callOpenParens(code, 'recordRunToHistory')) {
      if (!hasSecondArgument(code, open)) {
        violations.push(
          `${source.path}: calls recordRunToHistory without an injected store directory, so a synthetic manifest ` +
            'would enter persistent history; pass an explicit directory or use historyStoreForMaintenance()',
        );
      }
    }
  }
  return violations;
}
