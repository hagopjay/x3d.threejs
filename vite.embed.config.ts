import { defineConfig } from 'vite';

// npm run build:embed -> dist-embed/x3d-three.js: one ES module that defines <x3d-three> (engine, three.js and importers inlined).
export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    lib: { entry: 'src/embed/x3d-three.ts', formats: ['es'], fileName: () => 'x3d-three.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
    chunkSizeWarningLimit: 15_000,
    sourcemap: false,
  },
});
