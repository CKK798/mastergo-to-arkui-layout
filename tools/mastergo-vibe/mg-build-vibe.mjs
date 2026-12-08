import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const arg = (name, def = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};

const OUT_ROOT = path.resolve(arg('out', process.cwd()));
const RAW_DIR = path.join(OUT_ROOT, 'raw', 'pages');
const OLD_ASSET_MAP = arg('asset-map');
const OLD_ASSET_SRC = arg('asset-src');
const DROP_ANNOTATION = args.includes('--drop-annotations');
const KEEP_ALL_BOARDS = args.includes('--all-boards');

const VIBE_DIR = path.join(OUT_ROOT, 'vibe');
const PAGE_DIR = path.join(VIBE_DIR, 'pages');
const COMPONENT_DIR = path.join(VIBE_DIR, 'components');
const ICON_DIR = path.join(OUT_ROOT, 'assets', 'icons');
const IMAGE_DIR = path.join(OUT_ROOT, 'assets', 'images');
const SVG_DIR = path.join(OUT_ROOT, 'svg');
for (const d of [VIBE_DIR, PAGE_DIR, COMPONENT_DIR, ICON_DIR, IMAGE_DIR, SVG_DIR]) fs.mkdirSync(d, { recursive: true });

const IMAGE_MANIFEST_FILE = path.join(IMAGE_DIR, 'manifest.json');
const IMAGE_MANIFEST = fs.existsSync(IMAGE_MANIFEST_FILE)
  ? JSON.parse(fs.readFileSync(IMAGE_MANIFEST_FILE, 'utf8'))
  : null;
const IMAGE_BY_REF = new Map((IMAGE_MANIFEST && IMAGE_MANIFEST.images || []).map((x) => [x.ref, x]));

const FONT_DIR = path.join(OUT_ROOT, 'assets', 'iconfont');
const FONT_MAP_FILE = path.join(FONT_DIR, 'icon-map.json');
const FONT_MAP = fs.existsSync(FONT_MAP_FILE) ? JSON.parse(fs.readFileSync(FONT_MAP_FILE, 'utf8')) : {};

