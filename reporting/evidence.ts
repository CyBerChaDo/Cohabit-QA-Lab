/**
 * Evidence governance.
 *
 * The artifact policy (configuration/artifacts.ts) states which evidence classes each environment
 * may produce, and `assertPolicyCoherent` proves the policy object is internally coherent. That is
 * necessary but not sufficient: coherence is not enforcement. Two gaps existed in practice.
 *
 *  1. Playwright writes an `error-context.md` attachment for every failure — a page/DOM snapshot,
 *     classified A2-sensitive by this project's own table — regardless of the artifacts policy. A
 *     production failure therefore left an A2 DOM snapshot on disk and in the failure-evidence
 *     upload path while the policy claimed production produces text-only outcomes.
 *  2. Captured console text and request URLs were retained in full in every environment, and the
 *     production-safe health probe formats them into its failure message, which the reporter stores
 *     in `run-manifest.json` — the artifact designated A0-shareable and uploaded on every run.
 *
 * This module is the single place that decides what may exist here and what a captured payload may
 * say. Everything else asks it rather than re-deriving the rules, so the policy is enforced instead
 * of documented: forbidden evidence is removed before the run ends, and captured payload is
 * withheld at the moment it is captured.
 *
 * Paths are always reported relative to the artifacts root, never as absolute machine paths, so the
 * manifest stays portable and nothing about the runner's filesystem leaks into a shareable artifact.
 */

import { rmSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import type { ArtifactPolicy } from '../configuration/artifacts.ts';

/** Evidence classes that carry a sensitivity label in documentation/artifact-policy.md. */
export type EvidenceKind = 'trace' | 'screenshot' | 'video' | 'dom-snapshot';

/** Everything else an attachment can be (text logs, arbitrary metadata). Not policy-restricted. */
export type EvidenceClass = EvidenceKind | 'other';

/**
 * What a captured payload may say in this environment. Derived from the artifact policy, so the
 * policy is the only place the rule is written down.
 */
export interface EvidenceRetention {
  /** Console and page-error text. False where the policy forbids console logs. */
  consoleText: boolean;
  /** Request URLs, failure detail and response status codes. False where network metadata is forbidden. */
  requestDetail: boolean;
}

export function retentionFor(policy: ArtifactPolicy): EvidenceRetention {
  return {
    consoleText: policy.consoleLogs !== 'off',
    requestDetail: policy.networkMetadata !== 'off',
  };
}

/**
 * Recorded in place of captured payload when the policy forbids retaining that class. The entry is
 * still non-empty and still counted, so a detector keeps working; only the payload is withheld. That
 * is deliberate: disabling detection to satisfy a retention rule would trade one safety property for
 * another, and detection is what the production health suite exists to do.
 */
export const WITHHELD_CONSOLE_TEXT = '[console text withheld: this environment forbids console logs]';
export const WITHHELD_REQUEST_URL = '[request url withheld: this environment forbids network metadata]';
export const WITHHELD_REQUEST_DETAIL = '[request detail withheld: this environment forbids network metadata]';
/** Status code recorded when the policy forbids network metadata. Distinct from any real status. */
export const WITHHELD_STATUS_CODE = -1;

const WITHHELD_TOKENS: readonly string[] = [WITHHELD_CONSOLE_TEXT, WITHHELD_REQUEST_URL, WITHHELD_REQUEST_DETAIL];

/** True when a diagnostics entry records that its payload was withheld rather than captured. */
export function isWithheld(value: string): boolean {
  return WITHHELD_TOKENS.includes(value) || value.includes('withheld: this environment forbids');
}

/** The minimum shape of a Playwright attachment this module needs. */
export interface EvidenceAttachment {
  name: string;
  path?: string | undefined;
  contentType?: string | undefined;
}

function extensionOf(path: string): string {
  const index = path.lastIndexOf('.');
  return index === -1 ? '' : path.slice(index).toLowerCase();
}

/**
 * Classifies an attachment by its name first and its extension second. Fail-closed: anything that
 * looks like a DOM snapshot, trace, screenshot or video is treated as that class, because a
 * misclassified sensitive artifact would be retained where the policy forbids it.
 */
export function evidenceClassOf(attachment: EvidenceAttachment): EvidenceClass {
  const name = attachment.name.toLowerCase();
  const extension = extensionOf(attachment.path ?? '');

  if (name === 'error-context' || extension === '.md') return 'dom-snapshot';
  if (name === 'trace' || extension === '.zip') return 'trace';
  if (name === 'screenshot' || extension === '.png' || extension === '.jpg' || extension === '.jpeg') return 'screenshot';
  if (name === 'video' || extension === '.webm') return 'video';
  return 'other';
}

/**
 * The classes this environment may produce, derived from the artifact policy. `error-context` is a
 * DOM snapshot (A2), so it is permitted only where the policy permits rich evidence at all rather
 * than being tied to one of the narrower switches.
 */
export function permittedEvidenceClasses(policy: ArtifactPolicy): readonly EvidenceClass[] {
  const permitted: EvidenceClass[] = ['other'];
  if (policy.trace !== 'off') permitted.push('trace');
  if (policy.screenshot !== 'off') permitted.push('screenshot');
  if (policy.video !== 'off') permitted.push('video');
  if (policy.name === 'rich') permitted.push('dom-snapshot');
  return permitted;
}

export interface EvidenceSelection {
  /** Artifacts-root-relative POSIX paths that may be recorded and kept. */
  retained: string[];
  /** Absolute paths whose class this environment forbids. These must not survive the run. */
  forbidden: string[];
}

/**
 * Splits an attachment list into what may be recorded and what must not exist.
 *
 * Containment is enforced first: an attachment outside the artifacts root is neither recorded nor
 * removable, because the manifest must not carry machine paths and the removal step must never be
 * able to delete a file this run did not produce.
 */
export function selectEvidence(
  attachments: readonly EvidenceAttachment[],
  policy: ArtifactPolicy,
  artifactsRoot: string,
): EvidenceSelection {
  const root = resolve(artifactsRoot);
  const permitted = permittedEvidenceClasses(policy);
  const retained = new Set<string>();
  const forbidden = new Set<string>();

  for (const attachment of attachments) {
    if (attachment.path === undefined || attachment.path === '') continue;
    const absolute = resolve(attachment.path);
    if (!isInside(absolute, root)) continue;
    if (permitted.includes(evidenceClassOf(attachment))) {
      retained.add(toArtifactsRelative(absolute, root, artifactsRoot));
    } else {
      forbidden.add(absolute);
    }
  }

  return { retained: [...retained].sort(), forbidden: [...forbidden].sort() };
}

function isInside(candidate: string, root: string): boolean {
  if (candidate === root) return true;
  return candidate.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
}

function toArtifactsRelative(absolute: string, root: string, artifactsRoot: string): string {
  return [artifactsRoot, relative(root, absolute).split(sep).join('/')].filter((part) => part !== '').join('/');
}

/**
 * Removes evidence the policy forbids, so a restricted environment genuinely produces text-only
 * outcomes rather than merely intending to. Returns the artifacts-relative paths actually removed,
 * so the operator is told exactly what was deleted instead of evidence disappearing quietly.
 *
 * Containment is re-checked here as well as in the selection: this function can only ever delete
 * inside the artifacts root, whatever it is handed.
 */
export function removeForbiddenEvidence(forbidden: readonly string[], artifactsRoot: string): string[] {
  const root = resolve(artifactsRoot);
  const removed: string[] = [];
  for (const path of forbidden) {
    const absolute = resolve(path);
    if (!isInside(absolute, root) || absolute === root) continue;
    try {
      rmSync(absolute, { force: true });
      removed.push(relative(root, absolute).split(sep).join('/'));
    } catch {
      // Removal is best-effort; a failure is reported by the caller naming the path that survived.
    }
  }
  return removed.sort();
}
