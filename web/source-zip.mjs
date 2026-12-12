// Read a bounded, single-volume ZIP in memory. No member becomes a filesystem path.
import { AUDIT_LIMITS, validAuditPath, ignoredAuditDirectory } from './audit.mjs';

const MiB = 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const malformed = () => { throw Error('Invalid or inconsistent ZIP. Download a fresh copy or choose a folder.'); };

function memberName(bytes) {
  let name;
  try { name = utf8.decode(bytes); }
  catch { throw Error('ZIP paths must use UTF-8. Choose a project folder instead.'); }
  const directory = name.endsWith('/');
  const path = directory ? name.slice(0, -1) : name;
  if (!validAuditPath(path) || /[\\:\uFEFF]/.test(path) ||
      path.split('/').some(part => part.trim() !== part || part.endsWith('.')))
    throw Error('Unsafe or unsupported ZIP path. Choose a project folder with plain relative paths.');
  return { path, directory };
}

// Register implicit parent directories too. An explicit parent can arrive later,
// but it cannot be a file or change its spelling partway through the tree.
function register(root, { path, directory }) {
  const parts = path.split('/');
  if (parts.length > 34) throw Error('ZIP exceeds 32 directory levels. Choose a smaller folder.');
  let parent = root;
  for (const [i, name] of parts.entries()) {
    const key = name.normalize('NFC').toUpperCase();
    const last = i === parts.length - 1;
    const folder = !last || directory;
    if (!parent.has(key)) parent.set(key, { name, children: folder ? new Map() : null });
    const node = parent.get(key);
    if (node.name !== name || !!node.children !== folder || (last && node.explicit))
      throw Error('Duplicate or conflicting ZIP path. Choose a project with unambiguous names.');
    if (last) node.explicit = true;
    parent = node.children;
  }
}

function indexZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);

  // Accept ordinary metadata such as Git's extended timestamps. Do not allow
  // extra fields to redefine lengths, encryption or path names.
  function extras(start, end) {
    let pos = start;
    while (pos < end) {
      if (pos + 4 > end) malformed();
      if ([0x0001, 0x7075, 0x9901].includes(u16(pos)))
        throw Error('ZIP64, alternate ZIP paths and encrypted ZIPs are unsupported. Choose a folder.');
      pos += 4 + u16(pos + 2);
    }
    if (pos !== end) malformed();
  }

  // The final record can be followed by a 16-bit length comment, e.g. a Git commit ID.
  let end = -1;
  for (let pos = bytes.length - 22; pos >= Math.max(0, bytes.length - 22 - 65535); pos--) {
    if (u32(pos) === 0x06054b50 && pos + 22 + u16(pos + 20) === bytes.length) {
      if (end !== -1) malformed();
      end = pos;
    }
  }
  if (end === -1) malformed();
  const count = u16(end + 10), length = u32(end + 12), start = u32(end + 16);
  if (u32(end + 4) || count !== u16(end + 8) || count === 0xffff || length === 0xffffffff || start === 0xffffffff)
    throw Error('Multi-volume ZIP and ZIP64 are unsupported. Choose a folder.');
  if (count > 20000 || length > 4 * MiB)
    throw Error('ZIP exceeds 20,000 entries or 4 MiB of directory data. Choose a smaller folder.');
  if (start + length !== end) malformed();

  const members = [], root = new Map();
  let expanded = 0, pos = start;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) malformed();
    const version = u16(pos + 6), flags = u16(pos + 8), method = u16(pos + 10);
    const crc = u32(pos + 16), packed = u32(pos + 20), size = u32(pos + 24);
    const nameLength = u16(pos + 28), attr = u32(pos + 38), offset = u32(pos + 42);
    const nameEnd = pos + 46 + nameLength, extraEnd = nameEnd + u16(pos + 30);
    const next = extraEnd + u16(pos + 32);
    if (next > end) malformed();
    if (version > 20 || u16(pos + 34) || ![0, 8].includes(method) || flags & ~(method === 8 ? 0x80e : 0x808))
      throw Error('Use a single, unencrypted ZIP with stored or deflated files. ZIP64 is unsupported.');
    if ((expanded += size) > 128 * MiB) throw Error('ZIP expands beyond 128 MiB. Choose a smaller folder.');
    if (method === 0 && size !== packed) malformed();
    extras(nameEnd, extraEnd);
    const name = bytes.subarray(pos + 46, nameEnd);
    const member = memberName(name);
    const type = attr >>> 28;
    if ((type && type !== (member.directory ? 4 : 8)) || attr & 0x408 || (attr & 0x10 && !member.directory))
      throw Error('ZIP contains a link or special file. Choose a folder of regular files.');
    if (member.directory && (size || crc)) malformed();
    register(root, member);
    members.push({ ...member, name, offset, flags, method, packed, size, crc, header: pos });
    pos = next;
  }
  if (pos !== end) malformed();

  // Every byte before the central directory belongs to one local record.
  // A streaming writer may defer sizes and CRC to a signed or unsigned descriptor.
  members.sort((a, b) => a.offset - b.offset);
  if (members.length && members[0].offset !== 0) malformed();
  for (const [i, entry] of members.entries()) {
    const { offset, header, name, packed, flags, crc, size } = entry;
    const next = members[i + 1]?.offset ?? start;
    if (offset + 30 > next || next > start || u32(offset) !== 0x04034b50 ||
        u32(offset + 4) !== u32(header + 6) || u16(offset + 8) !== entry.method ||
        u32(offset + 10) !== u32(header + 12) || u16(offset + 26) !== name.length) malformed();
    const nameEnd = offset + 30 + name.length;
    entry.data = nameEnd + u16(offset + 28);
    let tail = entry.data + packed;
    if (tail > next || !name.every((b, j) => b === bytes[offset + 30 + j])) malformed();
    extras(nameEnd, entry.data);
    const descriptor = flags & 8;
    if (descriptor && next - tail === 16 && u32(tail) === 0x08074b50) tail += 4;
    if (next - tail !== (descriptor ? 12 : 0)) malformed();
    for (const [j, expected] of [crc, packed, size].entries()) {
      const local = u32(offset + 14 + j * 4);
      if (local !== expected && !(descriptor && local === 0)) malformed();
      if (descriptor && u32(tail + j * 4) !== expected) malformed();
    }
  }
  return members;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

