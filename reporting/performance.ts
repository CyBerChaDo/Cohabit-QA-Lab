/**
 * Performance evidence — the pure, tested half of the performance-measurement harness.
 *
 * `npm run perf:measure` owns wall-clock timing and the evidence write under
 * `artifacts/perf/`; this module owns the evidence contract so the decision
 * semantics cannot drift silently. PERF-001 pins the schema and provenance
 * contract; PERF-002 pins the sample analysis and the regression/scaling verdict.
 *
 * Everything here is pure: no wall clock, no environment access, no filesystem.
 * Scaling evidence is derived entirely from caller-supplied sample numbers, so a
 * refactor that changes how medians, percentiles or regression ratios are computed
 * fails CI before it can reach the evidence files.
 *
 * What the evidence is: a schema-versioned record of one synthetic benchmark run
 * over the QA Lab's own engines. It is advisory by design — the verdicts are
 * ratio-based regression signals, never absolute performance guarantees — and it
 * is deliberately local and on-demand (not part of `npm run ci`).
 */

export const PERF_EVIDENCE_SCHEMA_VERSION = 1 as const;

/** The tool that produces perf evidence. Only this value is accepted. */
export const PERF_TOOL = 'perf-measure' as const;

/**
 * Default regression ratio limit. Applied between consecutive synthetic sizes in a
 * metric: a median that grew more than this many times the previous size's median
 * is flagged as a regression. Sizes grow 4x per step, so the limit tolerates up to
 * ~2x time growth per input step and flags only clearly super-linear blowups.
 */
export const DEFAULT_RATIO_LIMIT = 8;

/** Raised on any structurally invalid perf input or evidence. */
export class PerfError extends Error {
  override readonly name = 'PerfError';
}

/**
 * Environment fingerprint recorded with every perf evidence run.
 *
 * `dataset` is an additive, optional identity for real-data evidence (Phase 11 Build 2, C2):
 * it records which real local data population a metric measured, and the `perf:real-data` CLI
 * refuses a baseline comparison whose dataset differs while still using this schema (v1) and
 * the existing assertions untouched.
 */
export interface PerfEnvironment {
  node: string;
  platform: string;
  arch: string;
  cpus: number;
  commit: string | null;
  host: string;
  dataset?: string;
}

/** Deterministic summary of one measured-samples set, in milliseconds. */
export interface SamplesSummary {
  count: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
}

export type PerfVerdictKind = 'nominal' | 'regression' | 'no-baseline';

/**
 * The decision for one comparison point.
 *
 * - `no-baseline`: nothing to compare against (first/only size, or an unknown baseline).
 * - `nominal`: current median is within `ratioLimit` of the baseline median.
 * - `regression`: current median exceeds the baseline median by more than `ratioLimit`.
 *
 * `ratio` is current/baseline, or null when there is no baseline.
 */
export interface PerfVerdict {
  kind: PerfVerdictKind;
  ratio: number | null;
  reason: string;
}

/** A benchmark metric as collected by the CLI before the engine derives evidence. */
export interface PerfMetricInput {
  metricId: string;
  description: string;
  ratioLimit: number;
  /** Input sizes benchmarked, strictly ascending. */
  sizes: readonly number[];
  /** One measured-samples list per size, index-aligned with `sizes`. */
  samplesMs: readonly (readonly number[])[];
}

/** The engine's derived per-metric evidence. */
export interface PerfMetricResult {
  metricId: string;
  description: string;
  unit: 'ms';
  ratioLimit: number;
  sizes: number[];
  results: SamplesSummary[];
  verdicts: PerfVerdict[];
  /** True when any verdict is 'regression'. */
  flagged: boolean;
}

/** The full, schema-versioned perf evidence record. */
export interface PerfEvidence {
  schemaVersion: typeof PERF_EVIDENCE_SCHEMA_VERSION;
  recordedAt: string;
  tool: typeof PERF_TOOL;
  environment: PerfEnvironment;
  metrics: PerfMetricResult[];
}

