/**
 * Evidence history store — append-only, keyed by run id, fail-closed on corruption.
 *
 * The store turns write-once run manifests into trend and flake evidence. Three properties are
 * structural:
 *
 *  - Append-only: a run id is written at most once; re-recording the same id is a no-op, never
 *    an overwrite. The index is the single source of truth for the inventory — a manifest that
 *    is not referenced by the index (an interrupted write, an abandoned temp file) is invisible
 *    and harmless.
 *  - Atomic per artifact: index.json and each run manifest are written to a unique temp file in
 *    the same directory and renamed into place, so a crash or signal during a write never leaves
 *    a partially-written file that becomes a valid history entry.
 *  - Fail-closed on corruption: a missing index is a fresh store (empty history), but a
 *    malformed index, or an index entry whose manifest is missing, malformed or mismatched,
 *    raises HistoryIntegrityError naming the offending artifact instead of silently discarding
 *    evidence.
 *
 * A failed manifest write never fails a run (records are evidence; a run result must not depend
 * on the store being writable), but a corrupt store must not be written into either — recording
 * then fails closed and loudly.
 *
 * This module is the engine, deliberately rooted at an explicit directory so tests can own an
 * isolated store. It is not the production entrance: real runs record through
 * reporting/history-boundary.ts, which validates that a manifest came from a real run and is the
 * only place that resolves the repository's history directory.
 */

import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { findRunCompletenessDefect, findRunCoverageDefect, type RunManifest } from './manifest.ts';

export interface HistoryEntry {
  runId: string;
  startedAt: string;
  manifest: RunManifest;
}

/**
 * Raised when the history store exists but cannot be trusted. `artifact` names the offending
 * path, so tooling can identify it without embedding needless detail.
 */
export class HistoryIntegrityError extends Error {
  override readonly name = 'HistoryIntegrityError';
  readonly artifact: string;
  constructor(
    message: string,
    artifact: string,
  ) {
    super(message);
    this.artifact = artifact;
  }
}

/**
 * Outcome of an integrity inspection or a repair.
 *
 * `valid`, `dangling` and `malformed` classify every indexed run without failing closed:
 *  - valid     — manifest present, parseable, and its run.runId matches the index entry;
 *  - dangling  — index entry references a manifest file that does not exist (repairable);
 *  - malformed — manifest present but unparseable or mismatched (refused, never auto-deleted).
 *
 * `orphanManifests` are manifest files that no index entry references; they are never touched.
 * `removed` is populated only by an apply; a dry run leaves it empty. `refusedReason` is set
 * when a repair cannot proceed safely and refuses to guess.
 */
export interface HistoryRepairReport {
  valid: string[];
  dangling: string[];
  malformed: string[];
  orphanManifests: string[];
  removed: string[];
  refusedReason: string | null;
}

function readOptional(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error as { code?: unknown }).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseIndex(raw: string, path: string): HistoryEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HistoryIntegrityError('history index is malformed or corrupted', path);
  }
  if (!Array.isArray(parsed)) {
    throw new HistoryIntegrityError('history index is not an array', path);
  }
  return parsed.map((value, index) => {
    if (!isRecord(value)) {
      throw new HistoryIntegrityError(`history index entry ${index} is not an object`, path);
    }
    const { runId, startedAt, manifest } = value;
    if (typeof runId !== 'string' || runId === '') {
      throw new HistoryIntegrityError(`history index entry ${index} has no run id`, path);
    }
    if (typeof startedAt !== 'string') {
      throw new HistoryIntegrityError(`history index entry ${index} has no startedAt`, path);
    }
    if (!isRecord(manifest)) {
      throw new HistoryIntegrityError(`history index entry ${index} has no manifest`, path);
    }
    return { runId, startedAt, manifest: manifest as unknown as RunManifest };
  });
}

/**
 * A store is scoped to one directory and holds no shared mutable state, so concurrent workers
 * and tools can each own an isolated store without interfering with each other.
 */
