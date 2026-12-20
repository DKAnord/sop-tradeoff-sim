/**
 * ChainCraft — Pure-JS Zero-Dependency ISO/IEC 18004 QR Code SVG Generator
 * Supports Byte-Mode UTF-8 payloads across Versions 2–6 at ECC Level L (up to 134 bytes),
 * GF(256) Reed-Solomon error correction, 8-mask penalty evaluation, and single-path SVG output.
 */

import { escapeHtml } from './format.mjs';

const VERSION_SPECS = [
  { version: 2, size: 25, totalData: 34, blocks: 1, ecPerBlock: 10, align: [6, 18] },
  { version: 3, size: 29, totalData: 55, blocks: 1, ecPerBlock: 15, align: [6, 22] },
  { version: 4, size: 33, totalData: 80, blocks: 1, ecPerBlock: 20, align: [6, 26] },
  { version: 5, size: 37, totalData: 108, blocks: 1, ecPerBlock: 26, align: [6, 30] },
  { version: 6, size: 41, totalData: 136, blocks: 2, ecPerBlock: 18, align: [6, 34] },
];

export const MAX_QR_UTF8_BYTES = 134;

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  GF_EXP[i] = x;
  GF_EXP[i + 255] = x;
  GF_LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

function computeRsRemainder(data, degree) {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
    }
    gen = next;
  }
  const rem = new Uint8Array(degree);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[degree - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < degree; j += 1) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function buildFinalCodewords(utf8Bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(utf8Bytes.length, 8);
  for (let i = 0; i < utf8Bytes.length; i += 1) pushBits(utf8Bytes[i], 8);
  pushBits(0, Math.min(4, spec.totalData * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const rawData = new Uint8Array(spec.totalData);
  const byteLen = bits.length >> 3;
  for (let i = 0; i < byteLen; i += 1) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i * 8 + j];
    rawData[i] = b;
  }
  for (let i = byteLen, p = 0; i < spec.totalData; i += 1, p += 1) {
    rawData[i] = p % 2 === 0 ? 0xec : 0x11;
  }

  const blockLen = spec.totalData / spec.blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = rawData.subarray(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
  }
  const out = [];
  for (let i = 0; i < blockLen; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) out.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) out.push(ecBlocks[b][i]);
  }
  return out;
}

function stampFunctionPatterns(modules, isFunc, spec) {
  const { size, align } = spec;
  const setFunc = (r, c, dark) => {
    modules[r][c] = Boolean(dark);
    isFunc[r][c] = true;
  };
  for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inBox = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        const onRing = dy === 0 || dy === 6 || dx === 0 || dx === 6;
        const inCore = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
        setFunc(r, c, inBox && (onRing || inCore));
      }
    }
  }
  for (const cr of align) {
    for (const cc of align) {
      if (isFunc[cr][cc]) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          setFunc(cr + dy, cc + dx, Math.max(Math.abs(dy), Math.abs(dx)) !== 1);
        }
      }
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) isFunc[8][size - 1 - i] = true;
  for (let i = 0; i < 7; i += 1) isFunc[size - 1 - i][8] = true;
}

function writeFormatBits(grid, size, mask) {
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (idx) => Boolean((bits >> idx) & 1);
  const row8Cols = [0, 1, 2, 3, 4, 5, 7, 8];
  const col8Rows = [7, 5, 4, 3, 2, 1, 0];
  for (let i = 0; i < 8; i += 1) grid[8][row8Cols[i]] = bit(14 - i);
  for (let i = 0; i < 7; i += 1) grid[col8Rows[i]][8] = bit(6 - i);
  for (let i = 0; i < 7; i += 1) grid[size - 7 + i][8] = bit(8 + i);
  for (let i = 0; i < 8; i += 1) grid[8][size - 8 + i] = bit(7 - i);
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function scorePenalty(grid, size) {
  let score = 0;
  let dark = 0;
  const scoreLine = (getCell) => {
    let runColor = getCell(0);
    let runLen = 1;
    let win = runColor ? 1 : 0;
    for (let i = 1; i < size; i += 1) {
      const cell = getCell(i);
      if (cell === runColor) runLen += 1;
      else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = cell;
        runLen = 1;
      }
      win = ((win << 1) & 0x7ff) | (cell ? 1 : 0);
      if (i >= 10 && (win === 0x5d0 || win === 0x05d)) score += 40;
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  };
  for (let i = 0; i < size; i += 1) {
    scoreLine((c) => grid[i][c]);
    scoreLine((r) => grid[r][i]);
    for (let j = 0; j < size; j += 1) {
      const v = grid[i][j];
      if (v) dark += 1;
      if (i < size - 1 && j < size - 1 && v === grid[i][j + 1] && v === grid[i + 1][j] && v === grid[i + 1][j + 1]) {
        score += 3;
      }
    }
  }
  const total = size * size;
  return score + Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
}

export function encodeQrMatrix(text) {
  const str = String(text ?? '');
  if (!str) throw new RangeError('QR payload must be non-empty.');
  const utf8 = new TextEncoder().encode(str);
  const spec = VERSION_SPECS.find((s) => utf8.length <= s.totalData - 2);
  if (!spec) {
    throw new RangeError(`QR payload (${utf8.length} bytes) exceeds Version 6 ECC-L limit (${MAX_QR_UTF8_BYTES} bytes).`);
  }
  const { size, version } = spec;
  const base = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunc = Array.from({ length: size }, () => Array(size).fill(false));
  stampFunctionPatterns(base, isFunc, spec);

  const codewords = buildFinalCodewords(utf8, spec);
  const totalBits = codewords.length * 8;
  for (let right = size - 1, bitIdx = 0, upward = true; right >= 1; right -= 2, upward = !upward) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = right - dc;
        if (isFunc[r][c]) continue;
        base[r][c] = bitIdx < totalBits ? ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1 : false;
        bitIdx += 1;
      }
    }
  }

  let bestGrid = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const fn = MASKS[mask];
    const candidate = base.map((row, r) => row.map((val, c) => (!isFunc[r][c] && fn(r, c) ? !val : val)));
    writeFormatBits(candidate, size, mask);
    const penalty = scorePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestGrid = candidate;
    }
  }
  return { size, version, modules: bestGrid };
}

export function renderQrSvg(text, { size = 164, margin = 3, label = 'Scan to join live room' } = {}) {
  const { size: matSize, modules } = encodeQrMatrix(text);
  const pad = Number.isFinite(Number(margin)) ? Math.max(0, Math.floor(Number(margin))) : 3;
  const px = Math.max(32, Math.floor(Number(size) || 164));
  const dim = matSize + pad * 2;
  const segs = [];
  for (let r = 0; r < matSize; r += 1) {
    for (let c = 0; c < matSize; ) {
      if (!modules[r][c]) { c += 1; continue; }
      let run = 1;
      while (c + run < matSize && modules[r][c + run]) run += 1;
      segs.push(`M${c + pad} ${r + pad}h${run}v1h-${run}z`);
      c += run;
    }
  }
  const safeLabel = escapeHtml(label || 'Scan to join live room');
  return `<svg viewBox="0 0 ${dim} ${dim}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="${safeLabel}"><rect width="${dim}" height="${dim}" fill="#FFFFFF"/><path fill="#0F172A" d="${segs.join('')}"/></svg>`;
}
