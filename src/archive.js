import { Inflate } from 'fflate';

const MiB = 1024 ** 2;
export const archiveLimits = Object.freeze({
  archiveBytes: 128 * MiB, totalBytes: 128 * MiB, fileBytes: 32 * MiB,
  entries: 4000, pathChars: 1024,
});
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (0xedb88320 ^ (n >>> 1)) : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function bad(reason) {
  throw new Error(reason);
}

function safePath(raw, directory = false) {
  if (directory) raw = raw.slice(0, -1);
  const path = raw.normalize('NFC');
  if (!path || path.length > archiveLimits.pathChars || /[\\\u0000-\u001f\u007f]/u.test(path)
      || path.startsWith('/') || /^[a-z]:/i.test(path)) {
    bad('This input contains an unsafe or unsupported path.');
  }
  const parts = path.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) {
    bad('This input contains an unsafe or unsupported path.');
  }
  return path;
}

function acceptTotals(count, size, total) {
  if (!Number.isSafeInteger(size) || size < 0 || size > archiveLimits.fileBytes) {
    bad('One file exceeds the 32 MiB per-file limit.');
  }
  if (count > archiveLimits.entries || total + size > archiveLimits.totalBytes) {
    bad('This input exceeds the 4,000 file or 128 MiB unpacked limit.');
  }
}

function decodeName(name, flags) {
  if (!(flags & 0x800) && name.some(b => b > 127)) {
    bad('This ZIP uses a legacy filename encoding. Re-create it with UTF-8 filenames.');
  }
  try { return decode.decode(name); } catch {
    bad('This ZIP contains an invalid UTF-8 filename.');
  }
}

function sameBytes(left, right) {
  return left.length === right.length && left.every((value, i) => value === right[i]);
}

function metadata(path) {
  return path.split('/').some(part => part === '__MACOSX' || part === '.DS_Store' || part === 'Thumbs.db');
}

function rejectNested(path) {
  if (/\.(zip|7z|rar|tar|tgz|tar\.gz)$/i.test(path)) {
    bad('Nested archives are not supported. Unpack the outer download, then choose the actual workspace files or one workspace ZIP.');
  }
}

function locateZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === bytes.length) {
      end = i;
      break;
    }
  }
  if (end < 0) bad('This ZIP is corrupt or incomplete.');
  const count = u16(end + 10);
  const start = u32(end + 16);
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count || start === 0xffffffff) {
    bad('Split or ZIP64 archives are not supported.');
  }
  if (!count || count > archiveLimits.entries) bad('Choose a ZIP containing 1 to 4,000 entries.');
  if (start + u32(end + 12) !== end) bad('This ZIP is corrupt or uses an unsupported directory format.');
  const seen = new Set();
  const records = [];
  let cursor = start;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) bad('This ZIP has an invalid central directory.');
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    const check = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const following = cursor + 46 + nameLength + u16(cursor + 30) + u16(cursor + 32);
    if (following > end || u16(cursor + 34) || (flags & ~0x80e) || (method !== 0 && method !== 8)) {
      bad('This ZIP uses encryption, split data, or unsupported compression.');
    }
    if (method === 0 && compressed !== size) bad('This ZIP has an invalid stored file size.');
    const mode = u32(cursor + 38) >>> 16;
    if ((u16(cursor + 4) >>> 8) === 3 && (mode & 0xf000) === 0xa000) {
      bad('This ZIP contains symbolic links, which are not supported.');
    }
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    const rawPath = decodeName(name, flags);
    const directory = rawPath.endsWith('/');
    const path = safePath(rawPath, directory);
    if (seen.has(path)) bad('This ZIP contains duplicate paths.');
    seen.add(path);
    acceptTotals(i + 1, size, total);
    total += size;

    const local = u32(cursor + 42);
    if (local + 30 > start || u32(local) !== 0x04034b50 || flags !== u16(local + 6)
        || method !== u16(local + 8)) bad('This ZIP has an invalid local file header.');
    const localNameEnd = local + 30 + u16(local + 26);
    const data = localNameEnd + u16(local + 28), dataEnd = data + compressed;
    if (dataEnd > start || !sameBytes(name, bytes.subarray(local + 30, localNameEnd))) {
      bad('This ZIP has mismatched or truncated file data.');
    }
    let recordEnd = dataEnd;
    if (flags & 8) {
      const matches = at => at + 12 <= start && u32(at) === check
        && u32(at + 4) === compressed && u32(at + 8) === size;
      if (dataEnd + 16 <= start && u32(dataEnd) === 0x08074b50 && matches(dataEnd + 4)) {
        recordEnd += 16;
      } else if (matches(dataEnd)) {
        recordEnd += 12;
      } else {
        bad('This ZIP has an invalid data descriptor.');
      }
    } else if (u32(local + 14) !== check || u32(local + 18) !== compressed || u32(local + 22) !== size) {
      bad('This ZIP has mismatched local file sizes or checksums.');
    }
    if (directory && size !== 0) bad('This ZIP has data in a directory entry.');
    if (!directory && !metadata(path)) rejectNested(path);
    records.push({ path, size, check, method, local, data, dataEnd, recordEnd, directory });
    cursor = following;
  }
  if (cursor !== end) bad('This ZIP has an invalid central-directory size.');
  records.sort((a, b) => a.local - b.local);
  for (let i = 1; i < records.length; i++) {
    if (records[i].local < records[i - 1].recordEnd) bad('This ZIP contains overlapping file records.');
  }
  return records;
}

