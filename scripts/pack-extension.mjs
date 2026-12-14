/**
 * Zero-dependency cross-platform POSIX ZIP packager & security auditor
 * for the RapidFill Chrome/Edge MV3 extension.
 * Works identically on Windows, macOS, and Linux (Google VM).
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distExtDir = resolve(rootDir, 'dist-extension');
const manifestPath = resolve(distExtDir, 'manifest.json');

if (!existsSync(distExtDir) || !existsSync(manifestPath)) {
  console.error('❌ dist-extension/ not found. Run `pnpm build:ext` first.');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const version = manifest.version || '1.0.0';
const outZipPath = resolve(rootDir, 'public', `rapidfill-extension-v${version}.zip`);

// Collect all files recursively
function collectFiles(dir) {
  const results = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (st.isFile()) {
      results.push(full);
    }
  }
  return results;
}

const files = collectFiles(distExtDir).sort();

// 1. Security audit: zero API keys leaked into dist-extension/
const leakPatterns = [/sk-[a-z0-9]{16,}/i, /DEEPSEEK_API_KEY/];
for (const file of files) {
  if (!/\.(js|html|json|css)$/i.test(file)) continue;
  const txt = readFileSync(file, 'utf8');
  for (const pat of leakPatterns) {
    if (pat.test(txt)) {
      console.error(`❌ SECRET LEAK DETECTED in ${relative(rootDir, file)} matching ${pat}`);
      process.exit(1);
    }
  }
}

// 2. Standard CRC32 table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// 3. Write clean POSIX-slash ZIP archive
mkdirSync(dirname(outZipPath), { recursive: true });
const out = createWriteStream(outZipPath);

const centralDir = [];
let offset = 0;

for (const absPath of files) {
  const posixName = relative(distExtDir, absPath).split('\\').join('/');
  const nameBuf = Buffer.from(posixName, 'utf8');
  const raw = readFileSync(absPath);
  const compressed = deflateRawSync(raw, { level: 9 });
  const crc = crc32(raw);

  // Local file header (30 bytes + filename)
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4); // version needed
  localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt16LE(0, 10); // mod time
  localHeader.writeUInt16LE(0, 12); // mod date
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(raw.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);

  out.write(localHeader);
  out.write(nameBuf);
  out.write(compressed);

  // Central directory entry (46 bytes + filename)
  const cdHeader = Buffer.alloc(46);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(0x0314, 4); // Unix + v2.0
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(0x0800, 8);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt16LE(0, 12);
  cdHeader.writeUInt16LE(0, 14);
  cdHeader.writeUInt32LE(crc, 16);
  cdHeader.writeUInt32LE(compressed.length, 20);
  cdHeader.writeUInt32LE(raw.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt16LE(0, 30);
  cdHeader.writeUInt16LE(0, 32);
  cdHeader.writeUInt16LE(0, 34);
  cdHeader.writeUInt16LE(0, 36);
  cdHeader.writeUInt32LE(0, 38);
  cdHeader.writeUInt32LE(offset, 42);

  centralDir.push(Buffer.concat([cdHeader, nameBuf]));
  offset += localHeader.length + nameBuf.length + compressed.length;
}

const cdBuf = Buffer.concat(centralDir);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(files.length, 8);
eocd.writeUInt16LE(files.length, 10);
eocd.writeUInt32LE(cdBuf.length, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);

out.write(cdBuf);
out.write(eocd);

await new Promise((res, rej) => {
  out.on('finish', res);
  out.on('error', rej);
  out.end();
});

const zipSizeKb = (statSync(outZipPath).size / 1024).toFixed(1);
console.log(
  `✅ Packed ${files.length} POSIX files -> ${relative(rootDir, outZipPath)} (${zipSizeKb} KB) • 0 secret leaks`
);