export class HistoryStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  private indexPath(): string {
    return join(this.dir, 'index.json');
  }

  private manifestPath(runId: string): string {
    return join(this.dir, `${runId}.manifest.json`);
  }

  private ensureDir(): void {
    mkdirSync(this.dir, { recursive: true });
  }

  /**
   * Write content to path atomically: write to a unique temp file in the same directory, then
   * rename into place. Same-directory rename is atomic on POSIX filesystems.
   */
  private writeFileAtomically(path: string, content: string): void {
    const tmp = join(dirname(path), `.${basename(path)}.tmp.${Date.now()}.${Math.random().toString(36).slice(2)}`);
    try {
      writeFileSync(tmp, content, 'utf8');
      renameSync(tmp, path);
    } catch (error) {
      try {
        unlinkSync(tmp);
      } catch {
        // Best-effort cleanup of the abandoned temp file.
      }
      throw error;
    }
  }

  /**
   * Read and parse the history index. A missing index is a fresh store (empty history); any
   * other read or shape violation raises HistoryIntegrityError naming the index artifact.
   */
  private readIndex(): HistoryEntry[] {
    const raw = readOptional(this.indexPath());
    if (raw === null) return [];
    return parseIndex(raw, this.indexPath());
  }

  /**
   * Resolve an indexed run against its manifest artifact. An index entry whose manifest is
   * missing, malformed or mismatched is corruption, reported fail-closed.
   */
  private resolveManifest(entry: HistoryEntry): HistoryEntry {
    const path = this.manifestPath(entry.runId);
    const raw = readOptional(path);
    if (raw === null) {
      throw new HistoryIntegrityError(`history index references a manifest that does not exist: ${entry.runId}`, path);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new HistoryIntegrityError(`history run manifest is malformed or corrupted: ${entry.runId}`, path);
    }
    if (!isRecord(parsed) || !isRecord(parsed.run) || parsed.run.runId !== entry.runId) {
      throw new HistoryIntegrityError(`history run manifest does not match the index: ${entry.runId}`, path);
    }
    return { ...entry, manifest: parsed as unknown as RunManifest };
  }

  /** All recorded history entries, oldest first. Empty only for a genuinely fresh store. */
  loadHistory(): HistoryEntry[] {
    return this.readIndex().map((entry) => this.resolveManifest(entry));
  }

  /**
   * Record a run manifest, append-only. Re-recording an existing run id is a no-op that writes
   * nothing. A manifest write failure never fails the caller and never touches the index; index
   * corruption is never written into — it is raised instead.
   */
  recordManifest(manifest: RunManifest): void {
    const entries = this.readIndex().map((entry) => this.resolveManifest(entry));
    const runId = manifest.run.runId;
    if (entries.some((entry) => entry.runId === runId)) return;

    this.ensureDir();
    const manPath = this.manifestPath(runId);
    try {
      this.writeFileAtomically(manPath, `${JSON.stringify(manifest, null, 2)}\n`);
    } catch {
      // Never fail a run because the history store could not be written.
      return;
    }

    entries.push({ runId, startedAt: manifest.run.startedAt, manifest });
    this.writeFileAtomically(this.indexPath(), `${JSON.stringify(entries, null, 2)}\n`);
  }

  /** Integrity validation: the index is well-formed and every indexed manifest is present, valid and matching. */
  validate(): void {
    this.loadHistory();
  }

  /** True when no run id appears more than once in the store. */
  appendOnlyVerified(): boolean {
    const seen = new Set<string>();
    for (const entry of this.loadHistory()) {
      if (seen.has(entry.runId)) return false;
      seen.add(entry.runId);
    }
    return true;
  }

  /** Manifest files on disk that no indexed run references. Informational; never touched. */
  private orphanManifests(referenced: ReadonlySet<string>): string[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    const suffix = '.manifest.json';
    return names
      .filter((name) => name.endsWith(suffix))
      .map((name) => name.slice(0, -suffix.length))
      .filter((runId) => !referenced.has(runId))
      .sort();
  }

  /**
   * Classify every indexed run without failing closed on any single entry. Valid entries are
   * separated from dangling references (manifest missing) and malformed references (manifest
   * present but unparseable or mismatched). A corrupted *index* is still raised as
   * HistoryIntegrityError — that is corruption, not a repairable dangling reference.
   */
  inspectHistory(): HistoryRepairReport {
    const entries = this.readIndex();
    const referenced = new Set(entries.map((entry) => entry.runId));
    const report: HistoryRepairReport = {
      valid: [],
      dangling: [],
      malformed: [],
      orphanManifests: this.orphanManifests(referenced),
      removed: [],
      refusedReason: null,
    };
    for (const entry of entries) {
      const raw = readOptional(this.manifestPath(entry.runId));
      if (raw === null) {
        report.dangling.push(entry.runId);
        continue;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isRecord(parsed) && isRecord(parsed.run) && parsed.run.runId === entry.runId) {
          report.valid.push(entry.runId);
          continue;
        }
      } catch {
        // Fall through: present but unparseable is malformed.
      }
      report.malformed.push(entry.runId);
    }
    return report;
  }

  /**
   * Explicit, operator-invoked repair. A dry run (apply=false) mutates nothing. An apply removes
   * ONLY index entries whose referenced manifest is genuinely missing (dangling); it refuses —
   * rather than guesses — when the index is corrupted or any referenced manifest is present but
   * malformed or mismatched. Valid entries keep their index order; orphan manifests are never
   * touched. The rewritten index goes through the same atomic write as recording, and the store
   * is re-loaded before success is reported, so a refused or broken state is never claimed fixed.
   */
  repairHistory(apply: boolean): HistoryRepairReport {
    let report: HistoryRepairReport;
    try {
      report = this.inspectHistory();
    } catch (error) {
      return {
        valid: [],
        dangling: [],
        malformed: [],
        orphanManifests: [],
        removed: [],
        refusedReason: `index is corrupted; refusing to repair: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (report.malformed.length > 0) {
      return {
        ...report,
        refusedReason:
          `cannot proceed: ${report.malformed.length} indexed manifest(s) are present but malformed or mismatched; ` +
          'repair only removes entries whose referenced manifest is genuinely missing',
      };
    }
    if (!apply || report.dangling.length === 0) return report;

    const entries = this.readIndex();
    const drop = new Set(report.dangling);
    const retained = entries.filter((entry) => !drop.has(entry.runId));
    this.writeFileAtomically(this.indexPath(), `${JSON.stringify(retained, null, 2)}\n`);
    report.removed = report.dangling;
    // Confirm the repaired store is readable before claiming success.
    this.loadHistory();
    return report;
  }
}

/**
 * A recorded run either executed tests or was an invocation that collected none (a `--list`, or a
 * plan that selected nothing). Invocations are kept as evidence, but they are not runs: counting
 * them as runs would inflate totals and let a zero-test invocation read as a passing run.
 */
export type HistoryRunKind = 'execution' | 'invocation';

export function historyRunKind(entry: HistoryEntry): HistoryRunKind {
  return entry.manifest.totals.total === 0 ? 'invocation' : 'execution';
}

/** Splits recorded history into execution runs and zero-test invocations, preserving order. */
export function classifyHistoryEntries(entries: readonly HistoryEntry[]): {
  executions: HistoryEntry[];
  invocations: HistoryEntry[];
} {
  const executions: HistoryEntry[] = [];
  const invocations: HistoryEntry[] = [];
  for (const entry of entries) {
    (historyRunKind(entry) === 'execution' ? executions : invocations).push(entry);
  }
  return { executions, invocations };
}

/** The most recent entry that actually executed tests, or null when every entry is an invocation. */
export function latestExecutionRun(entries: readonly HistoryEntry[]): HistoryEntry | null {
  let latest: HistoryEntry | null = null;
  for (const entry of entries) {
    if (historyRunKind(entry) !== 'execution') continue;
    if (latest === null || Date.parse(entry.startedAt) >= Date.parse(latest.startedAt)) latest = entry;
  }
  return latest;
}

/**
 * Phase 18.4 (S2) — the single authority for "the latest two execution runs".
 *
 * Uses only the existing classification (`historyRunKind`, via `classifyHistoryEntries`):
 * zero-test invocations are excluded by the same rule that excludes them everywhere else, and
 * the store's append order is preserved, so `current` is the newest execution and `baseline`
 * the one before it. Both are null when fewer than two executions exist. No second
 * classification algorithm is introduced.
 */
export function latestTwoExecutionRuns(entries: readonly HistoryEntry[]): {
  baseline: HistoryEntry | null;
  current: HistoryEntry | null;
} {
  const { executions } = classifyHistoryEntries(entries);
  if (executions.length < 2) return { baseline: null, current: null };
  return {
    baseline: executions[executions.length - 2] ?? null,
    current: executions[executions.length - 1] ?? null,
  };
}

/**
 * The opt-in failure gate for `history:report --fail-on-failures`.
 *
 * It evaluates the most recent EXECUTION run only — never older history, and never a zero-test
 * invocation. That is what keeps the gate useful without making it permanent: a run that failed
 * last week must not fail today's check, while a currently-failing run must. A run that did not
 * report every intended test (an interrupted or incomplete run) is treated as failed too — partial
 * coverage must never read as green, so the gate shares the manifest's completeness rule rather
 * than inventing a second one.
 *
 * The same fail-closed rule applies to coverage reconciliation: a run whose plan declared eligible
 * catalog IDs that never executed (a partial `--grep`/`--project` invocation, or a planned test
 * that silently vanished) fails the gate with an explicit coverage-gap note, so an operator can
 * distinguish an incomplete/interrupted run from a coverage reconciliation failure.
 */
export interface HistoryFailureGate {
  failed: boolean;
  /** The run the judgement came from, or null when the window holds no execution run. */
  runId: string | null;
  failedCount: number;
  timedOutCount: number;
  /** Set when the latest execution run was incomplete or interrupted: the defect, or null when complete. */
  incomplete: string | null;
  /** Set when the latest execution run did not cover the plan's planned catalog IDs: the defect, or null when reconciled. */
  coverageGap: string | null;
}

export function evaluateHistoryFailureGate(entries: readonly HistoryEntry[]): HistoryFailureGate {
  const latest = latestExecutionRun(entries);
  if (latest === null) return { failed: false, runId: null, failedCount: 0, timedOutCount: 0, incomplete: null, coverageGap: null };
  const failedCount = latest.manifest.totals.failed;
  const timedOutCount = latest.manifest.totals.timedOut;
  const incomplete = findRunCompletenessDefect(latest.manifest);
  const coverageGap = findRunCoverageDefect(latest.manifest);
  return {
    failed: failedCount > 0 || timedOutCount > 0 || incomplete !== null || coverageGap !== null,
    runId: latest.runId,
    failedCount,
    timedOutCount,
    incomplete,
    coverageGap,
  };
}

/**
 * Entries started at or after `sinceIso`. The comparison is on parsed timestamps, so a date-only
 * value (`2026-09-16`) and a full timestamp are both accepted. An unparseable startedAt is
 * excluded rather than treated as recent.
 */
export function filterHistorySince(entries: readonly HistoryEntry[], sinceIso: string): HistoryEntry[] {
  const cutoff = Date.parse(sinceIso);
  return entries.filter((entry) => Date.parse(entry.startedAt) >= cutoff);
}

type Rollup = { total: number; passed: number; failed: number; timedOut: number; flaky: number };

function emptyRollup(): Rollup {
  return { total: 0, passed: 0, failed: 0, timedOut: 0, flaky: 0 };
}

function addRollup(r: Rollup, m: RunManifest): Rollup {
  return {
    total: r.total + m.tests.length,
    passed: r.passed + m.totals.passed,
    failed: r.failed + m.totals.failed,
    timedOut: r.timedOut + m.totals.timedOut,
    flaky: r.flaky + m.totals.flaky,
  };
}

/**
 * Structured history summary — Phase 18.4 (S4).
 *
 * The single authority for history counts. Both `buildHistoryReport` (text) and the dashboard
 * state derive from this, so the cumulative algorithm (`classifyHistoryEntries` +
 * `addRollup` over execution runs only) exists in exactly one place. Zero-test invocations
 * contribute to `totalEntries`/`invocations` but never to `cumulative`, exactly as before.
 */
export interface HistorySummary {
  totalEntries: number;
  executions: number;
  invocations: number;
  cumulative: { runs: number; tests: number; passed: number; failed: number; timedOut: number; flaky: number };
}

export function buildHistorySummary(entries: readonly HistoryEntry[]): HistorySummary {
  const { executions, invocations } = classifyHistoryEntries(entries);
  const rollup = executions.reduce<Rollup>((acc, e) => addRollup(acc, e.manifest), emptyRollup());
  return {
    totalEntries: entries.length,
    executions: executions.length,
    invocations: invocations.length,
    cumulative: {
      runs: executions.length,
      tests: rollup.total,
      passed: rollup.passed,
      failed: rollup.failed,
      timedOut: rollup.timedOut,
      flaky: rollup.flaky,
    },
  };
}

/**
 * Summarize the history. Execution runs and zero-test invocations are reported separately, and the
 * cumulative totals cover execution runs only: an invocation ran nothing, so letting it contribute
 * to "runs" would overstate both activity and confidence.
 */
export function buildHistoryReport(entries: HistoryEntry[]): string {
  if (entries.length === 0) return 'No recorded runs yet.';

  const summary = buildHistorySummary(entries);

  const lines: string[] = [
    '',
    `=== EVIDENCE HISTORY (${entries.length} recorded entr(ies)) ===`,
    '',
    `execution runs        : ${summary.executions}`,
    `zero-test invocations : ${summary.invocations} (kept as evidence; not counted as runs)`,
    `cumulative tests      : ${summary.cumulative.tests}`,
    `cumulative passed     : ${summary.cumulative.passed}`,
    `cumulative failed     : ${summary.cumulative.failed}`,
    `cumulative timed out  : ${summary.cumulative.timedOut}`,
    `cumulative flaky      : ${summary.cumulative.flaky}`,
    '',
    'per entry:',
  ];
  for (const entry of entries) {
    const t = entry.manifest.totals;
    lines.push(
      `  ${entry.runId}  ${entry.startedAt}  ${historyRunKind(entry)}  ` +
        `passed=${t.passed} failed=${t.failed} timedOut=${t.timedOut} flaky=${t.flaky}`,
    );
  }
  lines.push('');
  return lines.join('\n');
}