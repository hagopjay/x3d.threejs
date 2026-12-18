import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 builds one self-contained HTML file (opens from disk, Node Zoo embedded).
// The default build is a normal multi-file site (GitHub Pages, any static host) with public/zoo served as files.
const SINGLE = process.env.SINGLE === '1';

function zooModule(): Plugin {
  const id = 'virtual:x3d-zoo';
  return {
    name: 'x3d-zoo',
    resolveId: (s) => (s === id ? '\0' + id : null),
    load(s) {
      if (s !== '\0' + id) return null;
      const dir = path.resolve(__dirname, 'public', 'zoo');
      if (!fs.existsSync(path.join(dir, 'index.json'))) return 'export default { index: { entries: [] }, files: {} };';
      const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
      const files: Record<string, string> = {};
      for (const e of index.entries) files[e.file] = fs.readFileSync(path.join(dir, e.file), 'utf8');
      return 'export default ' + JSON.stringify({ index, files }) + ';';
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), zooModule(), ...(SINGLE ? [viteSingleFile()] : [])],
  publicDir: SINGLE ? false : 'public',
  server: {
    host: '127.0.0.1',
    port: 5175,
  },
  build: {
    outDir: SINGLE ? 'dist-single' : 'dist',
    emptyOutDir: true,
    sourcemap: !SINGLE,
    assetsInlineLimit: SINGLE ? 100_000_000 : 4096,
    chunkSizeWarningLimit: 15_000,
  },
});
