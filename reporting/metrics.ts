/**
 * Metrics store — the pure, tested half of the metrics engine.
 *
 * The CLI tools (scripts/record-metrics.ts, scripts/eval-alerts.ts) own filesystem
 * output; this module owns the metrics contract so the schema cannot drift
 * silently. METRICS-001 pins the contract: schema version, append-only recording
 * keyed by run id, index/record consistency, and immutability (a duplicate run id
 * is refused).
 *
 * Storage is local, on-repo, and committed: `metrics-store.json` plus one
 * `records/<run-id>.json` per run under the configured directory. No external
 * telemetry provider is involved; alert delivery stays local-only by default
 * (ADR-0024).
 *
 * The history-write isolation rule (verify-catalog #13) does not scan this module —
 * it lives in `reporting/`, not in tests/fixtures/scripts, and it never touches
 * `recordRunToHistory`, `defaultHistoryStore`, or `HISTORY_STORE_DIR`.
 *
 * Verifiable-vs-unverifiable design: the seed record (canonical frozen run) carries
 * only values proven by preserved evidence (run id, commit, CI status, suite totals,
 * browser verdicts on the runner, catalog-structural fields). Fields that are not
 * locally verifiable (precise recordedAt, per-browser launch timings, per-run
 * durations, catalogSnapshot, risk) are optional so they can be populated from the
 * real CI artifact when `metrics:record` is run against that artifact — nothing is
 * fabricated.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const METRICS_STORE_SCHEMA_VERSION = 1 as const;

export interface MetricsRecord {
  schemaVersion: typeof METRICS_STORE_SCHEMA_VERSION;
  runId: string;
  commit: string;
  recordedAt?: string;
  source: { manifest: string; browserReport: string };
  run: {
    startedAt?: string;
    durationMs?: number;
    expectedTests: number;
    status: string;
  };
  target: { environment: string; baseUrlHost: string };
  browsers: Array<{
    browser: string;
    verdict: string;
    launchMs?: number;
    pageRenderMs?: number;
    rendered?: boolean;
  }>;
  suite: {
    total: number;
    passed: number;
    failed: number;
    timedOut: number;
    skipped: number;
    interrupted: number;
    flaky: number;
    expectedTests: number;
  };
  setup: { total: number; passed: number; failed: number };
  catalogSnapshot?: {
    catalogTotal: number;
    automatedTotal: number;
    nonRetiredTotal: number;
    nonAutomated: number;
  };
  risk?: { readOnly: number; mutating: number; destructive: number };
  policyViolations: string[];
}

export interface MetricsStoreIndex {
  schemaVersion: typeof METRICS_STORE_SCHEMA_VERSION;
  generatedAt?: string;
  recordCount: number;
  records: string[];
}

export class MetricsStoreError extends Error {
  override readonly name = 'MetricsStoreError';
}

export class MetricsStore {
  private readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  get directory(): string {
    return this.dir;
  }

  /** Record a run immutably. Refuses a duplicate run id or a schema-violating record. */
  record(record: MetricsRecord): void {
    this.validateRecord(record);
    const index = this.loadIndex();
    if (index.records.includes(`${record.runId}.json`)) {
      throw new MetricsStoreError(
        `run id ${record.runId} already exists in the metrics store; records are immutable and append-only`,
      );
    }
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(join(this.dir, 'records'), { recursive: true });
    writeFileSync(join(this.dir, 'records', `${record.runId}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    index.records.push(`${record.runId}.json`);
    index.recordCount = index.records.length;
    if (record.recordedAt) index.generatedAt = record.recordedAt;
    writeFileSync(join(this.dir, 'metrics-store.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  }

  /** Return the current index. */
  loadIndex(): MetricsStoreIndex {
    const path = join(this.dir, 'metrics-store.json');
    if (!existsSync(path)) {
      return {
        schemaVersion: METRICS_STORE_SCHEMA_VERSION,
        generatedAt: '',
        recordCount: 0,
        records: [],
      };
    }
    return JSON.parse(readFileSync(path, 'utf8')) as MetricsStoreIndex;
  }

  /** Return a record by run id, or undefined. */
  getRecord(runId: string): MetricsRecord | undefined {
    const path = join(this.dir, 'records', `${runId}.json`);
    if (!existsSync(path)) return undefined;
    return JSON.parse(readFileSync(path, 'utf8')) as MetricsRecord;
  }

  /** Return all records in insertion order. */
  loadRecords(): MetricsRecord[] {
    const index = this.loadIndex();
    return index.records
      .map((file) => this.getRecord(file.replace(/\.json$/, '')))
      .filter((r): r is MetricsRecord => r !== undefined);
  }

  /** Validate the store index and every record's schema/consistency. Returns failures. */
  validateStore(): string[] {
    const failures: string[] = [];
    const index = this.loadIndex();
    if (index.schemaVersion !== METRICS_STORE_SCHEMA_VERSION) {
      failures.push(`metrics-store schemaVersion is ${index.schemaVersion}, expected ${METRICS_STORE_SCHEMA_VERSION}`);
    }
    if (index.recordCount !== index.records.length) {
      failures.push(`metrics-store recordCount ${index.recordCount} != records length ${index.records.length}`);
    }
    for (const file of index.records) {
      const record = this.getRecord(file.replace(/\.json$/, ''));
      if (record === undefined) {
        failures.push(`index references missing record ${file}`);
        continue;
      }
      if (record.schemaVersion !== METRICS_STORE_SCHEMA_VERSION) {
        failures.push(`record ${file} schemaVersion is ${record.schemaVersion}, expected ${METRICS_STORE_SCHEMA_VERSION}`);
      }
      if (record.runId === '') {
        failures.push(`record ${file} has an invalid run id`);
      }
    }
    return failures;
  }

  private validateRecord(record: MetricsRecord): void {
    if (record.schemaVersion !== METRICS_STORE_SCHEMA_VERSION) {
      throw new MetricsStoreError(`record schemaVersion ${record.schemaVersion} != ${METRICS_STORE_SCHEMA_VERSION}`);
    }
    if (record.runId === '') {
      throw new MetricsStoreError('record runId must not be empty');
    }
    if (record.commit === '') {
      throw new MetricsStoreError('record commit must not be empty');
    }
  }
}

/** Build a MetricsRecord from the run manifest and browser launch report. Pure and testable. */
export function buildMetricsRecord(
  manifest: {
    run?: { runId?: string; startedAt?: string; durationMs?: number; expectedTests?: number; status?: string };
    gitCommit?: string;
    target?: { environment?: string; baseUrlHost?: string };
    totals?: MetricsRecord['suite'];
    setup?: MetricsRecord['setup'];
    catalogSnapshot?: MetricsRecord['catalogSnapshot'];
    risk?: MetricsRecord['risk'];
    policyViolations?: string[];
  },
  browserReport: { generatedAt?: string; results: Array<{ browser: string; verdict: string; attempts?: Array<{ label: string; launchMs?: number | null; pageRenderMs?: number | null; rendered?: boolean; ok?: boolean }> }> },
): MetricsRecord {
  const run = manifest.run ?? {};
  const suite = manifest.totals ?? { total: 0, passed: 0, failed: 0, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0, expectedTests: 0 };
  const setup = manifest.setup ?? { total: 0, passed: 0, failed: 0 };
  return {
    schemaVersion: METRICS_STORE_SCHEMA_VERSION,
    runId: typeof run.runId === 'string' ? run.runId : '',
    commit: manifest.gitCommit ?? '',
    recordedAt: browserReport.generatedAt,
    source: { manifest: 'artifacts/run-manifest.json', browserReport: 'artifacts/env/browser-launch-report.json' },
    run: {
      startedAt: run.startedAt,
      durationMs: run.durationMs,
      expectedTests: typeof run.expectedTests === 'number' ? run.expectedTests : 0,
      status: typeof run.status === 'string' ? run.status : 'unknown',
    },
    target: {
      environment: manifest.target?.environment ?? 'local',
      baseUrlHost: manifest.target?.baseUrlHost ?? '127.0.0.1:4173',
    },
    browsers: browserReport.results.map((r) => {
      const attempt = r.attempts?.[0];
      return {
        browser: r.browser,
        verdict: r.verdict,
        launchMs: typeof attempt?.launchMs === 'number' ? attempt.launchMs : undefined,
        pageRenderMs: typeof attempt?.pageRenderMs === 'number' ? attempt.pageRenderMs : undefined,
        rendered: attempt?.rendered,
      };
    }),
    suite,
    setup,
    catalogSnapshot: manifest.catalogSnapshot,
    risk: manifest.risk,
    policyViolations: manifest.policyViolations ?? [],
  };
}
