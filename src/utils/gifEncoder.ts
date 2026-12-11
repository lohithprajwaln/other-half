/**
 * Pure TypeScript animated GIF89a encoder with median-cut 256-color palette
 * and LZW compression. Used to export 3D photobooth printer motion locally
 * with zero external runtime dependencies.
 */

interface RgbBucket {
  pixels: number[]; // packed RGB ints (r << 16 | g << 8 | b)
}

function buildMedianCutPalette(frames: ImageData[]): Uint8Array {
  const sampleSet = new Set<number>();
  const maxSamples = 16000;

  // Sample pixels evenly across all frames
  const totalPixels = frames.reduce((acc, f) => acc + f.width * f.height, 0);
  const stride = Math.max(1, Math.floor(totalPixels / maxSamples));

  let cursor = 0;
  for (const frame of frames) {
    const data = frame.data;
    for (let i = 0; i < data.length; i += 4) {
      if (cursor % stride === 0) {
        const packed = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        sampleSet.add(packed);
      }
      cursor++;
    }
  }

  let buckets: RgbBucket[] = [{pixels: Array.from(sampleSet)}];
  if (buckets[0].pixels.length === 0) {
    buckets[0].pixels = [0xf3f0ec, 0x111111];
  }

  while (buckets.length < 256) {
    let splitIdx = -1;
    let maxRange = -1;
    let splitChannel: 0 | 1 | 2 = 0;

    for (let b = 0; b < buckets.length; b++) {
      const px = buckets[b].pixels;
      if (px.length < 2) continue;

      let rMin = 255,
        rMax = 0,
        gMin = 255,
        gMax = 0,
        bMin = 255,
        bMax = 0;

      for (let i = 0; i < px.length; i++) {
        const c = px[i];
        const r = (c >> 16) & 255;
        const g = (c >> 8) & 255;
        const bl = c & 255;
        if (r < rMin) rMin = r;
        if (r > rMax) rMax = r;
        if (g < gMin) gMin = g;
        if (g > gMax) gMax = g;
        if (bl < bMin) bMin = bl;
        if (bl > bMax) bMax = bl;
      }

      const rRange = rMax - rMin;
      const gRange = gMax - gMin;
      const bRange = bMax - bMin;
      const best = Math.max(rRange, gRange, bRange);
      if (best > maxRange) {
        maxRange = best;
        splitIdx = b;
        splitChannel = best === rRange ? 0 : best === gRange ? 1 : 2;
      }
    }

    if (splitIdx === -1 || maxRange === 0) break;

    const chosen = buckets[splitIdx].pixels.slice().sort((a, b) => {
      const shift = splitChannel === 0 ? 16 : splitChannel === 1 ? 8 : 0;
      return ((a >> shift) & 255) - ((b >> shift) & 255);
    });

    const mid = Math.floor(chosen.length / 2);
    buckets.splice(
      splitIdx,
      1,
      {pixels: chosen.slice(0, mid)},
      {pixels: chosen.slice(mid)},
    );
  }

  const palette = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const bucket = buckets[i];
    if (!bucket || bucket.pixels.length === 0) {
      palette[i * 3] = 0;
      palette[i * 3 + 1] = 0;
      palette[i * 3 + 2] = 0;
      continue;
    }
    let rSum = 0,
      gSum = 0,
      bSum = 0;
    for (const c of bucket.pixels) {
      rSum += (c >> 16) & 255;
      gSum += (c >> 8) & 255;
      bSum += c & 255;
    }
    const len = bucket.pixels.length;
    palette[i * 3] = Math.round(rSum / len);
    palette[i * 3 + 1] = Math.round(gSum / len);
    palette[i * 3 + 2] = Math.round(bSum / len);
  }

  return palette;
}

function mapFrameToIndices(
  frame: ImageData,
  palette: Uint8Array,
  cache: Map<number, number>,
): Uint8Array {
  const {data, width, height} = frame;
  const out = new Uint8Array(width * height);

  for (let p = 0; p < out.length; p++) {
    const i = p * 4;
    // Quantize slightly to 6 bits per channel for fast exact cache hits
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const hit = cache.get(key);
    if (hit !== undefined) {
      out[p] = hit;
      continue;
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let c = 0; c < 256; c++) {
      const dr = r - palette[c * 3];
      const dg = g - palette[c * 3 + 1];
      const db = b - palette[c * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = c;
        if (d === 0) break;
      }
    }
    cache.set(key, bestIdx);
    out[p] = bestIdx;
  }

  return out;
}

function encodeLzw(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  // Trie stored in flat Int32Array: MAX 4096 entries * 256 symbols would be big,
  // so use fast Map<number, number> keyed by (prefix << 8) | suffix
  let dict = new Map<number, number>();
  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = () => {
    dict = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  emit(clearCode);
  let prefix = indices[0] ?? 0;

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const match = dict.get(key);
    if (match !== undefined) {
      prefix = match;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) {
    bytes.push(bitBuf & 0xff);
  }

  return new Uint8Array(bytes);
}

function writeWordLE(buf: number[], value: number): void {
  buf.push(value & 0xff, (value >> 8) & 0xff);
}

export function encodeFramesToGifBlob(
  frames: ImageData[],
  delayCs = 10,
): Blob {
  if (frames.length === 0) {
    throw new Error('No frames captured for GIF export.');
  }

  const width = frames[0].width;
  const height = frames[0].height;
  const palette = buildMedianCutPalette(frames);
  const colorCache = new Map<number, number>();
  const out: number[] = [];

  // GIF89a Header
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  // Logical Screen Descriptor
  writeWordLE(out, width);
  writeWordLE(out, height);
  // Global Color Table Flag (1) + Color Res (7) + Sort (0) + Size of GCT (7 => 256 colors)
  out.push(0xf7, 0x00, 0x00);

  // Global Color Table (256 * 3 bytes)
  for (let i = 0; i < palette.length; i++) {
    out.push(palette[i]);
  }

  // Netscape 2.0 Application Extension for infinite looping
  out.push(
    0x21,
    0xff,
    0x0b,
    0x4e,
    0x45,
    0x54,
    0x53,
    0x43,
    0x41,
    0x50,
    0x45,
    0x32,
    0x2e,
    0x30,
    0x03,
    0x01,
    0x00,
    0x00,
    0x00,
  );

  for (const frame of frames) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x04);
    writeWordLE(out, delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    writeWordLE(out, 0);
    writeWordLE(out, 0);
    writeWordLE(out, width);
    writeWordLE(out, height);
    out.push(0x00); // No local color table

    const indices = mapFrameToIndices(frame, palette, colorCache);
    const lzw = encodeLzw(indices, 8);
    out.push(8); // LZW minimum code size

    // Split LZW data into <=255-byte sub-blocks
    for (let offset = 0; offset < lzw.length; offset += 255) {
      const chunkLen = Math.min(255, lzw.length - offset);
      out.push(chunkLen);
      for (let j = 0; j < chunkLen; j++) {
        out.push(lzw[offset + j]);
      }
    }
    out.push(0x00); // Block terminator
  }

  // GIF Trailer
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], {type: 'image/gif'});
}
