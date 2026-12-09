import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = process.cwd();
const extSrcDir = path.join(rootDir, 'extension');
const outDir = path.join(rootDir, 'dist-extension');

/**
 * Generates crisp solid rounded-square FormBuddy mascot PNG icons (16/48/128px)
 * with zero native image library dependencies.
 */
function createMascotPng(size) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const rCorner = size * 0.28;
  const inRoundedRect = (x, y, rx, ry, rw, rh, rad) => {
    const cx = Math.max(rx + rad, Math.min(x, rx + rw - rad));
    const cy = Math.max(ry + rad, Math.min(y, ry + rh - rad));
    return (x - cx) ** 2 + (y - cy) ** 2 <= rad ** 2;
  };

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter byte
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      let r = 0, g = 0, b = 0, a = 0;

      // Outer indigo rounded shell (#4F46E5)
      if (inRoundedRect(x, y, size * 0.06, size * 0.1, size * 0.88, size * 0.84, rCorner)) {
        r = 79; g = 70; b = 229; a = 255;
      }
      // Inner soft face (#EEF2FF)
      if (inRoundedRect(x, y, size * 0.19, size * 0.23, size * 0.62, size * 0.58, size * 0.18)) {
        r = 238; g = 242; b = 255; a = 255;
      }
      // Amber spark top dot (#F59E0B)
      if ((x - size * 0.5) ** 2 + (y - size * 0.1) ** 2 <= (size * 0.085) ** 2) {
        r = 245; g = 158; b = 11; a = 255;
      }
      // Eyes (#1E1B4B)
      const eyeR = Math.max(1.2, size * 0.07);
      if (
        (x - size * 0.37) ** 2 + (y - size * 0.47) ** 2 <= eyeR ** 2 ||
        (x - size * 0.63) ** 2 + (y - size * 0.47) ** 2 <= eyeR ** 2
      ) {
        r = 30; g = 27; b = 75; a = 255;
      }
      // Gentle smile arc
      const dx = x - size * 0.5;
      const dy = y - size * 0.56;
      const dist = Math.hypot(dx, dy);
      if (dy > size * 0.03 && Math.abs(dist - size * 0.13) <= Math.max(0.9, size * 0.035) && Math.abs(dx) < size * 0.13) {
        r = 30; g = 27; b = 75; a = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function run() {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });

  // 1. Build React Side Panel HTML bundle via Vite
  await viteBuild({
    configFile: false,
    root: extSrcDir,
    publicDir: false,
    base: './',
    plugins: [react()],
    build: {
      outDir,
      emptyOutDir: false,
      rollupOptions: {
        input: {
          sidepanel: path.join(extSrcDir, 'sidepanel.html'),
        },
      },
    },
  });

  // 2. Build standalone IIFE content script (so chrome.scripting.executeScript runs cleanly in any webpage)
  await viteBuild({
    configFile: false,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      lib: {
        entry: path.join(extSrcDir, 'content.ts'),
        name: 'FormBuddyContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
    },
  });

  // 3. Build MV3 ES-module background service worker
  await viteBuild({
    configFile: false,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      lib: {
        entry: path.join(extSrcDir, 'background.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
    },
  });

  // 4. Copy manifest.json & write crisp PNG icons
  fs.copyFileSync(path.join(extSrcDir, 'manifest.json'), path.join(outDir, 'manifest.json'));
  for (const size of [16, 48, 128]) {
    fs.writeFileSync(path.join(outDir, 'icons', `icon${size}.png`), createMascotPng(size));
  }

  console.log('\n✅ FormBuddy Chrome Extension built cleanly to dist-extension/');
}

run().catch((err) => {
  console.error('❌ Extension build failed:', err);
  process.exit(1);
});
