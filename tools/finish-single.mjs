// Copies the single-file build to x3d-threejs.html at the repo root's dist-single/ and reports its size.
import fs from 'node:fs';
import path from 'node:path';
const dir = path.resolve(import.meta.dirname, '..', 'dist-single');
const src = path.join(dir, 'index.html');
const dst = path.join(dir, 'x3d-threejs.html');
fs.copyFileSync(src, dst);
console.log(`single file: ${path.relative(process.cwd(), dst)} (${(fs.statSync(dst).size / 1024 / 1024).toFixed(2)} MB)`);
