/**
 * INFRA-016 — evidence retention follows the artifact policy, and the manifest points at what exists.
 *
 * The artifact policy said which evidence each environment may produce; nothing enforced it. Two
 * concrete consequences are pinned here:
 *
 *  1. Playwright writes an `error-context.md` (a DOM snapshot, classified A2) for every failure
 *     whatever the policy says, so a production failure could leave A2 evidence on disk and in the
 *     failure-evidence upload path. The evidence module now classifies attachments, treats what the
 *     policy forbids as removable, and the reporter deletes it and names it.
 *  2. Captured console text and request URLs were retained in full everywhere, and the
 *     production-safe health probe formats them into its failure message, which lands in
 *     `run-manifest.json` — the shareable artifact. Retention is now derived from the policy and
 *     applied where capture happens, so production keeps the detection and loses only the payload.
 *
 * Both directions are exercised: a rich environment keeps real text and real URLs, a restricted one
 * withholds them while still counting the events, so detection is never traded away for retention.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  WITHHELD_CONSOLE_TEXT,
  WITHHELD_REQUEST_URL,
  WITHHELD_STATUS_CODE,
  evidenceClassOf,
  isWithheld,
  permittedEvidenceClasses,
  removeForbiddenEvidence,
  retentionFor,
  selectEvidence,
} from '../../reporting/evidence.ts';
import { RICH_ARTIFACT_POLICY, RESTRICTED_ARTIFACT_POLICY, ARTIFACTS_ROOT } from '../../configuration/artifacts.ts';
import { attachDiagnostics } from '../../fixtures/diagnostics.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test(
  'evidence classes are policy-governed: what each environment may keep is derived, not assumed',
  { tag: ['@INFRA-016', '@smoke', '@read-only', '@reporting', '@evidence'] },
  () => {
    // Classification is fail-closed and name-first, extension-second.
    expect(evidenceClassOf({ name: 'error-context' })).toBe('dom-snapshot');
    expect(evidenceClassOf({ name: 'trace' })).toBe('trace');
    expect(evidenceClassOf({ name: 'screenshot' })).toBe('screenshot');
    expect(evidenceClassOf({ name: 'video' })).toBe('video');
    expect(evidenceClassOf({ name: 'anything', path: '/x/error-context.md' })).toBe('dom-snapshot');
    expect(evidenceClassOf({ name: 'anything', path: '/x/trace.zip' })).toBe('trace');
    expect(evidenceClassOf({ name: 'anything', path: '/x/test-failed-1.png' })).toBe('screenshot');
    expect(evidenceClassOf({ name: 'anything', path: '/x/video.webm' })).toBe('video');
    expect(evidenceClassOf({ name: 'notes', path: '/x/notes.txt' })).toBe('other');

    // Rich evidence where data is disposable: every class is permitted.
    expect(permittedEvidenceClasses(RICH_ARTIFACT_POLICY)).toEqual(['other', 'trace', 'screenshot', 'dom-snapshot']);
    // Production: text-only outcomes, so only unrestricted classes survive.
    expect(permittedEvidenceClasses(RESTRICTED_ARTIFACT_POLICY)).toEqual(['other']);

    // Retention is derived from the policy, never from a caller's preference.
    expect(retentionFor(RICH_ARTIFACT_POLICY)).toEqual({ consoleText: true, requestDetail: true });
    expect(retentionFor(RESTRICTED_ARTIFACT_POLICY)).toEqual({ consoleText: false, requestDetail: false });
  },
);

test(
  'evidence selection records portable relative paths for permitted classes and forbids the rest',
  { tag: ['@INFRA-016', '@smoke', '@read-only', '@reporting', '@evidence'] },
  () => {
    const attachments = [
      { name: 'screenshot', path: resolve(ARTIFACTS_ROOT, 'test-results/a/test-failed-1.png') },
      { name: 'error-context', path: resolve(ARTIFACTS_ROOT, 'test-results/a/error-context.md') },
      { name: 'trace', path: resolve(ARTIFACTS_ROOT, 'test-results/a/trace.zip') },
      { name: 'notes', path: resolve(ARTIFACTS_ROOT, 'test-results/a/notes.txt') },
      // Duplicate and an attachment with no file on disk.
      { name: 'screenshot', path: resolve(ARTIFACTS_ROOT, 'test-results/a/test-failed-1.png') },
      { name: 'inline-body' },
      // Outside the artifacts root: never recorded, never removable.
      { name: 'screenshot', path: resolve(tmpdir(), 'somewhere-else.png') },
    ];

    const rich = selectEvidence(attachments, RICH_ARTIFACT_POLICY, ARTIFACTS_ROOT);
    expect(rich.retained).toEqual([
      'artifacts/test-results/a/error-context.md',
      'artifacts/test-results/a/notes.txt',
      'artifacts/test-results/a/test-failed-1.png',
      'artifacts/test-results/a/trace.zip',
    ]);
    expect(rich.forbidden).toEqual([]);
    // Portable by construction: no absolute machine path is ever recorded.
    for (const path of rich.retained) expect(path.startsWith('/')).toBe(false);

    const restricted = selectEvidence(attachments, RESTRICTED_ARTIFACT_POLICY, ARTIFACTS_ROOT);
    expect(restricted.retained).toEqual(['artifacts/test-results/a/notes.txt']);
    expect(restricted.forbidden).toEqual([
      resolve(ARTIFACTS_ROOT, 'test-results/a/error-context.md'),
      resolve(ARTIFACTS_ROOT, 'test-results/a/test-failed-1.png'),
      resolve(ARTIFACTS_ROOT, 'test-results/a/trace.zip'),
    ]);
  },
);

test(
  'forbidden evidence is removed from disk and confined to the artifacts root',
  { tag: ['@INFRA-016', '@smoke', '@read-only', '@reporting', '@evidence'] },
  () => {
    const root = mkdtempSync(join(tmpdir(), 'cohabit-evidence-'));
    const outside = mkdtempSync(join(tmpdir(), 'cohabit-outside-'));
    const forbidden = join(root, 'test-results', 'a', 'error-context.md');
    const permitted = join(root, 'test-results', 'a', 'notes.txt');
    const untouched = join(outside, 'keep-me.txt');
    try {
      mkdirSync(join(root, 'test-results', 'a'), { recursive: true });
      writeFileSync(forbidden, 'DOM snapshot', 'utf8');
      writeFileSync(permitted, 'notes', 'utf8');
      writeFileSync(untouched, 'outside', 'utf8');

      // Hand it a path outside the root as well: containment must refuse it.
      const removed = removeForbiddenEvidence([forbidden, untouched, root], root);

      expect(removed).toEqual(['test-results/a/error-context.md']);
      expect(() => rmSync(forbidden, { force: false })).toThrow();
      // A permitted file and anything outside the root survive.
      expect(() => rmSync(permitted, { force: false })).not.toThrow();
      expect(() => rmSync(untouched, { force: false })).not.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  },
);

test(
  'captured payload is withheld where the policy forbids it, and kept where it does not',
  { tag: ['@INFRA-016', '@smoke', '@read-only', '@diagnostics', '@evidence'] },
  async ({ page, baseURL, diagnostics }) => {
    // The fixture instance is policy-derived (rich locally). A second instance stands in for a
    // restricted environment observing the very same page.
    const restricted = attachDiagnostics(page, retentionFor(RESTRICTED_ARTIFACT_POLICY));

    await page.goto('/defective.html');
    await page.waitForLoadState('load');
    await page.getByRole('button', { name: 'Cause a console error' }).click();

    // Console events are delivered asynchronously, so wait for the plant to be heard before reading
    // either observer — the same polling INFRA-008 uses.
    await expect.poll(() => restricted.consoleErrors.length).toBe(1);
    await expect.poll(() => diagnostics.consoleErrors.join(' | ')).toContain('deliberate console error for INFRA-008');

    // Rich: the real payload is retained, so the evidence is usable for debugging.
    expect(diagnostics.observedRequests.some((url) => baseURL !== undefined && url.startsWith(baseURL))).toBe(true);
    expect(diagnostics.observedResponses).toContain(200);

    // Restricted: detection still works (the error is counted), but no payload is retained.
    expect(restricted.consoleErrors[0]).toBe(WITHHELD_CONSOLE_TEXT);
    expect(isWithheld(restricted.consoleErrors[0] ?? '')).toBe(true);
    expect(restricted.consoleErrors.join(' | ')).not.toContain('deliberate console error');
    expect(restricted.observedRequests.length).toBeGreaterThan(0);
    expect(restricted.observedRequests.every((url) => url === WITHHELD_REQUEST_URL)).toBe(true);
    expect(restricted.observedRequests.join(' | ')).not.toContain('http');
    expect(restricted.observedResponses.every((status) => status === WITHHELD_STATUS_CODE)).toBe(true);
  },
);
