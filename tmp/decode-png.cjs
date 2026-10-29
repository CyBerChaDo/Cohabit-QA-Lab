'use strict';
// Read-only PNG decoder + pixel comparator for Cohabit-QA-Lab visual diagnosis.
// Decodes 8-bit RGB (colorType 2) and RGBA (colorType 6) PNGs with all 5 filter types.
const fs = require('fs');
const zlib = require('zlib');

function decodePNG(buf) {
  if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    throw new Error('Not a PNG file');
  }
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32BE(offset);
    const chunkType = buf.slice(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    if (chunkType === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf.readUInt8(dataStart + 8);
      colorType = buf.readUInt8(dataStart + 9);
    } else if (chunkType === 'IDAT') {
      idat.push(buf.slice(dataStart, dataStart + chunkLen));
    } else if (chunkType === 'IEND') {
      break;
    }
    offset = dataStart + chunkLen + 4; // + CRC
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG: bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rowLen = width * bpp;
  const out = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (rowLen + 1);
    const filter = raw[rowStart];
    const row = raw.slice(rowStart + 1, rowStart + 1 + rowLen);
    const prevRow = y > 0 ? out.slice((y - 1) * rowLen, y * rowLen) : null;
    for (let i = 0; i < rowLen; i++) {
      const a = i >= bpp ? out[y * rowLen + i - bpp] : 0;
      const b = prevRow ? prevRow[i] : 0;
      const c = prevRow && i >= bpp ? prevRow[i - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = row[i]; break;
        case 1: v = row[i] + a; break;
        case 2: v = row[i] + b; break;
        case 3: v = row[i] + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = row[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`Bad filter ${filter} at row ${y}`);
      }
      out[y * rowLen + i] = v & 0xff;
    }
  }
  // Normalize to RGBA
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (colorType === 2) {
      rgba[i * 4] = out[i * 3]; rgba[i * 4 + 1] = out[i * 3 + 1]; rgba[i * 4 + 2] = out[i * 3 + 2]; rgba[i * 4 + 3] = 255;
    } else {
      rgba[i * 4] = out[i * 4]; rgba[i * 4 + 1] = out[i * 4 + 1]; rgba[i * 4 + 2] = out[i * 4 + 2]; rgba[i * 4 + 3] = out[i * 4 + 3];
    }
  }
  return { width, height, colorType, rgba };
}

// Compare two decoded RGBA images. threshold = per-channel tolerance (0 = any difference counts).
function compare(a, b, threshold) {
  const { width, height } = a;
  let count = 0;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  let maxDelta = 0;
  const rowHist = new Array(height).fill(0);
  const colHist = new Array(width).fill(0);
  const buckets = { '1': 0, '2': 0, '4': 0, '8': 0, '16': 0, '32': 0, '64': 0, '128': 0, '255': 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let d = 0;
      for (let c = 0; c < 4; c++) {
        const dd = Math.abs(a.rgba[i + c] - b.rgba[i + c]);
        if (dd > d) d = dd;
      }
      if (d > threshold) {
        count++;
        rowHist[y]++;
        colHist[x]++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (d > maxDelta) maxDelta = d;
        if (d <= 1) buckets['1']++;
        else if (d <= 2) buckets['2']++;
        else if (d <= 4) buckets['4']++;
        else if (d <= 8) buckets['8']++;
        else if (d <= 16) buckets['16']++;
        else if (d <= 32) buckets['32']++;
        else if (d <= 64) buckets['64']++;
        else if (d <= 128) buckets['128']++;
        else buckets['255']++;
      }
    }
  }
  // Row bands: consecutive rows with >0 diffs
  const bands = [];
  let start = -1;
  for (let y = 0; y <= height; y++) {
    if (y < height && rowHist[y] > 0 && start === -1) start = y;
    if ((y === height || rowHist[y] === 0) && start !== -1) {
      bands.push({ from: start, to: y - 1, pixels: rowHist.slice(start, y).reduce((s, v) => s + v, 0) });
      start = -1;
    }
  }
  return {
    identical: count === 0,
    count,
    bbox: maxX >= 0 ? [minX, minY, maxX, maxY] : null,
    bboxSize: maxX >= 0 ? [maxX - minX + 1, maxY - minY + 1] : null,
    maxDelta,
    buckets,
    bands: bands.slice(0, 40),
    bandCount: bands.length,
    rowsWithDiffs: rowHist.filter(v => v > 0).length,
    colsWithDiffs: colHist.filter(v => v > 0).length,
  };
}

