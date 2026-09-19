/**
 * VISUAL-001 — the visual-regression engine is byte-stable, baseline-keyed and sharp on drift.
 *
 * Future visual suites will compare real product pages against reference captures, so the engine
 * itself must be proven before any drift it reports can be trusted. The same two-way discipline as
 * INFRA-015 and INFRA-017 applies:
 *
 *   - STABILITY — a capture of an unchanged page hashes identically, so a green comparison means
 *     "nothing changed" rather than "the comparison was inert";
 *   - DRIFT — a changed page is reported as drift with both hashes, so the engine cannot pass
 *     everything it is shown;
 *   - LIFECYCLE — a baseline round-trips by subject and profile, a missing baseline is absent by
 *     default, and a corrupt baseline record is refused rather than silently recreated;
 *   - CONFINEMENT — a subject can never escape the baseline store directory.
 *
 * Baseline storage is injected as a temp directory owned by the test and removed afterwards, the
 * same boundary discipline as INFRA-014. No repository baseline is written and no Cohabit page is
 * involved — the harness furniture is the subject.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '../../fixtures/test.ts';
import { capturePageSnapshot } from '../../helpers/visual-regression/capture.ts';
import {
  baselineFiles,
  baselineSlug,
  compareSnapshot,
  hasBaseline,
  loadBaseline,
  saveBaseline,
} from '../../helpers/visual-regression/baseline.ts';
import { visualHash } from '../../helpers/visual-regression/hash.ts';

const SUBJECT = 'VISUAL-001';
const PROFILE = 'desktop';

function tempBaselineDir(): string {
  return mkdtempSync(join(tmpdir(), 'qa-lab-visual-'));
}

test(
  'the visual hash is stable for identical bytes and sharp on a single-byte change',
  { tag: ['@VISUAL-001', '@smoke', '@read-only', '@visual', '@phase3'] },
  async () => {
    const bytes = Buffer.from([1, 2, 3, 4, 5]);
    const copy = Buffer.from([1, 2, 3, 4, 5]);
    const changed = Buffer.from([1, 2, 3, 4, 6]);

    expect(visualHash(bytes)).toBe(visualHash(copy));
    expect(visualHash(bytes), 'a one-byte change must not hash identically').not.toBe(visualHash(changed));
    expect(visualHash(bytes)).toMatch(/^[0-9a-f]{64}$/);
  },
);

test(
  'baselines round-trip by subject and profile, and a corrupt record is refused',
  { tag: ['@VISUAL-001', '@smoke', '@read-only', '@visual', '@phase3'] },
  async () => {
    const directory = tempBaselineDir();
    try {
      const store = { directory };

      // Missing is absent, not an error: the caller decides whether to create it.
      expect(hasBaseline(store, SUBJECT, PROFILE)).toBe(false);
      expect(await loadBaseline(store, SUBJECT, PROFILE)).toBeNull();

      const image = Buffer.from('pretend-png-bytes');
      const saved = await saveBaseline(store, { subject: SUBJECT, profileKey: PROFILE, width: 1920, height: 1080, image });
      expect(saved.hash).toBe(visualHash(image));
      expect(hasBaseline(store, SUBJECT, PROFILE)).toBe(true);
      expect(await loadBaseline(store, SUBJECT, PROFILE)).toEqual(saved);

      // Same capture matches; a different capture drifts and names both hashes plus the viewport.
      expect(compareSnapshot(saved, Buffer.from('pretend-png-bytes')).match).toBe(true);
      const drifted = compareSnapshot(saved, Buffer.from('pretend-png-bytes-but-different'));
      expect(drifted.match).toBe(false);
      expect(drifted.baselineHash).toBe(saved.hash);
      expect(drifted.observedHash).toBe(visualHash(Buffer.from('pretend-png-bytes-but-different')));
      expect(drifted.viewport).toEqual({ width: 1920, height: 1080 });

      // Present-but-corrupt is a defect in the store, not a missing baseline to recreate silently.
      writeFileSync(baselineFiles(store, SUBJECT, PROFILE).record, 'not json');
      await expect(loadBaseline(store, SUBJECT, PROFILE)).rejects.toThrow(/corrupt/);

      // A subject can never traverse out of the store directory; an empty subject is refused.
      expect(baselineSlug('../../evil')).toBe('evil');
      expect(() => baselineSlug('')).toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test(
  'a real page capture is byte-stable, and a changed page is reported as drift',
  { tag: ['@VISUAL-001', '@smoke', '@read-only', '@visual', '@phase3'] },
  async ({ page }) => {
    const directory = tempBaselineDir();
    try {
      const store = { directory };
      await page.goto('/');

      const viewport = page.viewportSize();
      const first = await capturePageSnapshot(page);
      const saved = await saveBaseline(store, {
        subject: SUBJECT,
        profileKey: PROFILE,
        width: viewport?.width ?? 0,
        height: viewport?.height ?? 0,
        image: first,
      });

      // Stability: an unchanged page re-captured immediately must compare equal.
      const second = await capturePageSnapshot(page);
      expect(
        compareSnapshot(saved, second).match,
        'two captures of the unchanged harness page must match',
      ).toBe(true);

      // Drift: a real pixel change must be detected, not passed.
      await page.evaluate(() => {
        document.body.style.background = '#ff00ff';
      });
      const changed = await capturePageSnapshot(page);
      const comparison = compareSnapshot(saved, changed);
      expect(comparison.match, 'a changed page must be reported as drift').toBe(false);
      expect(comparison.observedHash).not.toBe(comparison.baselineHash);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);