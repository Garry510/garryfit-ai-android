/**
 * Copies the clean production web assets into ./www for Capacitor Android builds.
 * Zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'www');

const FILES = ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'version.json'];
const DIRS = ['js', 'icons'];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of FILES) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, file));
  }
}

for (const dir of DIRS) {
  const srcDir = path.join(root, dir);
  const dstDir = path.join(outDir, dir);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, dstDir, { recursive: true });
  }
}

console.log('Prepared ./www for Capacitor Android build.');