function load(p) { return decodePNG(fs.readFileSync(p)); }

const pairs = {
  'RESP-002': {
    expected: '/workspace/.base/tests/smoke/RESP-002.spec.ts-snapshots/tests-smoke-RESP-002-snapshots-RESP-002-viewport-chromium-desktop-linux.png',
    actual: '/workspace/artifacts/test-results/smoke-RESP-002-canonical-p-88335--snapshot-at-every-viewport-chromium-desktop/tests-smoke-RESP-002-snapshots-RESP-002-viewport-actual.png',
    playwrightReported: 14267,
  },
  'VISUAL-002 default': {
    expected: '/workspace/.base/tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-default-chromium-desktop-linux.png',
    actual: '/workspace/artifacts/test-results/smoke-VISUAL-002-default-p-be99a-ommitted-reference-snapshot-chromium-desktop/tests-smoke-VISUAL-002-snapshots-VISUAL-002-default-actual.png',
    playwrightReported: 14267,
  },
  'VISUAL-002 details-expanded': {
    expected: '/workspace/.base/tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-details-expanded-chromium-desktop-linux.png',
    actual: '/workspace/artifacts/test-results/smoke-VISUAL-002-details-e-e13e3-ommitted-reference-snapshot-chromium-desktop/tests-smoke-VISUAL-002-sna-b855f-AL-002-details-expanded-actual.png',
    playwrightReported: 15327,
  },
  'VISUAL-002 echo-submitted': {
    expected: '/workspace/.base/tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-echo-submitted-chromium-desktop-linux.png',
    actual: '/workspace/artifacts/test-results/smoke-VISUAL-002-echo-subm-7c4da-ommitted-reference-snapshot-chromium-desktop/tests-smoke-VISUAL-002-sna-95d3f-SUAL-002-echo-submitted-actual.png',
    playwrightReported: 14914,
  },
};

const decoded = {};
console.log('=== DECODED IMAGES (threshold 0, per-channel, RGBA-normalized) ===');
for (const [name, p] of Object.entries(pairs)) {
  const e = load(p.expected);
  const a = load(p.actual);
  decoded[name] = { e, a };
  console.log(`\n--- ${name} ---`);
  console.log(`expected: ${e.width}x${e.height} colorType=${e.colorType}  actual: ${a.width}x${a.height} colorType=${a.colorType}`);
  if (e.width !== a.width || e.height !== a.height) {
    console.log('DIMENSION MISMATCH');
    continue;
  }
  const r = compare(e, a, 0);
  console.log(`identical: ${r.identical}`);
  console.log(`differing pixels: ${r.count}  (playwright reported: ${p.playwrightReported}, delta: ${r.count - p.playwrightReported})`);
  console.log(`bbox (minX,minY,maxX,maxY): ${JSON.stringify(r.bbox)}  bbox size: ${JSON.stringify(r.bboxSize)}`);
  console.log(`max channel delta: ${r.maxDelta}`);
  console.log(`delta buckets (max channel delta <= n): ${JSON.stringify(r.buckets)}`);
  console.log(`rows with diffs: ${r.rowsWithDiffs}/${e.height}, cols with diffs: ${r.colsWithDiffs}/${e.width}`);
  console.log(`row bands (from,to,pixels): ${JSON.stringify(r.bands)}`);
}

// Cross-pair identity checks at decoded-pixel level
console.log('\n=== DECODED CROSS-PAIR IDENTITY (RESP-002 vs VISUAL-002 default) ===');
const d1 = decoded['RESP-002'], d2 = decoded['VISUAL-002 default'];
console.log('expected identical:', d1.e.rgba.equals(d2.e.rgba));
console.log('actual identical:  ', d1.a.rgba.equals(d2.a.rgba));
const m1 = compare(d1.e, d1.a, 0), m2 = compare(d2.e, d2.a, 0);
console.log('diff mask identical:', m1.count === m2.count && m1.bbox === m2.bbox && m1.bands.length === m2.bands.length && JSON.stringify(m1.bands) === JSON.stringify(m2.bands));

// Also verify .base baseline equals the expected.png copy Playwright stored in test-results
const expCopy = load('/workspace/artifacts/test-results/smoke-RESP-002-canonical-p-88335--snapshot-at-every-viewport-chromium-desktop/tests-smoke-RESP-002-snapshots-RESP-002-viewport-expected.png');
console.log('\n.base baseline == test-results expected.png copy:', expCopy.rgba.equals(d1.e.rgba));