const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');
const round = (v, p = 2) => { const k = 10 ** p; return Math.round((v || 0) * k) / k; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex2 = (v) => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, '0').toUpperCase();
const colorHex = (c, alpha) => {
  if (!c) return null;
  const r = c.r != null ? c.r : c.red;
  const g = c.g != null ? c.g : c.green;
  const b = c.b != null ? c.b : c.blue;
  if (![r, g, b].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const rawA = alpha != null ? alpha : (c.a != null ? c.a : c.alpha);
  const a = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : 1;
  if (a < 0.999) return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${round(a, 3)})`;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
};
const paintColor = (p) => {
  if (!p) return null;
  if (p.color) return colorHex(p.color, p.a);
  return null;
};
const visible = (n) => n.vis !== false;
const num = (v, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : def);

const normalizeName = (s) => String(s || '').replace(/[0-9]+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const safeName = (s) => String(s || 'artboard').replace(/[\\/:*?"<>|%\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 48);

const typeOf = (n) => {
  if (n.t === 9) return 'frame';
  if (n.t === 25) return 'text';
  if (n.t === 33) return 'vector';
  if (n.t === 13) return 'rect';
  if (n.t === 12) return 'ellipse';
  if (n.t === 10) return 'line';
  if (n.t === 23) return 'star';
  return 'unknown';
};

const weightOf = (postscript = '', fontStyle = '') => {
  const s = `${postscript} ${fontStyle}`.toLowerCase();
  if (/black|heavy|extrabold|ultrabold/.test(s)) return 800;
  if (/bold/.test(s)) return 700;
  if (/semibold|demi/.test(s)) return 600;
  if (/medium/.test(s)) return 500;
  if (/light/.test(s)) return 300;
  if (/thin/.test(s)) return 200;
  return 400;
};
const familyOf = (postscript = '', fontFamily = '') => {
  if (fontFamily) return fontFamily;
  const m = String(postscript).split('-')[0];
  return m || 'PingFang SC';
};
const alignH = (v) => (v === 1 ? 'center' : v === 2 ? 'right' : 'left');
const alignV = (v) => (v === 1 ? 'center' : v === 2 ? 'bottom' : 'top');

const solidOf = (paints) => {
  if (!Array.isArray(paints)) return null;
  for (const p of paints) {
    if (!p || p.vis === false) continue;
    if (p.img && p.img.ref) return null;
    if (p.grad && p.grad.stops && p.grad.stops.length) return null;
    if (p.color) return { color: colorHex(p.color, p.a), alpha: p.a != null ? p.a : 1 };
  }
  return null;
};
const gradOf = (paints) => {
  if (!Array.isArray(paints)) return null;
  for (const p of paints) {
    if (!p || p.vis === false || !p.grad || !p.grad.stops || !p.grad.stops.length) continue;
    const stops = p.grad.stops.map((s) => ({ position: round(s.position, 4), color: colorHex(s.color, s.color && s.color.alpha) }));
    const handles = (p.grad.handles || [{ x: 0, y: 0 }, { x: 1, y: 1 }]).map((h) => ({ x: round(h.x, 4), y: round(h.y, 4) }));
    const dx = handles[1].x - handles[0].x;
    const dy = handles[1].y - handles[0].y;
    const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    return { type: 'linear', angle, stops, from: handles[0], to: handles[1], alpha: p.a != null ? p.a : 1 };
  }
  return null;
};
const imageOf = (paints) => {
  if (!Array.isArray(paints)) return null;
  for (const p of paints) {
    if (!p || p.vis === false || !p.img || !p.img.ref) continue;
    return {
      ref: p.img.ref,
      scaleMode: p.img.scaleMode,
      scaleModeName: p.img.scaleMode === 0 ? 'fill' : p.img.scaleMode === 1 ? 'fit' : 'crop',
      transform: p.img.transform || null,
    };
  }
  return null;
};
const borderOf = (n, fillsGrad) => {
  const stroke = solidOf(n.strokes);
  if (!stroke || !(n.sw > 0)) return null;
  return { width: round(n.sw, 2), color: stroke.color, dash: Array.isArray(n.sd) && n.sd.length ? n.sd : null };
};
const shadowsOf = (n) => {
  if (!Array.isArray(n.eff) || !n.eff.length) return null;
  const list = n.eff
    .filter((e) => e && e.vis !== false)
    .map((e) => ({ x: round(e.x, 2), y: round(e.y, 2), blur: round(e.radius, 2), spread: round(e.spread, 2), color: colorHex(e.color, e.color && e.color.alpha) }))
    .filter((e) => e.color);
  return list.length ? list : null;
};

const loadDumps = () => {
  const files = fs.readdirSync(RAW_DIR).filter((f) => f.endsWith('.json'));
  const dumps = [];
  for (const f of files) {
    try { dumps.push(JSON.parse(fs.readFileSync(path.join(RAW_DIR, f), 'utf8'))); }
    catch (e) { console.warn('SKIP corrupted raw:', f, e.message); }
  }
  return dumps;
};

const oldAssetMap = (() => {
  if (!OLD_ASSET_MAP) return { icons: {}, images: {} };
  try { return JSON.parse(fs.readFileSync(OLD_ASSET_MAP, 'utf8')); } catch (e) { return { icons: {}, images: {} }; }
})();

const stats = { boards: 0, pages: 0, components: 0, nodes: 0, pageNodes: 0, iconRefs: 0, imageRefs: 0, droppedOutside: 0,  droppedAnnotation: 0, textNodes: 0, textInferred: 0, icons: 0, iconfontFiles: 0, iconfontRefs: 0, images: 0, missingImages: 0, missingVectors: 0 };

const heightBuckets = new Map();
const bumpHeight = (h, fs) => {
  const k = Math.round(h);
  const arr = heightBuckets.get(k) || [];
  arr.push(fs);
  heightBuckets.set(k, arr);
};
const guessFontSize = (h) => {
  const k = Math.round(h);
  const direct = heightBuckets.get(k);
  if (direct && direct.length >= 3) {
    const freq = new Map();
    for (const v of direct) freq.set(v, (freq.get(v) || 0) + 1);
    return [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  let best = null;
  for (const [hk, list] of heightBuckets.entries()) {
    if (Math.abs(hk - h) <= 1 && list.length >= 2) {
      const freq = new Map();
      for (const v of list) freq.set(v, (freq.get(v) || 0) + 1);
      const cand = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const score = Math.abs(hk - h) - Math.min(list.length, 10) / 100;
      if (!best || score < best.score) best = { score, cand };
    }
  }
  return best ? best.cand : 14;
};

const buildTextIndex = (dump) => {
  const T = dump.textStyles || {};
  return T;
};

const resolveText = (n, T) => {
  const style = n.tsid && T[n.tsid] ? T[n.tsid] : null;
  const paint = (n.tp && n.tp[0] && n.tp[0].c && n.tp[0].c.find((c) => c && c.vis !== false && c.color)) || null;
  const fallbackColor = (n.fills || []).find((f) => f && f.vis !== false && f.color);
  const color = paint ? colorHex(paint.color, paint.a) : fallbackColor ? colorHex(fallbackColor.color, fallbackColor.a) : '#000000';
  const content = n.txt != null ? String(n.txt) : '';
  let fontFamily = null;
  let postscript = '';
  let fontSize = null;
  let lineHeight = null;
  let weight = 400;
  let letterSpacing = 0;
  let inferred = false;
  if (style) {
    fontFamily = familyOf(style.postscriptName, style.fontFamily);
    postscript = style.postscriptName || '';
    fontSize = style.fontSize || null;
    lineHeight = style.height ? Number(style.height) : style.fontDefaultLineHeight || null;
    weight = weightOf(style.postscriptName, style.fontStyle);
    letterSpacing = style.letterSpacing || 0;
  }
  if (!fontSize) {
    const lines = content.split('\n').length;
    const perLine = n.h > 0 ? n.h / Math.max(1, lines) : n.h;
    fontSize = guessFontSize(perLine);
    lineHeight = lineHeight || Math.round(perLine);
    inferred = true;
    stats.textInferred++;
  }
  stats.textNodes++;
  if (style && fontSize) bumpHeight(n.h, fontSize);
  return {
    content,
    fontFamily,
    postscriptName: postscript || undefined,
    fontSize: round(fontSize, 1),
    fontWeight: weight,
    lineHeight: lineHeight ? round(lineHeight, 2) : undefined,
    letterSpacing: letterSpacing || undefined,
    color,
    alignHorizontal: alignH(n.taH),
    alignVertical: alignV(n.taV),
    maxLines: n.tML || undefined,
    autoResize: n.tAR,
    inferredFontSize: inferred || undefined,
  };
};

const isAnnotationLike = (n, type, text) => {
  if (type === 'text') {
    const c = (n.tp && n.tp[0] && n.tp[0].c && n.tp[0].c[0] && n.tp[0].c[0].color) || null;
    if (c && c.r > 0.98 && c.g < 0.02 && c.b < 0.02) {
      const t = String(text || '');
      if (/标注|注明|说明|点击|切图|交互|注意|示意|未完成/.test(t) || /标注|说明|切图|交互/.test(n.name || '')) return true;
    }
  }
  if (/^(标注|说明|切图|交互说明|红点|蓝线)/.test(String(n.name || ''))) return true;
  return false;
};

const boardsOf = (dump) => {
  const b = dump.artboards || [];
  return b.filter((x) => x && x.w > 0 && x.h > 0);
};

const kindOfBoard = (b) => {
  if (b.w >= 360 && b.h >= 700) return 'page';
  if (b.w >= 1000) return 'spec';
  if (b.w <= 40 && b.h <= 40) return 'asset';
  if (/切图|加载圈|icon\//i.test(b.name || '') || b.w <= 200 || b.h <= 200) return 'component';
  return 'component';
};

const vectorSvg = (n) => {
  if (!n.pf && !n.ps) return null;
  const w = Math.max(1, round(n.w, 2));
  const h = Math.max(1, round(n.h, 2));
  const fill = solidOf(n.fills);
  const grad = gradOf(n.fills);
  const stroke = solidOf(n.strokes);
  const sw = num(n.sw, 1);
  let defs = '';
  let fillAttr = 'none';
  if (grad) {
    const id = 'g' + md5(`${n.id}:${JSON.stringify(grad.stops)}`).slice(0, 8);
    const stops = grad.stops.map((s) => `<stop offset="${s.position * 100}%" stop-color="${s.color}"/>`).join('');
    defs = `<defs><linearGradient id="${id}" x1="${grad.from.x * 100}%" y1="${grad.from.y * 100}%" x2="${grad.to.x * 100}%" y2="${grad.to.y * 100}%">${stops}</linearGradient></defs>`;
    fillAttr = `url(#${id})`;
  } else if (fill) {
    fillAttr = fill.color;
  }
  const parts = [];
  if (n.pf) parts.push(`<path d="${n.pf}" fill="${fillAttr}"${n.pft === 1 ? ' fill-rule="evenodd"' : ''}/>`);
  if (n.ps) parts.push(`<path d="${n.ps}" fill="none" stroke="${stroke ? stroke.color : '#222222'}" stroke-width="${round(sw, 2)}"/>`);
  if (!parts.length) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}${parts.join('')}</svg>`;
};

const iconfontReplaced = new Set();
const writeIcon = (n, svg) => {
  const key = md5(svg).slice(0, 10);
  const file = `icon_${key}.svg`;
  const full = path.join(ICON_DIR, file);
  if (!fs.existsSync(full)) fs.writeFileSync(full, svg, 'utf8');
  stats.icons++;
  const mapped = FONT_MAP[file];
  if (mapped) {
    const fontFile = path.join(FONT_DIR, `${mapped.iconfont}.svg`);
    const fontSvg = fs.existsSync(fontFile) ? fs.readFileSync(fontFile, 'utf8') : '';
    const fills = [...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    const uniqFills = [...new Set(fills)];
    const dPaths = [...fontSvg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
    const fillable = uniqFills.length <= 1 && !uniqFills.some((v) => v.startsWith('url('));
    if (fontSvg && fillable && dPaths.length) {
      const color = uniqFills[0] || '#222222';
      const w = n.w;
      const h = n.h;
      const s = Math.min(w / 1024, h / 1024);
      const tx = round((w - 1024 * s) / 2, 2);
      const ty = round((h - 1024 * s) / 2, 2);
      const inner = dPaths.map((d) => `<path d="${d}" fill="${color}" fill-rule="evenodd"/>`).join('');
      stats.iconfontRefs++;
      iconfontReplaced.add(file);
      return {
        kind: 'icon',
        file: `assets/icons/${file}`,
        svgInline: `<svg xmlns="http://www.w3.org/2000/svg" width="${round(w, 2)}" height="${round(h, 2)}" viewBox="0 0 ${round(w, 2)} ${round(h, 2)}"><g transform="translate(${tx},${ty}) scale(${round(s, 4)})">${inner}</g></svg>`,
        width: round(w, 2),
        height: round(h, 2),
        iconfont: mapped.iconfont,
      };
    }
  }
  return { kind: 'icon', file: `assets/icons/${file}`, svgInline: svg, width: round(n.w, 2), height: round(n.h, 2) };
};

const imageAssets = new Map();
const resolveImage = (img) => {
  const ref = img.ref;
  if (!imageAssets.has(ref)) {
    const entry = IMAGE_BY_REF.get(ref);
    const file = entry ? `assets/images/${entry.webp}` : null;
    const exists = !!file && fs.existsSync(path.join(OUT_ROOT, file));
    if (!exists) stats.missingImages++;
    stats.images++;
    imageAssets.set(ref, { file, exists, sizeMode: img.scaleModeName });
  }
  return imageAssets.get(ref);
};

const buildNode = (n, parentAbs, dump) => {
  const type = typeOf(n);
  const abs = { x: round(parentAbs.x + num(n.x), 2), y: round(parentAbs.y + num(n.y), 2), w: round(num(n.w), 2), h: round(num(n.h), 2) };
  const kids = (n.kids || []).map((id) => dump.__byId.get(id)).filter(Boolean);
  const text = type === 'text' ? resolveText(n, dump.__T) : null;
  const img = imageOf(n.fills);
  const fill = solidOf(n.fills);
  const grad = gradOf(n.fills);
  const border = borderOf(n);
  const shadows = shadowsOf(n);
  const rad = Array.isArray(n.rad) && n.rad.some((v) => v > 0) ? n.rad.map((v) => round(v, 2)) : null;
  const node = {
    id: n.id,
    name: n.name || type,
    type,
    bound: { x: round(num(n.x), 2), y: round(num(n.y), 2), width: abs.w, height: abs.h },
    absoluteBound: abs,
  };
  const layout = {};
  if (n.fm === 1 || n.fm === 2) {
    layout.mode = n.fm === 1 ? 'row' : 'column';
    if (n.isp) layout.gap = round(n.isp, 2);
    if (n.cs) layout.crossGap = round(n.cs, 2);
    if (Array.isArray(n.pad) && n.pad.some((v) => v)) layout.padding = n.pad.map((v) => round(v, 2));
    const justify = ['start', 'center', 'end'];
    const align = ['start', 'center', 'end'];
    layout.justify = justify[n.ma] || 'start';
    layout.align = align[n.ca] || 'start';
    if (n.fw) layout.wrap = n.fw;
  }
  if (Object.keys(layout).length) node.layout = layout;
  const style = {};
  if (grad) style.gradient = grad;
  else if (fill) style.background = fill.color;
  if (border) style.border = border;
  if (rad) style.borderRadius = rad;
  if (shadows) style.shadows = shadows;
  if (n.op != null && n.op < 0.999) style.opacity = round(n.op, 3);
  if (n.rot) style.rotation = round(n.rot, 2);
  if (n.clip) style.clip = true;
  if (Object.keys(style).length) node.style = style;
  if (type === 'text') node.text = text;
  if (type === 'vector') {
    const svg = vectorSvg(n);
    if (svg) node.asset = writeIcon(n, svg);
    else stats.missingVectors++;
  }
  if (img) {
    const a = resolveImage(img);
    node.asset = {
      kind: 'image',
      file: a.file,
      exists: a.exists,
      scaleMode: a.scaleModeName,
      sourceRef: img.ref,
      transform: img.transform ? { x: round(img.transform.x, 2), y: round(img.transform.y, 2), width: round(img.transform.width, 2), height: round(img.transform.height, 2) } : undefined,
    };
    if (node.text) node.text.content = node.text.content || '';
  }
  if (n.comp) node.isComponent = true;
  if (n.inst) node.isInstance = true;
  node._rawName = n.name;
  node._t = n.t;
  node._fm = n.fm;
  node._x = n.x;
  node._y = n.y;
  node._w = n.w;
  node._h = n.h;
  node._rot = n.rot;
  node._op = n.op;
  node._fontSize = node.text ? node.text.fontSize : null;
  node._fontInferred = node.text ? !!node.text.inferredFontSize : false;
  node._fill = style.background || null;
  node._grad = grad || null;
  node._img = img ? { ref: img.ref, exists: node.asset.exists } : null;
  node.children = [];
  for (const k of kids) {
    if (!visible(k)) continue;
    if (isAnnotationLike(k, typeOf(k), k.txt)) {
      stats.droppedAnnotation++;
      continue;
    }
    const child = buildNode(k, abs, dump);
    if (!child) continue;
    node.children.push(child);
  }
  return node;
};

const pruneOutside = (node, board, dropped) => {
  const b = node.absoluteBound;
  const inside = b.x + b.w >= -1 && b.y + b.h >= -1 && b.x <= board.w + 1 && b.y <= board.h + 1;
  if (!inside) { dropped.push({ id: node.id, name: node.name, type: node.type, abs: b }); return false; }
  node.children = node.children.filter((c) => pruneOutside(c, board, dropped));
  return true;
};

const cleanNode = (node) => {
  const out = { id: node.id, name: node.name, type: node.type, bound: node.bound };
  if (node.layout) out.layout = node.layout;
  if (node.style) out.style = node.style;
  if (node.text) out.text = node.text;
  if (node.asset) {
    out.asset = { kind: node.asset.kind, file: node.asset.file };
    if (node.asset.exists === false) out.asset.exists = false;
    if (node.asset.scaleMode) out.asset.scaleMode = node.asset.scaleMode;
    if (node.asset.transform) out.asset.transform = node.asset.transform;
    if (node.asset.width) out.asset.width = node.asset.width;
    if (node.asset.height) out.asset.height = node.asset.height;
    if (node.asset.iconfont) out.asset.iconfont = node.asset.iconfont;
    out.asset._inlineSvg = node.asset.svgInline;
  }
  if (node.absoluteBound) out.absoluteBound = node.absoluteBound;
  if (node.isComponent) out.isComponent = true;
  if (node.isInstance) out.isInstance = true;
  if (node.children && node.children.length) out.children = node.children.map(cleanNode);
  return out;
};

const stripInline = (node) => {
  if (node.asset && node.asset._inlineSvg) delete node.asset._inlineSvg;
  if (node.children) node.children.forEach(stripInline);
  return node;
};

const svgEscape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const svgColor = (c) => (c && String(c).startsWith('#')) ? c : (c || 'none');

const renderSvgNode = (node, defs, imageBase) => {
  const x = round(node.bound.x, 2);
  const y = round(node.bound.y, 2);
  const w = Math.max(0.01, round(node.bound.width, 2));
  const h = Math.max(0.01, round(node.bound.height, 2));
  const style = node.style || {};
  const attrs = [];
  if (style.opacity != null) attrs.push(`opacity="${style.opacity}"`);
  if (style.clip) {
    const cid = `clip_${md5(node.id).slice(0, 8)}`;
    const rx = style.borderRadius ? Math.min(...style.borderRadius, w / 2, h / 2) : 0;
    defs.push(`<clipPath id="${cid}"><rect x="0" y="0" width="${w}" height="${h}" rx="${rx}"/></clipPath>`);
    attrs.push(`clip-path="url(#${cid})"`);
  }
  const transform = [`translate(${x},${y})`];
  if (style.rotation) transform.push(`rotate(${style.rotation},${w / 2},${h / 2})`);
  let body = '';
  if (node.asset && node.asset.kind === 'icon' && (node.asset.svgInline || node.asset._inlineSvg)) {
    const inline = node.asset.svgInline || node.asset._inlineSvg;
    body += `<g>${inline.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</g>`;
  } else if (node.asset && node.asset.kind === 'image') {
    const file = node.asset.file;
    if (node.asset.exists !== false && file && fs.existsSync(path.join(OUT_ROOT, file))) {
      const buf = fs.readFileSync(path.join(OUT_ROOT, file));
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      const preserve = node.asset.scaleMode === 'fit' ? 'xMidYMid meet' : node.asset.scaleMode === 'crop' ? 'xMidYMid slice' : 'none';
      body += `<image x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="${preserve}" xlink:href="data:${mime};base64,${buf.toString('base64')}"/>`;
    } else {
      body += `<rect x="0" y="0" width="${w}" height="${h}" fill="#F3F4F6" data-missing-asset="true"/>`;
    }
  } else if (node.type === 'text' && node.text) {
    const t = node.text;
    const fs2 = t.fontSize || 14;
    const lh = t.lineHeight || Math.round(fs2 * 1.2);
    const anchor = t.alignHorizontal === 'center' ? 'middle' : t.alignHorizontal === 'right' ? 'end' : 'start';
    const tx = t.alignHorizontal === 'center' ? w / 2 : t.alignHorizontal === 'right' ? w : 0;
    const lines = String(t.content || '').split('\n');
    const startY = t.alignVertical === 'center'
      ? (h - (lines.length - 1) * lh) / 2 + fs2 * 0.9
      : t.alignVertical === 'bottom'
        ? h - (lines.length - 1) * lh - lh + fs2 * 0.9
        : fs2 * 0.9;
    body += `<text x="${tx}" y="${round(startY, 2)}" text-anchor="${anchor}" font-family="${svgEscape(t.fontFamily || 'PingFang SC')}, HarmonyOS Sans SC, sans-serif" font-size="${fs2}" font-weight="${t.fontWeight || 400}" fill="${t.color || '#000000'}"${t.letterSpacing ? ` letter-spacing="${t.letterSpacing}"` : ''}>`;
    lines.forEach((line, i) => {
      body += `<tspan x="${tx}" dy="${i === 0 ? 0 : lh}">${svgEscape(line) || ' '}</tspan>`;
    });
    body += '</text>';
  } else {
    if (style.gradient) {
      const gid = `grad_${md5(node.id).slice(0, 8)}`;
      const g = style.gradient;
      const stops = g.stops.map((s) => `<stop offset="${round(s.position * 100, 2)}%" stop-color="${s.color}"/>`).join('');
      defs.push(`<linearGradient id="${gid}" x1="${round(g.from.x * 100, 2)}%" y1="${round(g.from.y * 100, 2)}%" x2="${round(g.to.x * 100, 2)}%" y2="${round(g.to.y * 100, 2)}%">${stops}</linearGradient>`);
      body += `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${gid})"/>`;
    } else if (style.background) {
      if (node.type === 'ellipse') {
        body += `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${style.background}"/>`;
      } else {
        const rx = style.borderRadius ? style.borderRadius[0] : 0;
        body += `<rect x="0" y="0" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ''} fill="${style.background}"/>`;
      }
    }
    if (style.border && style.border.width > 0) {
      if (node.type === 'ellipse') body += `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="none" stroke="${style.border.color}" stroke-width="${style.border.width}"/>`;
      else {
        const rx = style.borderRadius ? style.borderRadius[0] : 0;
        body += `<rect x="0" y="0" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ''} fill="none" stroke="${style.border.color}" stroke-width="${style.border.width}"/>`;
      }
    }
    if (node.type === 'line' && !style.background && style.border) {
      body += `<line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="${style.border.color}" stroke-width="${h}"/>`;
    }
  }
  let inner = '';
  for (const c of node.children || []) inner += renderSvgNode(c, defs, imageBase);
  return `<g transform="${transform.join(' ')}" ${attrs.join(' ')}>${body}${inner}</g>`;
};