export interface PerfEvidenceInput {
  recordedAt: string;
  environment: PerfEnvironment;
  metrics: readonly PerfMetricInput[];
}

/**
 * Deterministic summary of one measured-samples set.
 *
 * Fail-closed: an empty sample list or any non-finite or negative sample is a
 * defect, not something to smooth over, because it would otherwise fabricate a
 * median that no measured run supports.
 */
export function analyzeSamples(samples: readonly number[]): SamplesSummary {
  if (samples.length === 0) {
    throw new PerfError('cannot analyse an empty sample list: every benchmark size needs at least one measured run');
  }
  for (const sample of samples) {
    if (typeof sample !== 'number' || !Number.isFinite(sample) || sample < 0) {
      throw new PerfError(`invalid sample ${String(sample)}: samples must be finite, non-negative milliseconds`);
    }
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const count = sorted.length;
  const middle = Math.floor(count / 2);
  const left = sorted[middle - 1];
  const right = sorted[middle];
  const medianMs = count % 2 === 1 ? (right ?? 0) : ((left ?? 0) + (right ?? 0)) / 2;
  const p95Index = Math.min(count, Math.max(1, Math.ceil(0.95 * count))) - 1;
  const p95Ms = sorted[p95Index] ?? 0;
  const maxMs = sorted[count - 1] ?? 0;
  return { count, medianMs, p95Ms, maxMs };
}

/**
 * Compare a current median against a baseline median and decide the verdict.
 *
 * A null, non-finite or non-positive baseline yields `no-baseline` (there is
 * nothing to compare against). The boundary is strict: a ratio exactly equal to
 * the limit is `nominal`. Deterministic and side-effect free.
 */
export function compareToBaseline(
  currentMs: number,
  baselineMs: number | null,
  ratioLimit: number = DEFAULT_RATIO_LIMIT,
): PerfVerdict {
  if (typeof currentMs !== 'number' || !Number.isFinite(currentMs) || currentMs < 0) {
    throw new PerfError('compareToBaseline requires a finite, non-negative current median');
  }
  if (typeof ratioLimit !== 'number' || !Number.isFinite(ratioLimit) || ratioLimit <= 0) {
    throw new PerfError('compareToBaseline requires a positive finite ratio limit');
  }
  if (baselineMs === null || typeof baselineMs !== 'number' || !Number.isFinite(baselineMs) || baselineMs <= 0) {
    return { kind: 'no-baseline', ratio: null, reason: `metric has no baseline median to compare against` };
  }
  const ratio = currentMs / baselineMs;
  if (ratio > ratioLimit) {
    return {
      kind: 'regression',
      ratio,
      reason:
        `median ${currentMs}ms exceeds the baseline median ${baselineMs}ms by a ratio of ${ratio.toFixed(3)} ` +
        `(limit ${ratioLimit}); this is a clearly super-linear growth signal, recorded as an early warning`,
    };
  }
  return {
    kind: 'nominal',
    ratio,
    reason:
      `median ${currentMs}ms is within ratio ${ratio.toFixed(3)} of the baseline median ${baselineMs}ms ` +
      `(limit ${ratioLimit}); no regression signal`,
  };
}

function assertEnvironment(environment: PerfEnvironment): void {
  if (environment === null || typeof environment !== 'object') {
    throw new PerfError('evidence requires an environment fingerprint');
  }
  if (typeof environment.node !== 'string' || environment.node === '') {
    throw new PerfError('environment.node must be a non-empty string');
  }
  if (typeof environment.platform !== 'string' || environment.platform === '') {
    throw new PerfError('environment.platform must be a non-empty string');
  }
  if (typeof environment.arch !== 'string' || environment.arch === '') {
    throw new PerfError('environment.arch must be a non-empty string');
  }
  if (!Number.isInteger(environment.cpus) || environment.cpus < 1) {
    throw new PerfError('environment.cpus must be a positive integer');
  }
  if (typeof environment.host !== 'string' || environment.host === '') {
    throw new PerfError('environment.host must be a non-empty string');
  }
  if (environment.commit !== null && typeof environment.commit !== 'string') {
    throw new PerfError('environment.commit must be a string or null');
  }
}

function buildMetricResult(metric: PerfMetricInput): PerfMetricResult {
  if (typeof metric.metricId !== 'string' || metric.metricId.trim() === '') {
    throw new PerfError('metrics require a non-empty metricId');
  }
  if (typeof metric.description !== 'string' || metric.description.trim() === '') {
    throw new PerfError(`metric ${metric.metricId} requires a non-empty description`);
  }
  if (typeof metric.ratioLimit !== 'number' || !Number.isFinite(metric.ratioLimit) || metric.ratioLimit <= 0) {
    throw new PerfError(`metric ${metric.metricId} requires a positive finite ratioLimit`);
  }
  if (!Array.isArray(metric.sizes) || metric.sizes.length === 0) {
    throw new PerfError(`metric ${metric.metricId} requires at least one benchmark size`);
  }
  if (!Array.isArray(metric.samplesMs) || metric.samplesMs.length !== metric.sizes.length) {
    throw new PerfError(`metric ${metric.metricId} must provide exactly one sample list per size`);
  }

  const results: SamplesSummary[] = [];
  for (let index = 0; index < metric.sizes.length; index++) {
    const size = metric.sizes[index];
    if (size === undefined || !Number.isInteger(size) || size < 1) {
      throw new PerfError(`metric ${metric.metricId} has an invalid size ${String(size)}: sizes must be positive integers`);
    }
    const previous = metric.sizes[index - 1];
    if (previous !== undefined && size <= previous) {
      throw new PerfError(`metric ${metric.metricId} sizes must be strictly ascending`);
    }
    const samples = metric.samplesMs[index];
    if (!Array.isArray(samples) || samples.length === 0) {
      throw new PerfError(`metric ${metric.metricId} at size ${size} has no measured samples`);
    }
    results.push(analyzeSamples(samples));
  }

  const verdicts: PerfVerdict[] = [];
  for (let index = 0; index < results.length; index++) {
    const current = results[index];
    if (current === undefined) {
      throw new PerfError(`metric ${metric.metricId} produced no summary at size index ${index}`);
    }
    const baseline = index > 0 ? (results[index - 1]?.medianMs ?? null) : null;
    verdicts.push(compareToBaseline(current.medianMs, baseline, metric.ratioLimit));
  }

  return {
    metricId: metric.metricId,
    description: metric.description,
    unit: 'ms',
    ratioLimit: metric.ratioLimit,
    sizes: [...metric.sizes],
    results,
    verdicts,
    flagged: verdicts.some((verdict) => verdict.kind === 'regression'),
  };
}

/**
 * Derive a full, schema-versioned perf evidence record from collected inputs.
 *
 * Fail-closed on missing or structurally invalid input: an empty metric list,
 * missing provenance, misaligned sizes/samples, or an empty sample list all throw
 * PerfError rather than producing evidence that could be read as a real result.
 */
export function buildPerfEvidence(input: PerfEvidenceInput): PerfEvidence {
  if (typeof input.recordedAt !== 'string' || input.recordedAt.trim() === '') {
    throw new PerfError('evidence requires a non-empty recordedAt timestamp');
  }
  assertEnvironment(input.environment);
  if (!Array.isArray(input.metrics) || input.metrics.length === 0) {
    throw new PerfError('evidence requires at least one benchmark metric');
  }

  const seenIds = new Set<string>();
  const metrics: PerfMetricResult[] = [];
  for (const metric of input.metrics) {
    if (seenIds.has(metric.metricId)) {
      throw new PerfError(`duplicate metricId ${metric.metricId}; evidence requires unique metric ids`);
    }
    seenIds.add(metric.metricId);
    metrics.push(buildMetricResult(metric));
  }

  return {
    schemaVersion: PERF_EVIDENCE_SCHEMA_VERSION,
    recordedAt: input.recordedAt,
    tool: PERF_TOOL,
    environment: { ...input.environment },
    metrics,
  };
}