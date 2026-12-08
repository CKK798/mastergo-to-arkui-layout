import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../tools/mastergo-vibe/mg-extract-fn.js', import.meta.url), 'utf8');

function capture(layerId, probe = false) {
  const reads = [];
  const layers = ['1:2', '1:3'].map(id => ({
    id, name: 'Same name', isFrame: true, type: 9, width: 390, height: 844, isVisible: true,
  }));
  const bridge = {
    getPageLayerDetail: () => ({ id: '1:1', layers }),
    getPageListVal: () => [{ id: '1:1', name: 'Demo' }],
    getLayerData: id => { reads.push(id); return {}; },
  };
  const window = { sourceManager: { masterInstance: { bridge } } };
  const script = source
    .replace('__PID__', JSON.stringify('1:1'))
    .replace('__FILE_ID__', JSON.stringify('12'))
    .replace('__LAYER_ID__', JSON.stringify(layerId))
    .replace('__PROBE__', JSON.stringify(probe));
  const result = runInNewContext(script, { window });
  return { result, reads, dump: window.__mgDump ? JSON.parse(window.__mgDump) : null };
}

test('reads details only for the selected artboard', () => {
  const { result, reads, dump } = capture('1:3');
  assert.equal(result.ok, true);
  assert.deepEqual(reads, ['1:3']);
  assert.deepEqual(dump.artboards.map(board => board.id), ['1:3']);
});

test('missing artboard stops instead of exporting its peers', () => {
  const { result, reads, dump } = capture('1:9');
  assert.equal(result.err, 'LAYER_NOT_ARTBOARD');
  assert.deepEqual(reads, []);
  assert.equal(dump, null);
});