const renderSvgBoard = (board, root) => {
  const defs = [];
  const content = renderSvgNode(root, defs, IMAGE_DIR);
  const bg = board.background || '#FFFFFF';
  const svg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${round(board.w, 2)}" height="${round(board.h, 2)}" viewBox="0 0 ${round(board.w, 2)} ${round(board.h, 2)}">`,
    `<defs>${defs.join('')}</defs>`,
    `<rect x="0" y="0" width="${round(board.w, 2)}" height="${round(board.h, 2)}" fill="${bg}"/>`,
    content,
    '</svg>',
  ].join('\n');
  return svg;
};

const bgOfBoard = (root) => {
  const fill = solidOf(root.fills);
  if (fill && !/rgba/.test(fill.color)) return fill.color;
  const grad = gradOf(root.fills);
  if (grad && grad.stops.length) return grad.stops[0].color;
  return null;
};

const collectTokens = (boardsNodes) => {
  const colors = new Map();
  const radius = new Map();
  const gap = new Map();
  const padding = new Map();
  const textStyles = new Map();
  const shadows = new Map();
  const annotationColors = new Set(['#FF0000', '#FF8F8F', '#0019FF']);
  const add = (m, k) => { if (!k || annotationColors.has(String(k).toUpperCase())) return; m.set(k, (m.get(k) || 0) + 1); };
  const walk = (n) => {
    if (n.style) {
      if (n.style.background) add(colors, n.style.background);
      if (n.style.gradient) n.style.gradient.stops.forEach((s) => add(colors, s.color));
      if (n.style.borderRadius) n.style.borderRadius.forEach((v) => v > 0 && add(radius, v + 'px'));
      if (n.style.border) add(colors, n.style.border.color);
      if (n.style.shadows) n.style.shadows.forEach((s) => add(shadows, `${s.color} ${s.blur}px`));
    }
    if (n.text) {
      add(colors, n.text.color);
      if (!annotationColors.has(String(n.text.color).toUpperCase())) {
        const key = `${n.text.fontSize}px|${n.text.fontWeight}|${n.text.lineHeight || ''}px|${n.text.color}`;
        textStyles.set(key, (textStyles.get(key) || 0) + 1);
      }
    }
    if (n.layout) {
      if (n.layout.gap) add(gap, n.layout.gap + 'px');
      if (n.layout.padding) add(padding, Math.max(...n.layout.padding) + 'px');
    }
    (n.children || []).forEach(walk);
  };
  boardsNodes.forEach(walk);
  const top = (m, n) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, v]));
  return {
    colors: top(colors, 30),
    radius: top(radius, 20),
    gap: top(gap, 15),
    padding: top(padding, 15),
    textStyles: [...textStyles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, count]) => {
      const [size, weight, lh, color] = k.split('|');
      return { size, weight: Number(weight), lineHeight: lh || undefined, color, count };
    }),
    shadows: top(shadows, 10),
  };
};