function unpack(bytes, record) {
  const { data, dataEnd, size, method, check } = record;
  const payload = bytes.subarray(data, dataEnd);
  let output;
  if (method === 0) {
    output = payload.slice();
  } else {
    if (!payload.length) bad('This ZIP contains an empty compressed stream.');
    output = new Uint8Array(size);
    let written = 0;
    let completed = false;
    try {
      const inflate = new Inflate((chunk, final) => {
        if (written + chunk.length > size) bad('Declared ZIP size does not match the expanded size.');
        output.set(chunk, written);
        written += chunk.length;
        if (final) completed = true;
      });
      // Each call has bounded compressed input, so a false expanded size cannot
      // force fflate to inflate the entire file before it reaches our callback.
      for (let i = 0; i < payload.length; i += 4096) {
        const end = Math.min(payload.length, i + 4096);
        inflate.push(payload.subarray(i, end), end === payload.length);
      }
      if (!completed || written !== size) bad('ZIP output is incomplete.');
    } catch {
      bad('This ZIP contains corrupt compressed data or an invalid expanded file size.');
    }
  }
  if (crc32(output) !== check) bad('This ZIP contains a file that failed its integrity check.');
  return output;
}

function finish(entries) {
  if (!entries.size) bad('No usable files were found in this input.');
  return entries;
}

export async function readInput(files, side) {
  const list = Array.from(files || []);
  if (!list.length) bad('Choose a workspace ZIP or folder first.');
  if (list.length === 1 && !list[0].webkitRelativePath && /\.zip$/i.test(list[0].name)) {
    const file = list[0];
    if (file.size > archiveLimits.archiveBytes) bad('Choose a ZIP smaller than 128 MiB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entries = new Map();
    for (const record of locateZip(bytes)) {
      if (record.directory || metadata(record.path)) continue;
      entries.set(record.path, unpack(bytes, record));
    }
    return finish(entries);
  }
  if (side === 'source') bad('Choose one Notion HTML workspace ZIP.');
  if (side !== 'source' && list.some(file => !file.webkitRelativePath)) {
    bad('Choose an Obsidian vault folder or one ZIP, not loose files.');
  }
  const entries = new Map(), seen = new Set(), rows = [];
  let total = 0;
  let root;
  for (const file of list) {
    const full = safePath(file.webkitRelativePath);
    const slash = full.indexOf('/');
    if (slash < 1) bad('Choose a single vault folder.');
    root ??= full.slice(0, slash);
    if (full.slice(0, slash) !== root) bad('Choose a single vault folder.');
    const path = full.slice(slash + 1);
    if (seen.has(path)) bad('This folder contains duplicate paths.');
    seen.add(path);
    acceptTotals(seen.size, file.size, total);
    total += file.size;
    if (metadata(path)) continue;
    rejectNested(path);
    rows.push({ path, file });
  }
  for (const { path, file } of rows) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length !== file.size) bad('A file changed while it was being read; choose the folder again.');
    entries.set(path, bytes);
  }
  return finish(entries);
}

