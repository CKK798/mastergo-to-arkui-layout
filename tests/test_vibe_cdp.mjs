import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageOf, projectBoard } from '../tools/mastergo-vibe/board-selection.mjs';

const exporter = fileURLToPath(new URL('../tools/mastergo-vibe/mg-export-raw.mjs', import.meta.url));

function mockBrowser(mode) {
  const window = {
    location: { pathname: '/file/12' },
    document: { body: { innerText: '' } },
  };
  const layers = [
    { id: '1:2', name: 'Target', isFrame: true, type: 9, x: 0, y: 0, width: 390, height: 844 },
    { id: '1:3', name: 'Target', isFrame: true, type: 9, x: 450, y: 0, width: 390, height: 844 },
  ];
  if (mode === 'login') window.location.pathname = '/login';
  else if (mode === 'denied') window.document.body.innerText = '当前账号无权查看此文件';
  else window.sourceManager = { masterInstance: { bridge: {
    getPageListVal: () => [{ id: '1:1', name: 'Fixture', dataLoaded: true }],
    getPageLayerDetail: () => ({ id: '1:1', layers }),
    getLayerData: () => ({}),
  } } };

  globalThis.fetch = async url => {
    if (mode === 'offline') throw new Error('connection refused');
    const tab = { type: 'page', url: 'https://mastergo.com/file/12?page_id=1%3A1',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/example' };
    if (url.endsWith('/json/list')) return { ok: true, json: async () => mode === 'closed' ? [] : [tab] };
    if (mode === 'closed' && url.includes('/json/new?')) return { ok: true, json: async () => tab };
    throw new Error('Unexpected browser operation');
  };
  globalThis.WebSocket = class {
    constructor() { queueMicrotask(() => this.onopen()); }
    close() { this.onclose?.(); }
    send(data) {
      const { id, method, params } = JSON.parse(data);
      if (method !== 'Runtime.evaluate') throw new Error('An already loaded tab should not navigate');
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({
        id, result: { result: { value: globalThis.evaluateFixture(params.expression, { window }) } },
      }) }));
    }
  };
}

function runCapture(mode, ...args) {
  const mock = 'import {runInNewContext} from "node:vm"; globalThis.evaluateFixture=runInNewContext; (' +
    mockBrowser.toString() + ')(' + JSON.stringify(mode) + ')';
  const result = spawnSync(process.execPath, ['--import=data:text/javascript,' + encodeURIComponent(mock), exporter,
    '--file=12', ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return { code: result.status, status: JSON.parse(result.stdout), stderr: result.stderr };
}

test('CDP checks report readiness, candidates and actionable failures without creating files', async context => {
  const root = await mkdtemp(path.join(tmpdir(), 'mastergo-check-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const output = path.join(root, 'no-output');
  const ready = runCapture('ready', '--check', '--page=1:1', '--layer=1:3', '--out=' + output);
  assert.equal(ready.code, 0);
  assert.deepEqual(ready.status.artboards.map(board => board.id), ['1:3']);
  assert.equal(existsSync(output), false);

  const page = runCapture('ready', '--check', '--page=1:1');
  assert.equal(page.status.status, 'SELECTION_REQUIRED');
  assert.deepEqual(page.status.artboards.map(board => board.id), ['1:2', '1:3']);
  const file = runCapture('ready', '--check');
  assert.equal(file.status.status, 'SELECTION_REQUIRED');
  assert.deepEqual(file.status.pages, [{ id: '1:1', name: 'Fixture' }]);
  const cases = [
    ['offline', 'CDP_UNAVAILABLE'], ['closed', 'TARGET_NOT_OPEN'],
    ['login', 'LOGIN_REQUIRED'], ['denied', 'ACCESS_DENIED'], ['ready', 'LAYER_NOT_ARTBOARD'],
  ];
  for (const [mode, status] of cases) {
    const result = runCapture(mode, '--check', '--page=1:1', '--layer=1:9');
    assert.equal(result.code, 1);
    assert.equal(result.status.status, status);
  }
});

test('a warm CDP export reads the selected artboard without navigation', async context => {
  const root = await mkdtemp(path.join(tmpdir(), 'mastergo-capture-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const result = runCapture('ready', '--page=1:1', '--layer=1:2', '--out=' + root);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.status.status, 'READY');
  assert.equal(existsSync(path.join(root, 'raw/pages/Fixture__1_1__layer_1_2.json')), true);
});

test('a missing tab opens only with the explicit CDP open option', async context => {
  const root = await mkdtemp(path.join(tmpdir(), 'mastergo-open-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const before = runCapture('closed', '--page=1:1', '--layer=1:2', '--out=' + root);
  assert.equal(before.code, 1);
  assert.equal(before.status.status, 'TARGET_NOT_OPEN');
  assert.equal(existsSync(path.join(root, 'raw')), false);
  const opened = runCapture('closed', '--open', '--page=1:1', '--layer=1:2', '--out=' + root);
  assert.equal(opened.code, 0, opened.stderr);
  assert.equal(opened.status.status, 'READY');
});

test('only retained layers and the effective image paint enter asset collection', () => {
  const image = ref => ({ img: { ref } });
  const layers = [
    { id: 'root', w: 100, h: 100, kids: ['shown', 'hidden', 'outside', 'annotation'] },
    { id: 'shown', x: 4, y: 4, w: 20, h: 20, fills: [{ ...image('ignored.png'), vis: false }, image('kept.png')] },
    { id: 'hidden', vis: false, fills: [image('hidden.png')] },
    { id: 'outside', x: 200, w: 20, h: 20, fills: [image('outside.png')] },
    { id: 'annotation', name: '说明图层', fills: [image('annotation.png')] },
  ];
  const selected = projectBoard({ id: 'root', w: 100, h: 100, layers });
  const images = [...selected.layers.values()].map(layer => imageOf(layer.fills)?.ref).filter(Boolean);
  assert.deepEqual(images, ['kept.png']);
});