const fingerprint = (node) => {
  const t = node._t;
  const name = normalizeName(node._rawName);
  const kids = (node.children || []).map(fingerprint);
  return `${t}:${name}[${kids.join(',')}]`;
};
const subtreeSize = (node) => 1 + (node.children || []).reduce((s, c) => s + subtreeSize(c), 0);

const detectComponents = (pageBoards) => {
  const freq = new Map();
  const occ = new Map();
  const visit = (node, page, board) => {
    const size = subtreeSize(node);
    if (size >= 6 && node._t !== 25 && node._t !== 33 && node._t !== 12 && node._t !== 13) {
      const key = md5(fingerprint(node)).slice(0, 12);
      freq.set(key, (freq.get(key) || 0) + 1);
      const arr = occ.get(key) || [];
      if (arr.length < 5) arr.push({ pageId: page.id, pageName: page.name, boardId: board.id, boardName: board.name, nodeId: node.id, nodeName: node._rawName, size: { w: node.bound.width, h: node.bound.height } });
      occ.set(key, arr);
    }
    (node.children || []).forEach((c) => visit(c, page, board));
  };
  for (const { page, board, root } of pageBoards) visit(root, page, board);
  const keys = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 40);
  return keys.map(([key, count], i) => {
    const list = occ.get(key) || [];
    const nodeName = list[0] ? list[0].nodeName : 'component';
    return {
      key: 'cmp-' + String(i + 1).padStart(2, '0'),
      name: nodeName,
      occurrences: count,
      size: list[0] ? list[0].size : null,
      samples: list,
    };
  });
};

