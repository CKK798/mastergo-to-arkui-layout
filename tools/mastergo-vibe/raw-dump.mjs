import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';

export async function saveRawDump(destination, length, chunkSize, readSlice) {
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    const file = await open(temporary, 'wx');
    try {
      let offset = 0;
      while (offset < length) {
        const end = Math.min(offset + chunkSize, length);
        let slice = await readSlice(offset, end);
        if (typeof slice !== 'string' || slice.length !== end - offset) {
          throw new Error('Incomplete MasterGo dump chunk');
        }
        const last = slice.charCodeAt(slice.length - 1);
        if (end < length && last >= 0xd800 && last <= 0xdbff) {
          slice = slice.slice(0, -1);
        }
        if (!slice.length) throw new Error('Cannot advance MasterGo dump transfer');
        await file.writeFile(slice, 'utf8');
        offset += slice.length;
      }
    } finally {
      await file.close();
    }
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
