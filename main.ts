import fs from "node:fs";

const name = fs.readdirSync("/input")[0];
const data = fs.readFileSync("/input/" + name);
const n = data.length;
const outPath = "/output/" + name.slice(0, -3) + ".out";

// A single line is already deduplicated.
if (data.indexOf(10) === n - 1) {
  fs.writeFileSync(outPath, data);
} else {
  // Collect every line start. Dense files scan byte by byte in JS;
  // sparse files (long lines) let the native search skip ahead.
  const sampleEnd = Math.min(n, 16384);
  let sampleLines = 0;
  for (let i = 0; i < sampleEnd; i++) if (data[i] === 10) sampleLines++;
  const sparse = sampleLines > 0 && sampleEnd / sampleLines > 40;
  // Sparse files need far fewer line starts than the dense bound.
  let starts = new Int32Array(
    sparse
      ? Math.max(1024, ((n * sampleLines) / sampleEnd) * 2 + 1024)
      : Math.max(1024, (n >> 1) + 2),
  );
  let count = 0;
  if (sparse) {
    let pos = 0;
    while (pos < n) {
      if (count === starts.length) {
        const bigger = new Int32Array(starts.length * 2);
        bigger.set(starts);
        starts = bigger;
      }
      starts[count++] = pos;
      pos = data.indexOf(10, pos) + 1;
    }
  } else {
    starts[count++] = 0;
    for (let i = 0; i < n - 1; i++) {
      if (data[i] === 10) starts[count++] = i + 1;
    }
  }

  // Open-addressing table of the distinct lines seen from the end:
  // the first sighting from the end is a line's last occurrence.
  let cap = 1;
  while (cap < count * 2) cap <<= 1;
  const mask = cap - 1;
  const shift = 32 - Math.log2(cap);
  const tableStarts = new Int32Array(cap).fill(-1);
  const tableHashes = new Uint32Array(cap);
  const kept = new Uint8Array(count);

  for (let li = count - 1; li >= 0; li--) {
    const start = starts[li];
    const lineEnd = (li + 1 < count ? starts[li + 1] : n) - 1;
    const len = lineEnd - start;
    let hash;
    let exact = false;
    if (len <= 4) {
      // Short lines pack injectively into one word with their length.
      hash = len;
      for (let i = start; i < lineEnd; i++) hash = (hash << 8) | data[i];
      hash >>>= 0;
      exact = true;
    } else if (len <= 48) {
      hash = (2166136261 ^ len) >>> 0;
      for (let i = start; i < lineEnd; i++) {
        hash = Math.imul(hash ^ data[i], 16777619);
      }
      hash >>>= 0;
    } else {
      // Long lines hash a spread of bytes; a hash match still gets a
      // full byte comparison below, so answers stay exact.
      hash = (2166136261 ^ len) >>> 0;
      const step = (len / 24) | 0;
      for (let k = 0; k < 24; k++) {
        hash = Math.imul(hash ^ data[start + k * step], 16777619);
      }
      hash = Math.imul(hash ^ data[lineEnd - 1], 16777619) >>> 0;
    }
    let idx = Math.imul(hash | 0, 2654435761) >>> shift;
    let duplicate = false;
    while (true) {
      const other = tableStarts[idx];
      if (other === -1) {
        tableStarts[idx] = start;
        tableHashes[idx] = hash;
        break;
      }
      // data[other + len] is LF exactly when the stored line has this
      // length, which replaces a separate lengths array.
      if (tableHashes[idx] === hash && data[other + len] === 10) {
        if (exact) {
          duplicate = true;
          break;
        }
        let equal = true;
        for (let i = 0; i < len; i++) {
          if (data[other + i] !== data[start + i]) {
            equal = false;
            break;
          }
        }
        if (equal) {
          duplicate = true;
          break;
        }
      }
      idx = (idx + 1) & mask;
    }
    if (!duplicate) kept[li] = 1;
  }

  // Compact the kept runs together in place, in forward order.
  let write = 0;
  let li = 0;
  while (li < count) {
    if (!kept[li]) {
      li++;
      continue;
    }
    const segStart = starts[li];
    while (li < count && kept[li]) li++;
    const segEnd = li < count ? starts[li] : n;
    if (write !== segStart) {
      if (segEnd - segStart > 4096) {
        data.copyWithin(write, segStart, segEnd);
        write += segEnd - segStart;
      } else {
        for (let i = segStart; i < segEnd; i++) data[write++] = data[i];
      }
    } else {
      write = segEnd;
    }
  }
  fs.writeFileSync(outPath, data.subarray(0, write));
}