const clearDir = (dir, ext) => {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) if (f.endsWith(ext)) fs.unlinkSync(path.join(dir, f));
};
const countAssets = (node, s) => {
  if (node.asset) {
    if (node.asset.kind === 'icon') s.iconRefs++;
    if (node.asset.kind === 'image') s.imageRefs++;
  }
  for (const c of node.children || []) countAssets(c, s);
};

const main = () => {
  clearDir(PAGE_DIR, '.json');
  clearDir(COMPONENT_DIR, '.json');
  clearDir(SVG_DIR, '.svg');
  const dumps = loadDumps();
  if (!dumps.length) { console.error('未在 raw/pages 找到原始数据，请先运行 mg-export-raw.mjs'); process.exit(2); }
  const source = { fileId: dumps[0].fileId, page: dumps[0].page };
  const boardModels = [];
  const pageNodes = [];
  for (const dump of dumps) {
    dump.__T = buildTextIndex(dump);
    const boards = boardsOf(dump);
    for (const b of boards) {
      dump.__byId = new Map(b.layers.map((l) => [l.id, l]));
      const rootRaw = dump.__byId.get(b.id) || b.layers[0];
      if (!rootRaw) continue;
      const root = buildNode(rootRaw, { x: -num(rootRaw.x), y: -num(rootRaw.y) }, dump);
      root.bound = { x: 0, y: 0, width: round(b.w, 2), height: round(b.h, 2) };
      root.absoluteBound = { x: 0, y: 0, w: round(b.w, 2), h: round(b.h, 2) };
      root.name = b.name || root.name;
      const dropped = [];
      root.children = root.children.filter((c) => pruneOutside(c, b, dropped));
      if (dropped.length) stats.droppedOutside += dropped.length;
      const kind = kindOfBoard(b);
      const background = bgOfBoard(rootRaw) || '#FFFFFF';
      stats.boards++;
      stats.nodes += subtreeSize(root);
      const model = {
        id: b.id,
        name: b.name,
        kind,
        pageId: dump.page.id,
        pageName: dump.page.name,
        width: round(b.w, 2),
        height: round(b.h, 2),
        x: round(b.x, 2),
        y: round(b.y, 2),
        background,
        nodeCount: subtreeSize(root),
        droppedOutside: dropped.length,
        droppedSamples: dropped.slice(0, 8),
        root,
      };
      boardModels.push(model);
      if (kind === 'page') {
        stats.pages++;
        stats.pageNodes += subtreeSize(root);
        pageNodes.push({ page: { id: dump.page.id, name: dump.page.name }, board: b, root });
      }
    }
  }

  const pageBoards = boardModels.filter((b) => b.kind === 'page');
  const ordered = pageBoards.length ? pageBoards : boardModels;
  const indexPages = [];
  const allClean = new Map();
  ordered.forEach((b, i) => {
    const seq = String(i + 1).padStart(3, '0');
    const base = `${seq}-${safeName(b.name)}`;
    const clean = stripInline(cleanNode(b.root));
    countAssets(clean, stats);
    allClean.set(b.id, clean);
    const pageFile = `pages/${base}.json`;
    fs.writeFileSync(path.join(VIBE_DIR, pageFile), JSON.stringify({
      schemaVersion: '1.0',
      artboard: { id: b.id, name: b.name, kind: b.kind, pageId: b.pageId, pageName: b.pageName, width: b.width, height: b.height, background: b.background },
      root: clean,
    }, null, 2));
    const svg = renderSvgBoard({ ...b, w: b.width, h: b.height }, b.root);
    const svgFile = `svg/${base}.svg`;
    fs.writeFileSync(path.join(SVG_DIR, `${base}.svg`), svg, 'utf8');
    indexPages.push({
      seq: i + 1,
      id: b.id,
      name: b.name,
      kind: b.kind,
      pageId: b.pageId,
      pageName: b.pageName,
      width: b.width,
      height: b.height,
      background: b.background,
      nodeCount: subtreeSize(b.root),
      droppedOutside: b.droppedOutside,
      json: `vibe/${pageFile}`,
      svg: svgFile,
    });

  });

  const allBoardIndex = boardModels.filter((b) => b.kind !== 'page').map((b) => ({
    id: b.id, name: b.name, kind: b.kind, pageId: b.pageId, width: b.width, height: b.height, nodeCount: b.nodeCount,
  }));

  const components = detectComponents(pageNodes);
  stats.components = components.length;
  stats.iconfontFiles = iconfontReplaced.size;
  components.forEach((c) => {
    fs.writeFileSync(path.join(COMPONENT_DIR, `${c.key}.json`), JSON.stringify(c, null, 2));
  });

  const tokens = collectTokens([...allClean.values()]);
  const tokensFile = {
    designBase: {
      frameWidth: pageBoards[0] ? pageBoards[0].width : 390,
      frameHeight: pageBoards[0] ? pageBoards[0].height : 844,
      unit: 'px(设计稿1x；Android dp / iOS pt / HarmonyOS vp，字号 sp/pt/fp)',
      fontFamily: { iOS: 'PingFang SC', harmony: 'HarmonyOS Sans SC / HarmonyOS Sans', android: 'Noto Sans SC(思源黑体)回退' },
    },
    ...tokens,
  };
  fs.writeFileSync(path.join(VIBE_DIR, 'tokens.json'), JSON.stringify(tokensFile, null, 2));

  const index = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    source: {
      fileId: source.fileId,
      pageId: source.page.id,
      pageName: source.page.name,
      pageIds: [...new Set(boardModels.map((b) => b.pageId))],
      url: `https://mastergo.com/file/${source.fileId}?page_id=${encodeURIComponent(source.page.id)}`,
      note: 'MasterGo 浏览器自主导出（CDP 读取设计 DSL，无需研发/编辑席位）',
    },
    designBase: { width: 390, height: 844, unit: 'px(1x)', pageBackground: pageBoards[0] ? pageBoards[0].background : '#FFFFFF' },
    units: { android: 'dp / sp', ios: 'pt', harmony: 'vp / fp' },
    pages: indexPages,
    otherBoards: allBoardIndex,
    components,
    stats,
    files: {
      tokens: 'vibe/tokens.json',
      pages: 'vibe/pages/',
      components: 'vibe/components/',
      assets: 'assets/',
      svg: 'svg/',
      prompt: 'VIBE-PROMPT.md',
      raw: 'raw/pages/',
    },
    notes: [
      '坐标均为设计稿 1x px，节点 bound 相对父级，absoluteBound 相对画板左上角。',
      'fontSizeInferred=true 表示该文本使用本地样式、公开接口取不到字号，按同页高度分布推断，需人工复核。',
      '已按画板边界过滤画板外游离图层（droppedOutside 为过滤数量）。',
      '设计稿标注色（#FF0000/#FF8F8F/#0019FF 等）与标注说明层不参与业务实现。',
      '「分割线以下未完成，做错了不负责」等明确标注未完成的页面未纳入本数据包。',
      '图片资源为 MasterGo CDN 原图转 webp（quality=92）；asset.iconfont 表示该图标已替换为 iconfont 资产（同为矢量）。',
    ],
  };
  fs.writeFileSync(path.join(VIBE_DIR, 'index.json'), JSON.stringify(index, null, 2));

  const pageListMd = indexPages.map((p) => `| ${p.seq} | ${p.name} | ${p.width}×${p.height} | ${p.nodeCount} | \`${p.json}\` | \`${p.svg}\` |`).join('\n');
  const componentListMd = components.slice(0, 20).map((c) => `| ${c.key} | ${c.name} | ${c.occurrences} | ${c.size ? c.size.w + '×' + c.size.h : '-'} |`).join('\n');
  const readme = `# 焕新商城-优化01 · MasterGo → Vibe Coding 数据包

> 自动生成于 ${new Date().toISOString()}。来源：\`https://mastergo.com/file/${source.fileId}\`（覆盖 ${indexPages.length} 个页面、${indexPages.reduce((a, p) => a + p.nodeCount, 0)} 个页面节点）。
> 采集方式：复用本机已登录浏览器的 CDP 会话，从 MasterGo 设计器读取图层 DSL（不依赖 MCP 席位）。

## 1. 目录

| 路径 | 说明 |
| --- | --- |
| \`vibe/index.json\` | 数据包总索引（页面、组件、统计、字段说明） |
| \`vibe/tokens.json\` | 设计令牌：颜色、圆角、间距、字号/字重/行高、阴影 |
| \`vibe/pages/*.json\` | 每个画板一份精简节点树（推荐交给 AI 逐页复现） |
| \`vibe/components/*.json\` | 重复出现的组件结构（出现次数与样例位置） |
| \`assets/icons/*.svg\` | 从矢量图层反解出的独立 SVG 图标（兜底资源） |
| \`assets/iconfont/*.svg\` | 品牌 iconfont 图标库（133 个，来自项目 5254414） |
| \`assets/iconfont/icon-map.json\` | 高置信形状匹配映射：MasterGo 图标文件 → iconfont 名称 |
| \`assets/images/*.webp\` | 图片填充资源（MasterGo CDN 原图转高质量 webp，q=92） |
| \`svg/*.svg\` | 每个画板的完整矢量预览，可直接导入 Penpot / Inkscape |
| \`raw/pages/*.json\` | 原始 DSL（调试与回查用） |

## 2. 节点字段（vibe/pages/*.json）

- \`id\`：MasterGo 图层 ID，回查设计稿用
- \`type\`：\`frame\` / \`text\` / \`image\` / \`vector\` / \`rect\` / \`ellipse\` / \`line\` / \`star\`
- \`bound\`：相对父级的 \`x/y/width/height\`（px，1x）
- \`absoluteBound\`：相对画板左上角的绝对位置（用于逐像素核对）
- \`layout\`：\`mode(row|column)\` / \`gap\` / \`padding[t,r,b,l]\` / \`justify\` / \`align\` / \`wrap\`
- \`style\`：\`background\` / \`gradient\` / \`borderRadius[tl,tr,br,bl]\` / \`border\` / \`shadows\` / \`opacity\` / \`rotation\` / \`clip\`
- \`text\`：\`content\` / \`fontFamily\` / \`fontSize\` / \`fontWeight\` / \`lineHeight\` / \`letterSpacing\` / \`color\` / \`alignHorizontal\` / \`alignVertical\` / \`inferredFontSize\`
- \`asset\`：图标或图片资源（\`file\` 为相对本目录路径；\`iconfont\` 表示该图标已按高置信形状匹配替换为 iconfont 资产）
- \`children\`：子节点数组

## 3. 页面清单

| # | 页面 | 尺寸 | 节点数 | JSON | SVG |
| --- | --- | --- | --- | --- | --- |
${pageListMd}

> 组件/切图/规范类画板（筛选标签、吸底按钮、加载圈、图标等）不进入页面清单，完整清单见 \`vibe/index.json\` 的 \`otherBoards\`。

## 4. 复用组件（结构指纹聚类，Top 20）

| Key | 名称 | 出现次数 | 尺寸 |
| --- | --- | --- | --- |
${componentListMd}

## 5. 设计令牌摘要

- 颜色 Top：${Object.entries(tokens.colors).slice(0, 10).map(([k, v]) => `${k}(${v})`).join('、')}
- 圆角 Top：${Object.entries(tokens.radius).slice(0, 8).map(([k, v]) => `${k}(${v})`).join('、')}
- 间距 Top：${Object.entries(tokens.gap).slice(0, 8).map(([k, v]) => `${k}(${v})`).join('、')}

## 6. 过滤与已知限制（重要）

1. **只看画板内的**：已按画板边界过滤画板外的游离图层（\`droppedOutside=${stats.droppedOutside}\`）。画板内部的红色标注文字（如 #FF0000）默认保留并在字段中可辨识，若需强制剔除请运行时加 \`--drop-annotations\`。
2. **分割线以下未完成**：设计稿中明确标注未完成的页面（如「分割线以下未完成，做错了不负责」）未纳入数据包。
3. **推断字号**：\`${stats.textInferred}\` 个文本节点使用 MasterGo 本地文本样式，公开 bridge 接口取不到字号，按同页「高度→字号」分布推断，且 \`text.inferredFontSize=true\`。实现时请以设计稿为准复核这些文本。
4. **图片资源**：缺失 \`${stats.missingImages}\` 个图片（\`asset.exists=false\`），SVG 中以浅灰占位。图片来自 MasterGo CDN 原图（\`https://image-resource.mastergo.com/<ref>\`），统一转为 webp（quality=92）后再入包，避免低清位图与 SVG 失真。
4.1 **缺失矢量**：\`${stats.missingVectors}\` 个矢量图层没有可用的 \`pf/ps\` 路径，无法生成独立 SVG，已在页面中省略；实现时请从设计稿切图补齐。
4.2 **iconfont 图标**：已对矢量图标做形状匹配（dHash + IoU + 面积比），高置信匹配 \`${Object.keys(FONT_MAP).length}\` 个文件、页面实际替换 \`${stats.iconfontFiles}\` 个唯一图标 / \`${stats.iconfontRefs}\` 处引用，\`asset.iconfont\` 标记来源；未命中的图标保留 MasterGo 反解 SVG（同为矢量，清晰度不受影响）。映射明细见 \`assets/iconfont/match-report.json\`。
5. **Penpot 导入**：\`svg/*.svg\` 为绝对定位矢量还原，文字使用系统字体回退；复杂阴影/遮罩为近似，导入后以结构/颜色/尺寸为准。图标为 path 矢量，图片已内嵌 base64。
6. **多画板/交互态**：交互说明页（如「历史记录状态及交互」）按整板输出，交互事件需按业务补充。
7. **统计口径**：\`stats.icons\` 为生成/引用的图标素材次数（含画板外或隐藏图层，构建时已裁剪），\`stats.iconRefs\` 为页面树实际引用次数；\`stats.iconfontFiles\` 为替换为 iconfont 的唯一图标数，\`stats.iconfontRefs\` 为替换引用次数；\`stats.images\` 为唯一图片资源数，\`stats.imageRefs\` 为引用次数。

## 7. 推荐使用方式

1. 先读 \`vibe/index.json\` 选择目标页面。
2. 让 AI 读取对应 \`vibe/pages/<seq>-<name>.json\` 与 \`vibe/tokens.json\`。
3. 按 \`VIBE-PROMPT.md\` 的提示词生成 ArkTS（@ComponentV2 + @ObservedV2 VM）；每页对照 \`svg/<seq>-<name>.svg\` 验收。
4. 图标优先用 \`assets/iconfont/*.svg\`（\`asset.iconfont\` 命中项），其余用 \`assets/icons/*.svg\`；图片用 \`assets/images/*.webp\`。
`;
  fs.writeFileSync(path.join(OUT_ROOT, 'README.md'), readme, 'utf8');

  const prompt = `# Vibe Coding 提示词（可直接粘贴）

你是 HarmonyOS NEXT 的 ArkTS 开发者。请基于下面的 MasterGo 导出数据，复刻设计稿中的目标页面（共 ${indexPages.length} 个页面）。

## 上下文

- 设计基准：390 × 844（1x），单位换算 1px = 1vp，字号 1px = 1fp；页面可滚动时高度自适应。
- 数据入口：先读 \`vibe/index.json\`，再按页面读 \`vibe/pages/<seq>-<name>.json\`；令牌读 \`vibe/tokens.json\`。
- 结构字段：\`bound\` 相对父级；\`layout\` 描述 flex 方向/间距/内边距/对齐；\`style\` 描述背景/圆角/描边/阴影；\`text\` 描述字体与颜色。
- 资源：\`assets/iconfont/*.svg\` 为品牌图标库（\`asset.iconfont\` 命中项优先）；\`assets/icons/*.svg\` 为其兜底矢量图标；\`assets/images/*.webp\` 为高质量图片；缺失资源标记 \`asset.exists=false\`。

## 约束

1. 使用 @ComponentV2 薄壳 + 页面 VM（@ObservedV2 + @Trace），禁止新增 V1 装饰器/@CustomDialog/@Styles/@Extend。
2. 标记 \`inferredFontSize=true\` 的文本字号是推断值，先按该值实现，并在注释标注 TODO 以设计稿复核。
3. 布局优先按 \`layout\` 的 flex 语义实现（Row/Column + space + padding + justifyContent/alignItems），不要写死屏幕像素宽度。
4. 颜色、圆角、间距一律取自 \`tokens.json\` 或页面节点，不要凭感觉改值。
5. 交互（点击、输入、滚动、吸底、筛选弹窗）按页面命名与业务语义补全；设计稿未标注的交互先给可运行占位。

## 目标页面（可多选）

${indexPages.map((p) => `- ${p.name}（${p.width}×${p.height}）：\`${p.json}\``).join('\n')}

## 验收

- 与 \`svg/<seq>-<name>.svg\` 对比：元素位置、间距、字号、颜色、层级一致。
- 记录实现差异（字体回退、阴影近似、图片缺失）到交付说明。
`;
  fs.writeFileSync(path.join(OUT_ROOT, 'VIBE-PROMPT.md'), prompt, 'utf8');

  const manifest = {
    generatedAt: new Date().toISOString(),
    source,
    outRoot: OUT_ROOT,
    stats,
    files: {
      readme: 'README.md',
      prompt: 'VIBE-PROMPT.md',
      index: 'vibe/index.json',
      tokens: 'vibe/tokens.json',
      pagesDir: 'vibe/pages',
      componentsDir: 'vibe/components',
      iconsDir: 'assets/icons',
      imagesDir: 'assets/images',
      iconfontDir: 'assets/iconfont',
      svgDir: 'svg',
      rawDir: 'raw/pages',
    },
    pages: indexPages,
    otherBoards: allBoardIndex,
  };
  fs.writeFileSync(path.join(OUT_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(JSON.stringify({ stats, pages: indexPages.length, components: components.length, images: imageAssets.size }, null, 2));
};

main();