async function unpack(bytes, entry, active) {
  const { data, packed, size, method, path } = entry;
  if (size > AUDIT_LIMITS.fileBytes) throw Error('ZIP member exceeds 1 MiB.');
  let result = bytes.subarray(data, data + packed);
  if (method === 8) {
    let inflater;
    try { inflater = new DecompressionStream('deflate-raw'); }
    catch { throw Error('This browser cannot open deflated ZIPs. Choose an extracted folder instead.'); }
    // Bound input chunks too. A single deflate chunk can yield much more data
    // before the reader gets a chance to check the advertised output length.
    let cursor = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (cursor >= packed) return controller.close();
        controller.enqueue(bytes.subarray(data + cursor, data + Math.min(cursor + 1024, packed)));
        cursor += 1024;
      },
    }).pipeThrough(inflater);
    result = new Uint8Array(size);
    const reader = stream.getReader();
    let written = 0;
    try {
      while (active()) {
        const { value, done } = await reader.read();
        if (done) break;
        if (written + value.length > size) throw Error();
        result.set(value, written);
        written += value.length;
      }
      if (!active()) return;
      if (written !== size) throw Error();
    } catch {
      throw Error('Invalid compressed data or expanded size in ZIP member ' + path + '.');
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  let crc = -1;
  for (const byte of result) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  if (((crc ^ -1) >>> 0) !== entry.crc) throw Error('ZIP checksum failed for ' + path + '. Download a fresh copy.');
  return result;
}

// The audit chooses files in path order and applies its normal scan budgets
// before calling read(). Unsupported, generated and over-limit data stay packed.
export async function openSourceZip(file, active = () => true) {
  if (file.size > 32 * MiB) throw Error('ZIP exceeds 32 MiB. Choose a smaller archive or a project folder.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!active()) return;
  if (bytes.length !== file.size) malformed();
  const members = indexZip(bytes);
  // Finder sidecars count toward the ZIP limits and must pass all path and
  // header checks, but they sit alongside the project and cannot name its root.
  const metadata = path => path === '.DS_Store' || path === '__MACOSX' || path.startsWith('__MACOSX/');
  const prefix = members.find(entry => !metadata(entry.path))?.path.split('/')[0];
  const strip = prefix && !ignoredAuditDirectory(prefix) && members.every(({ path, directory }) =>
    metadata(path) || (directory && path === prefix) || path.startsWith(prefix + '/'));
  const files = [];
  for (const entry of members) {
    const hidden = metadata(entry.path);
    const path = strip && !hidden ? entry.path.slice(prefix.length + 1) : entry.path;
    if (path.split('/').length > (entry.directory ? 32 : 33))
      throw Error('ZIP exceeds 32 directory levels. Choose a smaller folder.');
    if (!entry.directory && !hidden) files.push({ path, size: entry.size, read: () => unpack(bytes, entry, active) });
  }
  return files;
}
