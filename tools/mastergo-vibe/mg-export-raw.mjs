import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { connectCdp, sleep } from './cdp-lib.mjs';
import { saveRawDump } from './raw-dump.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const prefix = '--' + name + '=';
  return args.find(value => value.startsWith(prefix))?.slice(prefix.length) ?? fallback;
};

const fileId = arg('file');
const pageId = arg('page');
const layerId = arg('layer');
const checkOnly = args.includes('--check');
const openTab = args.includes('--open');
const cdpPort = arg('cdp-port');
const cdpUserDataDir = arg('cdp-user-data-dir');
const force = args.includes('--force');
const excluded = new Set(arg('exclude').split(',').map(id => id.trim()).filter(Boolean));
const validId = id => /^\d+:\d+$/.test(id);

if (!/^\d+$/.test(fileId) || (pageId && !validId(pageId)) ||
    (layerId && (!pageId || !validId(layerId))) || (checkOnly && openTab) ||
    (cdpPort && (cdpUserDataDir || !/^[1-9]\d{0,4}$/.test(cdpPort) || Number(cdpPort) > 65535))) {
  console.error('用法: node mg-export-raw.mjs --file=<ID> [--page=<ID>] [--layer=<ID>] [--check | --open] [--cdp-port=<端口> | --cdp-user-data-dir=<目录>] [--out=<目录>]');
  process.exit(2);
}

const baseUrl = 'https://mastergo.com/file/' + fileId;
const out = path.resolve(arg('out', process.cwd()));
const rawDir = path.join(out, 'raw', 'pages');
const source = fs.readFileSync(new URL('./mg-extract-fn.js', import.meta.url), 'utf8');
const started = performance.now();
const waitable = new Set(['EDITOR_NOT_READY', 'PAGE_NOT_READY']);
const messages = {
  NODE_UNSUPPORTED: 'CDP 检查和采集需要 Node.js 22 或更新版本。',
  CDP_UNAVAILABLE: '未能通过本次选择的 CDP 连接读取目标。普通浏览器标签页需要浏览器提供并授权调试会话。',
  TARGET_NOT_OPEN: '调试浏览器中没有目标 MasterGo 文件。可在该会话中打开链接后重试。',
  LOGIN_REQUIRED: '请在已授权的调试浏览器中登录 MasterGo 后重试。',
  ACCESS_DENIED: '当前浏览器会话无权查看该 MasterGo 文件。',
  EDITOR_NOT_READY: '未读到 MasterGo 编辑器数据。请在浏览器中检查登录、查看权限和加载状态。',
  PAGE_NOT_READY: '目标页面尚未就绪。可在调试浏览器中打开该页面后重试。',
  PAGE_NOT_FOUND: '已加载的文件中没有指定页面。',
  LAYER_NOT_ARTBOARD: '指定图层不存在，或该图层无法作为独立画板导出。',
};

function report(status, details = {}) {
  const result = { status, elapsedMs: Math.round(performance.now() - started), ...details };
  if (messages[status]) result.message = messages[status];
  console.log(JSON.stringify(result));
}

function log(line) {
  fs.appendFileSync(path.join(rawDir, '..', 'extract-log.txt'), line + '\n');
}

function targetPage(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://mastergo.com' && parsed.pathname.replace(/\/$/, '') === '/file/' + fileId
      ? parsed.searchParams.get('page_id') ?? ''
      : null;
  } catch {
    return null;
  }
}

async function evaluate(send, expression, timeout = 5000) {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeout);
  if (response.exceptionDetails) throw new Error('MasterGo 编辑器尚未返回图层数据');
  return response.result?.value;
}

async function inspect(send, page, layer, probe, timeout) {
  const argumentsByToken = { PID: page, FILE_ID: fileId, LAYER_ID: layer, PROBE: probe };
  const expression = source.replace(/__(PID|FILE_ID|LAYER_ID|PROBE)__/g, (_, token) => JSON.stringify(argumentsByToken[token]));
  try {
    return await evaluate(send, expression, timeout) ?? { ok: false, err: 'EDITOR_NOT_READY' };
  } catch (error) {
    if (!probe) throw error;
    return { ok: false, err: 'EDITOR_NOT_READY' };
  }
}

async function awaitDesign(send, page, layer, initial) {
  let result = initial;
  const deadline = performance.now() + 120000;
  while (waitable.has(result.err) && performance.now() < deadline) {
    await sleep(750);
    result = await inspect(send, page, layer, true);
  }
  return result;
}

