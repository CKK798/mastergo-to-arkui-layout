import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boardsOf, imageOf, projectBoard } from './board-selection.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const arg = (name, def = '') => {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};

const OUT_ROOT = path.resolve(arg('out', process.cwd()));
const RAW_DIR = path.join(OUT_ROOT, 'raw', 'pages');
const SRC_DIR = path.join(OUT_ROOT, 'assets', 'image-src');
const IMAGE_DIR = path.join(OUT_ROOT, 'assets', 'images');
const MANIFEST = path.join(IMAGE_DIR, 'manifest.json');
const CDN = arg('cdn', 'https://image-resource.mastergo.com');
const QUALITY = arg('quality', '92');
const CONCURRENCY = Number(arg('concurrency', '5'));

const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');

fs.mkdirSync(SRC_DIR, { recursive: true });
fs.mkdirSync(IMAGE_DIR, { recursive: true });

const refMap = new Map();
for (const f of fs.readdirSync(RAW_DIR).filter((x) => x.endsWith('.json'))) {
  const d = JSON.parse(fs.readFileSync(path.join(RAW_DIR, f), 'utf8'));
  for (const board of boardsOf(d)) {
    for (const layer of projectBoard(board).layers.values()) {
      const image = imageOf(layer.fills);
      if (!image) continue;
      const item = refMap.get(image.ref) || { ref: image.ref, displayW: 0, displayH: 0, uses: 0, pages: [] };
      item.uses++;
      item.displayW = Math.max(item.displayW, Number(layer.w) || 0);
      item.displayH = Math.max(item.displayH, Number(layer.h) || 0);
      if (!item.pages.includes(d.page.name)) item.pages.push(d.page.name);
      refMap.set(image.ref, item);
    }
  }
}

const items = [...refMap.values()].map((it) => {
  const ext = (it.ref.match(/\.([a-z0-9]+)$/i) || [, 'png'])[1].toLowerCase();
  const base = `${md5(it.ref).slice(0, 10)}.${ext}`;
  return { ...it, src: path.join(SRC_DIR, base), webp: `${md5(it.ref).slice(0, 10)}.webp`, ext };
});

const downloadOne = async (item, attempt = 1) => {
  if (fs.existsSync(item.src) && fs.statSync(item.src).size > 0) return true;
  try {
    const res = await fetch(`${CDN}/${item.ref}`, {
      headers: { Referer: 'https://mastergo.com/', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('EMPTY');
    fs.writeFileSync(item.src, buf);
    return true;
  } catch (e) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
      return downloadOne(item, attempt + 1);
    }
    item.error = e.message;
    return false;
  }
};

let cursor = 0;
let ok = 0;
const worker = async () => {
  while (cursor < items.length) {
    const idx = cursor++;
    if (await downloadOne(items[idx])) ok++;
  }
};
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

console.log(`DOWNLOAD ${ok}/${items.length}`);

const manifest = {
  generatedAt: new Date().toISOString(),
  cdn: CDN,
  quality: Number(QUALITY),
  images: items.map((it) => ({
    ref: it.ref,
    src: path.relative(OUT_ROOT, it.src).replace(/\\/g, '/'),
    webp: it.webp,
    displayW: Math.round(it.displayW),
    displayH: Math.round(it.displayH),
    uses: it.uses,
    pages: it.pages,
    srcBytes: fs.existsSync(it.src) ? fs.statSync(it.src).size : 0,
    error: it.error || undefined,
  })),
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2), 'utf8');

const convertPy = fs.existsSync(path.join(SCRIPT_DIR, 'convert-webp.py'))
  ? path.join(SCRIPT_DIR, 'convert-webp.py')
  : path.join(OUT_ROOT, 'tools', 'convert-webp.py');
const py = spawnSync(arg('python', 'python'), [convertPy, MANIFEST, IMAGE_DIR, QUALITY], { cwd: OUT_ROOT, stdio: 'inherit' });
if (py.status !== 0) {
  console.error('WEBP_CONVERT_FAILED');
  process.exit(1);
}

const final = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const stats = {
  images: final.images.length,
  webpFiles: final.images.filter((x) => !x.error).length,
  failed: final.images.filter((x) => x.error).length,
  lowRes: final.convert.lowRes.length,
  srcMB: (final.convert.totalSrcBytes / 1048576).toFixed(1),
  webpMB: (final.convert.totalWebpBytes / 1048576).toFixed(1),
};
console.log(JSON.stringify(stats, null, 2));
if (stats.failed && !process.argv.includes('--allow-missing')) process.exitCode = 1;
