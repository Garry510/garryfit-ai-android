/**
 * Prepares the optimized production web bundle into ./www for GitHub Pages Live-Sync
 * and Capacitor Android builds.
 *
 * - Keeps original source files readable.
 * - Safely minifies CSS, HTML, and JSON (zero external dependencies).
 * - In CI (GitHub Actions), esbuild further minifies ./www/js/*.js cleanly.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'www');

const FILES = ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'version.json'];
const DIRS = ['js', 'icons'];

function minifyCSS(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '') // strip block comments
    .replace(/\s+/g, ' ') // collapse whitespace
    .replace(/\s*([{}:;,>~])\s*/g, '$1') // tighten punctuation (note: avoids + and - so calc() stays safe!)
    .replace(/;}/g, '}') // drop trailing semicolons
    .trim();
}

function minifyHTML(html) {
  // Strip HTML comments (keep conditional comments just in case)
  return html
    .replace(/<!--(?!\[)[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/^\s+|\s+$/gm, '')
    .trim();
}

function minifyJSON(raw) {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw;
  }
}

let rawBytes = 0;
let outBytes = 0;

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of FILES) {
  const src = path.join(root, file);
  if (!fs.existsSync(src)) continue;
  const dst = path.join(outDir, file);
  const content = fs.readFileSync(src, 'utf8');
  rawBytes += Buffer.byteLength(content, 'utf8');

  let optimized = content;
  if (file.endsWith('.css')) optimized = minifyCSS(content);
  else if (file.endsWith('.html')) optimized = minifyHTML(content);
  else if (file.endsWith('.json') || file.endsWith('.webmanifest')) optimized = minifyJSON(content);

  fs.writeFileSync(dst, optimized, 'utf8');
  outBytes += Buffer.byteLength(optimized, 'utf8');
}

for (const dir of DIRS) {
  const srcDir = path.join(root, dir);
  const dstDir = path.join(outDir, dir);
  if (!fs.existsSync(srcDir)) continue;
  fs.mkdirSync(dstDir, { recursive: true });

  for (const entry of fs.readdirSync(srcDir)) {
    const srcPath = path.join(srcDir, entry);
    const dstPath = path.join(dstDir, entry);
    if (!fs.statSync(srcPath).isFile()) continue;

    const raw = fs.readFileSync(srcPath, 'utf8');
    rawBytes += Buffer.byteLength(raw, 'utf8');
    let optimized = raw;
    if (entry.endsWith('.svg')) {
      optimized = raw
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/>\s+</g, '><')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    fs.writeFileSync(dstPath, optimized, 'utf8');
    outBytes += Buffer.byteLength(optimized, 'utf8');
  }
}

const savedPct = rawBytes > 0 ? Math.round(((rawBytes - outBytes) / rawBytes) * 100) : 0;
console.log(
  `Prepared ./www: ${(rawBytes / 1024).toFixed(1)} KB -> ${(outBytes / 1024).toFixed(1)} KB (${savedPct}% smaller before JS minify)`
);