async function exportPage(send, page, layer, preview) {
  const slug = (preview.pageName || 'page').replace(/[\\/:*?"<>|%\s]+/g, '_').slice(0, 40);
  const suffix = layer ? '__layer_' + layer.replace(':', '_') : '';
  const destination = path.join(rawDir, slug + '__' + page.replace(':', '_') + suffix + '.json');
  if (!force && fs.existsSync(destination)) {
    try {
      const cached = JSON.parse(fs.readFileSync(destination, 'utf8'));
      if (cached.fileId === fileId && cached.page.id === page && Array.isArray(cached.artboards) &&
          (!layer || (cached.artboards.length === 1 && cached.artboards[0].id === layer))) {
        log('SKIP ' + page + ' ' + path.basename(destination));
        return true;
      }
    } catch {
      // Interrupted or inconsistent captures are replaced after a complete transfer.
    }
  }
  const captured = await inspect(send, page, layer, false, 120000);
  if (!captured.ok) {
    report(captured.err, { pageId: page, layerId: layer });
    return false;
  }
  const chunkSize = 3 * 1024 * 1024;
  try {
    await saveRawDump(destination, captured.len, chunkSize, (start, end) =>
      evaluate(send, 'window.__mgDump.substring(' + start + ', ' + end + ')', 90000));
  } finally {
    await evaluate(send, 'window.__mgDump = null').catch(() => {});
  }
  log('SAVED ' + page + ' ' + path.basename(destination));
  return true;
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    report('NODE_UNSUPPORTED');
    return 2;
  }
  const transport = cdpUserDataDir ? 'browser_websocket' : 'http';
  let cdp;
  let phase = 'connect';
  try {
    cdp = await connectCdp(Number(cdpPort || 9222), cdpUserDataDir);
    phase = 'list_targets';
    const targets = await cdp.listPages();
    const fileTabs = targets.filter(tab => tab.type === 'page' && targetPage(tab.url) !== null);
    let tab = fileTabs.find(candidate => targetPage(candidate.url) === pageId) ?? fileTabs[0];
    if (!tab && !checkOnly && openTab) {
      phase = 'open_target';
      tab = await cdp.newPage(pageId ? baseUrl + '?page_id=' + encodeURIComponent(pageId) : baseUrl);
    }
    if (!tab) {
      report('TARGET_NOT_OPEN', { fileId, pageId, layerId, transport, port: cdp.port });
      return 1;
    }

    phase = 'attach_target';
    const send = await cdp.attachPage(tab);
    phase = 'read_design';
    let loaded = await inspect(send, pageId, layerId, true);
    if (checkOnly) {
      const status = loaded.ok ? (layerId ? 'READY' : 'SELECTION_REQUIRED') : loaded.err;
      report(status, { fileId, pageId, layerId, transport, port: cdp.port, ...loaded });
      return loaded.ok ? 0 : 1;
    }

    let currentPage = targetPage(tab.url);
    const navigate = async page => {
      await send('Page.navigate', { url: baseUrl + '?page_id=' + encodeURIComponent(page) });
      currentPage = page;
    };
    if (loaded.err === 'PAGE_NOT_READY' && currentPage !== pageId) {
      await navigate(pageId);
      loaded = await inspect(send, pageId, layerId, true);
    }
    // A cold editor can become ready before the requested page has been loaded.
    if (loaded.err === 'EDITOR_NOT_READY' && currentPage !== pageId && pageId) {
      const file = await awaitDesign(send, '', '', await inspect(send, '', '', true));
      loaded = file.ok ? await inspect(send, pageId, layerId, true) : file;
      if (loaded.err === 'PAGE_NOT_READY') {
        await navigate(pageId);
        loaded = await inspect(send, pageId, layerId, true);
      }
    }
    loaded = await awaitDesign(send, pageId, layerId, loaded);
    if (!loaded.ok) {
      report(loaded.err, { fileId, pageId, layerId });
      return 1;
    }

    fs.mkdirSync(rawDir, { recursive: true });
    if (pageId) {
      report('READY', { fileId, pageId, layerId, artboards: loaded.artboards });
      fs.writeFileSync(path.join(rawDir, '..', 'pages.json'), JSON.stringify([{ id: pageId, name: loaded.pageName }], null, 2));
      return await exportPage(send, pageId, layerId, loaded) ? 0 : 1;
    }

    const pages = loaded.pages.filter(page => !excluded.has(page.id));
    fs.writeFileSync(path.join(rawDir, '..', 'pages.json'), JSON.stringify(loaded.pages, null, 2));
    let failed = false;
    for (const page of pages) {
      let preview = await inspect(send, page.id, '', true);
      if (preview.err === 'PAGE_NOT_READY' && currentPage !== page.id) {
        await navigate(page.id);
        preview = await inspect(send, page.id, '', true);
      }
      preview = await awaitDesign(send, page.id, '', preview);
      if (!preview.ok) {
        report(preview.err, { pageId: page.id });
        failed = true;
      } else if (!await exportPage(send, page.id, '', preview)) {
        failed = true;
      }
    }
    return failed || !pages.length ? 1 : 0;
  } catch (error) {
    if (phase === 'read_design') throw error;
    report('CDP_UNAVAILABLE', { transport, phase, port: cdp?.port ?? (cdpUserDataDir ? undefined : Number(cdpPort || 9222)),
      detail: error.cause?.code ?? error.message });
    return 1;
  } finally {
    cdp?.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
