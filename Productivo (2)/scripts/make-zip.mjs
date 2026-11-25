/**
 * Minimal ZIP writer (STORE only, no compression).
 *
 * The workspace shell and the Linux image have no `zip` or `tar` binary, so
 * this builds a valid archive directly: local file headers, then the central
 * directory, then the end-of-central-directory record. No dependencies.
 *
 * Usage: node scripts/make-zip.mjs <source-dir> <output.zip>
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [sourceDir, outputFile] = process.argv.slice(2);
if (!sourceDir || !outputFile) {
  console.error('usage: node make-zip.mjs <source-dir> <output.zip>');
  process.exit(1);
}

/** Collect files recursively, skipping junk and archives. */
function walk(dir, prefix = '') {
  const entries = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name.endsWith('.zip')) continue;
    const full = path.join(dir, name);
    const archivePath = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) entries.push(...walk(full, archivePath));
    else entries.push({ full, archivePath });
  }
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f);
  const day = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, day };
}

const files = walk(sourceDir);
const locals = [];
const centrals = [];
let offset = 0;
const now = dosDateTime(new Date());

for (const { full, archivePath } of files) {
  const data = readFileSync(full);
  const name = Buffer.from(archivePath, 'utf8');
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // signature
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 flag
  local.writeUInt16LE(0, 8); // stored
  local.writeUInt16LE(now.time, 10);
  local.writeUInt16LE(now.day, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); // compressed size
  local.writeUInt32LE(data.length, 22); // uncompressed size
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28); // extra length
  locals.push(local, name, data);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); // signature
  central.writeUInt16LE(20, 4); // version made by
  central.writeUInt16LE(20, 6); // version needed
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(now.time, 12);
  central.writeUInt16LE(now.day, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30); // extra
  central.writeUInt16LE(0, 32); // comment
  central.writeUInt16LE(0, 34); // disk
  central.writeUInt16LE(0, 36); // internal attrs
  central.writeUInt32LE(0, 38); // external attrs
  central.writeUInt32LE(offset, 42); // local header offset
  centrals.push(central, name);

  offset += local.length + name.length + data.length;
}

const centralBuffer = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(0, 4);
end.writeUInt16LE(0, 6);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuffer.length, 12);
end.writeUInt32LE(offset, 16);
end.writeUInt16LE(0, 20);

writeFileSync(outputFile, Buffer.concat([...locals, centralBuffer, end]));
console.log(`wrote ${outputFile} (${files.length} files, ${(statSync(outputFile).size / 1024).toFixed(1)} kB)`);
for (const { archivePath } of files) console.log('  ' + archivePath);
