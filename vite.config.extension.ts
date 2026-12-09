import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function copyExtensionAssets(): Plugin {
  return {
    name: 'copy-extension-manifest-and-assets',
    closeBundle() {
      const outDir = resolve(__dirname, 'dist-extension');
      mkdirSync(outDir, { recursive: true });
      copyFileSync(
        resolve(__dirname, 'extension/manifest.json'),
        resolve(outDir, 'manifest.json')
      );
      const assetsSrc = resolve(__dirname, 'public/assets');
      if (existsSync(assetsSrc)) {
        cpSync(assetsSrc, resolve(outDir, 'assets'), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), copyExtensionAssets()],
  publicDir: false,
  build: {
    outDir: 'dist-extension',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'extension/sidepanel.html'),
        background: resolve(__dirname, 'extension/background.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'background' || chunkInfo.name === 'content') {
            return `${chunkInfo.name}.js`;
          }
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
