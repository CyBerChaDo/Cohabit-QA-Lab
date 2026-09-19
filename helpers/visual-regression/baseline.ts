/**
 * Visual baseline lifecycle.
 *
 * A baseline is a reference capture of a known page at a known viewport profile, recorded as the
 * image itself plus a metadata record (subject, profile, dimensions, content hash, capture time).
 * The engine compares a fresh capture against its baseline by content hash; a mismatch is reported
 * as drift, never silently updated away — a baseline that records "the page looks like this" is
 * evidence and changing it must be an explicit act.
 *
 * Storage is injectable ("where do baselines live") and defaults to the gitignored artifacts tree
 * (configuration/artifacts.ts), so reference images are as disposable as every other artifact and
 * can never leak into git as evidence. Nothing here writes history or reads Cohabit data.
 */

import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { visualHash } from './hash.ts';

export interface VisualBaseline {
  subject: string;
  profileKey: string;
  width: number;
  height: number;
  hash: string;
  capturedAt: string;
}

export interface BaselineStore {
  directory: string;
}

export interface SaveBaselineInput {
  subject: string;
  profileKey: string;
  width: number;
  height: number;
  image: Buffer;
}

export interface Comparison {
  match: boolean;
  baselineHash: string;
  observedHash: string;
  viewport: { width: number; height: number };
}

/** Filesystem- and evidence-safe identity token; a subject can never escape the store directory. */
export function baselineSlug(value: string): string {
  const slugged = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (slugged === '') throw new Error(`invalid visual subject or profile "${value}"; a non-empty slug is required`);
  return slugged;
}

export function baselineFiles(store: BaselineStore, subject: string, profileKey: string): { image: string; record: string } {
  const stem = `${baselineSlug(subject)}.${baselineSlug(profileKey)}`;
  return { image: join(store.directory, `${stem}.png`), record: join(store.directory, `${stem}.json`) };
}

/** True when a baseline exists for the subject and profile. Absent is not an error. */
export function hasBaseline(store: BaselineStore, subject: string, profileKey: string): boolean {
  return existsSync(baselineFiles(store, subject, profileKey).record);
}

/**
 * Reads a baseline record. Missing is null; present-but-corrupt throws rather than silently
 * recreating the baseline, because a corrupt record is a defect in the store, not a missing one.
 */
export async function loadBaseline(store: BaselineStore, subject: string, profileKey: string): Promise<VisualBaseline | null> {
  const { record } = baselineFiles(store, subject, profileKey);
  if (!existsSync(record)) return null;
  const raw = await readFile(record, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new Error(`visual baseline record is corrupt: ${record}`, { cause });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`visual baseline record is corrupt: ${record}`);
  }
  const candidate = parsed as Partial<VisualBaseline>;
  if (
    typeof candidate.subject !== 'string' ||
    typeof candidate.profileKey !== 'string' ||
    typeof candidate.hash !== 'string' ||
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number' ||
    (candidate.capturedAt !== undefined && typeof candidate.capturedAt !== 'string')
  ) {
    throw new Error(`visual baseline record is corrupt: ${record}`);
  }
  return {
    subject: candidate.subject,
    profileKey: candidate.profileKey,
    width: candidate.width,
    height: candidate.height,
    hash: candidate.hash,
    capturedAt: candidate.capturedAt ?? '',
  };
}

/** Writes the baseline image and its metadata record. Returns the record that was persisted. */
export async function saveBaseline(store: BaselineStore, input: SaveBaselineInput): Promise<VisualBaseline> {
  await mkdir(store.directory, { recursive: true });
  const { image, record } = baselineFiles(store, input.subject, input.profileKey);
  const baseline: VisualBaseline = {
    subject: input.subject,
    profileKey: input.profileKey,
    width: input.width,
    height: input.height,
    hash: visualHash(input.image),
    capturedAt: new Date().toISOString(),
  };
  await writeFile(image, input.image);
  await writeFile(record, `${JSON.stringify(baseline, null, 2)}\n`);
  return baseline;
}

/** Compares a fresh capture against a baseline by content hash and reports the viewport involved. */
export function compareSnapshot(baseline: VisualBaseline, image: Buffer): Comparison {
  const observedHash = visualHash(image);
  return {
    match: baseline.hash === observedHash,
    baselineHash: baseline.hash,
    observedHash,
    viewport: { width: baseline.width, height: baseline.height },
  };
}

/** Removes a baseline (image and record) from the store. Used by explicit invalidation, not by comparison. */
export async function removeBaseline(store: BaselineStore, subject: string, profileKey: string): Promise<void> {
  const { image, record } = baselineFiles(store, subject, profileKey);
  await Promise.all([rm(image, { force: true }), rm(record, { force: true })]);
}