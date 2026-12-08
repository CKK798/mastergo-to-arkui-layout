import fs from 'node:fs';
import path from 'node:path';
import { saveRawDump } from './raw-dump.mjs';
import { attach, listPages, newPage, sleep } from './cdp-lib.mjs';

const args = process.argv.slice(2);
const arg = (name, def = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};

const FILE_ID = arg('file');
const OUT_ROOT = path.resolve(arg('out', process.cwd()));
const ONLY = arg('page');
const LAYER_ID = arg('layer');
const EXCLUDE = new Set(arg('exclude').split(',').map((s) => s.trim()).filter(Boolean));
const FORCE = args.includes('--force');
if (!FILE_ID) {
  console.error('用法: node mg-export-raw.mjs --file=<documentId> [--page=<pageId>] [--layer=<artboardId>] [--exclude=<pageId,...>] --out=<目录> [--force]');
  process.exit(2);
}

if (!/^\d+$/.test(FILE_ID) || (LAYER_ID && (!ONLY || !/^\d+:\d+$/.test(LAYER_ID)))) {
  console.error('文件 ID 必须为数字。指定画板图层时必须同时指定页面 ID。');
  process.exit(2);
}

const BASE_URL = `https://mastergo.com/file/${FILE_ID}`;
const RAW_DIR = path.join(OUT_ROOT, 'raw', 'pages');
const PAGE_LIST_FILE = path.join(OUT_ROOT, 'raw', 'pages.json');
const LOG_FILE = path.join(OUT_ROOT, 'raw', 'extract-log.txt');
const CHUNK = 3 * 1024 * 1024;
const EXTRACT_FN = fs.readFileSync(path.join(import.meta.dirname, 'mg-extract-fn.js'), 'utf8')
  .replace('__FILE_ID__', () => JSON.stringify(FILE_ID))
  .replace('__LAYER_ID__', () => JSON.stringify(LAYER_ID));

fs.mkdirSync(RAW_DIR, { recursive: true });
const log = (m) => {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${m}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n');
};

const bem = (v) => {
  if (!v) return '?';
  const a = v.alpha != null ? v.alpha : 1;
  const h = (x) => Math.round(x * 255).toString(16).padStart(2, '0').toUpperCase();
  return a < 0.999 ? `rgba(${Math.round(v.red * 255)},${Math.round(v.green * 255)},${Math.round(v.blue * 255)},${a})` : `#${h(v.red)}${h(v.green)}${h(v.blue)}`;
};

let send = null;
const evalJS = async (expression, timeoutMs = 60000) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
  if (res.exceptionDetails) throw new Error('JS_EXC ' + JSON.stringify(res.exceptionDetails).slice(0, 400));
  return res.result ? res.result.value : undefined;
};

const connect = async () => {
  let pages = await listPages();
  let tab = pages.find((p) => {
    if (p.type !== 'page') return false;
    try {
      const url = new URL(p.url);
      return url.origin === 'https://mastergo.com' && url.pathname === `/file/${FILE_ID}`;
    } catch {
      return false;
    }
  });
  if (!tab) {
    const np = await newPage(`${BASE_URL}?page_id=${encodeURIComponent(ONLY || '')}`);
    await sleep(800);
    pages = await listPages();
    tab = pages.find((p) => p.id === np.id);
    if (!tab) throw new Error('无法创建 MasterGo 标签页');
    log(`已打开新标签页 ${tab.id}，如未登录请在浏览器中完成登录`);
  }
  ({ send } = await attach(tab.webSocketDebuggerUrl));
  return tab;
};

const gotoPage = (pid) => send('Page.navigate', { url: `${BASE_URL}?page_id=${encodeURIComponent(pid)}` }, 60000);

const waitReady = async (pid, timeoutMs) => {
  const t0 = Date.now();
  const expr = `(() => { try {
    const mi = window.sourceManager && window.sourceManager.masterInstance;
    if (!mi || !mi.Module || !mi.Module.created) return 'boot';
    const br = mi.bridge;
    const pd = br.getPageLayerDetail(${JSON.stringify(pid)});
    const n = pd && pd.layers ? pd.layers.length : -1;
    if (n > 0) return 'ready:' + n;
    const p = br.getPageListVal().find((x) => x.id === ${JSON.stringify(pid)});
    if (p && p.dataLoaded) return 'ready:0';
    return 'wait';
  } catch (e) { return 'err'; } })()`;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(1000);
    try {
      const st = await evalJS(expr, 30000);
      if (typeof st === 'string' && st.startsWith('ready:')) return { ms: Date.now() - t0, layers: parseInt(st.slice(6), 10) };
    } catch (e) { /* 页面加载中，继续等待 */ }
  }
  return null;
};

