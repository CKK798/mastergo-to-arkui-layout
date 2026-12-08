import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { saveRawDump } from '../tools/mastergo-vibe/raw-dump.mjs';

async function destination(context) {
  const root = await mkdtemp(path.join(tmpdir(), 'mastergo-raw-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  return [root, path.join(root, 'raw.json')];
}

test('an interrupted transfer preserves the previous complete export', async context => {
  const [root, file] = await destination(context);
  await writeFile(file, '{"previous":true}', 'utf8');
  await assert.rejects(saveRawDump(file, 6, 3, async offset => {
    if (offset === 0) return 'abc';
    throw new Error('disconnected');
  }), /disconnected/);
  assert.equal(await readFile(file, 'utf8'), '{"previous":true}');
  assert.deepEqual(await readdir(root), ['raw.json']);
});

test('a surrogate pair across chunk boundaries is written intact', async context => {
  const [, file] = await destination(context);
  const original = '["😀"]';
  await saveRawDump(file, original.length, 3, async (start, end) => original.slice(start, end));
  assert.equal(await readFile(file, 'utf8'), original);
});
