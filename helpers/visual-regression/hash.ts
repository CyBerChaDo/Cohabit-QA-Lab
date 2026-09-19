/**
 * Stable visual hash.
 *
 * The visual-regression engine compares rendered page captures by exact content hash rather than
 * by decoding pixels: in this harness every capture is produced by the same browser engine, so a
 * pixel difference is always observable as a byte difference in the PNG. SHA-256 over the raw
 * buffer gives a compact, platform-stable identity that the baseline record and the drift report
 * can cite. No image-decoding dependency is justified for that comparison.
 */

import { createHash } from 'node:crypto';

/** SHA-256 hex digest of a rendered capture (PNG buffer). Stable for identical input. */
export function visualHash(buffer: Uint8Array): string {
  return createHash('sha256').update(buffer).digest('hex');
}