const readPageList = async () => {
  let raw = [];
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      const pages = await evalJS('window.sourceManager?.masterInstance?.bridge?.getPageListVal()', 5000);
      if (Array.isArray(pages) && pages.length && (!ONLY || pages.some((page) => page.id === ONLY))) {
        raw = pages;
        break;
      }
    } catch {
      // The editor or its page registry can still be initializing.
    }
    await sleep(1000);
  }
  if (!raw.length) throw new Error('未读取到目标文件的页面列表，请检查浏览器登录和文件查看权限。');
  const list = raw.map((p) => ({
    id: p.id, name: p.name, index: p.index, visible: p.visible,
    readyForDev: p.readyForDev, isVirtual: p.isVirtual, dataLoaded: p.dataLoaded,
    backgroundColor: p.backgroundColor || null,
  }));
  fs.writeFileSync(PAGE_LIST_FILE, JSON.stringify(list, null, 2), 'utf8');
  return list;
};

const pullDump = async (destFile) => {
  const len = await evalJS('window.__mgDump ? window.__mgDump.length : 0', 30000);
  if (!len) throw new Error('NO_DUMP');
  await saveRawDump(destFile, len, CHUNK, async (start, end) => {
    return evalJS(`window.__mgDump.substring(${start}, ${end})`, 90000);
  });
  await evalJS('window.__mgDump = null', 30000);
  return len;
};

const slugOf = (pg) => `${(pg.name || 'page').replace(/[\\/:*?"<>|%\s]+/g, '_').slice(0, 40)}__${pg.id.replace(/:/g, '_')}`;

const exportPage = async (pg) => {
  const layerSuffix = LAYER_ID ? '__layer_' + LAYER_ID.replace(':', '_') : '';
  const dest = path.join(RAW_DIR, slugOf(pg) + layerSuffix + '.json');
  if (fs.existsSync(dest) && !FORCE) {
    try {
      const cached = JSON.parse(fs.readFileSync(dest, 'utf8'));
      const matchesLayer = !LAYER_ID || (cached.artboards.length === 1 && cached.artboards[0].id === LAYER_ID);
      if (cached.fileId === FILE_ID && cached.page.id === pg.id && Array.isArray(cached.artboards) && matchesLayer) {
        log(`SKIP ${pg.id} ${pg.name}（已存在，--force 覆盖）`);
        return true;
      }
    } catch {
      // Older interrupted transfers may have left a partial JSON file.
    }
    log(`  忽略不完整或选区不符的导出缓存：${path.basename(dest)}`);
  }
  log(`PAGE ${pg.id} ${pg.name}`);
  let st = null;
  for (let attempt = 1; attempt <= 3 && !(st && st.ok); attempt++) {
    try {
      await gotoPage(pg.id);
      const r = await waitReady(pg.id, [120000, 150000, 180000][attempt - 1]);
      log(`  boot attempt${attempt}: ${r ? r.ms + 'ms layers=' + r.layers : 'TIMEOUT'}`);
      if (!r && attempt === 3) break;
      const t0 = Date.now();
      const pid = JSON.stringify(pg.id);
      st = await evalJS(EXTRACT_FN.replace('__PID__', () => pid), 600000);
      const info = st && st.ok
        ? `ok=true boards=${st.boards} layers=${st.layers}/${st.pageLayerTotal} empty=${!!st.empty} loaded=${!!st.dataLoaded} len=${(st.len / 1048576).toFixed(1)}MB`
        : `ok=false ${JSON.stringify(st).slice(0, 200)}`;
      log(`  extract ${((Date.now() - t0) / 1000).toFixed(1)}s ${info}`);
      if (st?.err === 'LAYER_NOT_ARTBOARD') return false;
      if (st && st.ok && st.empty && !st.dataLoaded) { log('  空数据但未完成加载，重试'); st = null; }
      if (LAYER_ID && st?.empty) st = null;
    } catch (e) {
      log(`  attempt${attempt} error: ${e.message}`);
      st = null;
    }
  }
  if (!st || !st.ok) { log(`  FAILED ${pg.id} ${pg.name}`); return false; }
  const len = await pullDump(dest);
  log(`  saved ${path.basename(dest)} (${(len / 1048576).toFixed(1)}MB)`);
  return true;
};

const restore = async (pid) => {
  try { await gotoPage(pid); log(`restored to ${pid}`); } catch (e) { /* 恢复失败不影响导出 */ }
};

const main = async () => {
  log(`==== EXPORT START file=${FILE_ID} only=${ONLY || 'ALL'} exclude=${[...EXCLUDE].join(',') || '-'} out=${OUT_ROOT} ====`);
  try { await connect(); } catch (e) { log('CONNECT FAIL: ' + e.message); process.exit(1); }
  const pageList = await readPageList();
  log(`pages: ${pageList.length}`);
  const targets = ONLY ? pageList.filter((p) => p.id === ONLY) : pageList.filter((p) => !p.isVirtual && !EXCLUDE.has(p.id));
  if (!targets.length) { log(`未找到页面 ${ONLY}`); process.exit(1); }
  let okN = 0;
  for (const pg of targets) {
    if (await exportPage(pg)) okN++;
    else log(`  失败：${pg.id} ${pg.name}`);
  }
  log(`==== EXPORT DONE ok=${okN}/${targets.length} ====`);
  await restore(ONLY || targets[0].id);
  return okN === targets.length ? 0 : 1;
};

try {
  process.exit(await main());
} catch (error) {
  log(error.message);
  process.exit(1);
}
