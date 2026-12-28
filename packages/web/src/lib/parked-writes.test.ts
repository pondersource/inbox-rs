import { describe, expect, it, vi } from 'vitest';
import { parkedWritePath, settleParkedWrite } from './parked-writes';

const PATH = '/inbox/items/a';

function storageWith(versions: {
  local?: unknown;
  push: unknown;
  base?: unknown;
  observed: unknown;
  state?: string;
}) {
  const node = {
    path: PATH,
    ...('local' in versions ? { local: { body: versions.local } } : {}),
    push: {
      body: versions.push,
      operation: {
        id: 'op',
        state: versions.state ?? 'conflict',
        base: { body: versions.base },
        observed: { body: versions.observed },
      },
    },
  };
  const sync = {
    listInterruptedWrites: vi.fn().mockResolvedValue([node]),
    resolveInterruptedWrite: vi.fn().mockResolvedValue(undefined),
  };
  return { sync, put: vi.fn().mockResolvedValue(undefined) };
}

describe('settleParkedWrite', () => {
  it("saves this device's changes on top of the server's version", async () => {
    const storage = storageWith({
      base: '{"title":"a","tags":[]}',
      push: '{"title":"mine","tags":[]}',
      observed: { title: 'a', tags: ['theirs'] },
    });
    const kept = await settleParkedWrite(storage, PATH);
    expect(kept).toEqual({ title: 'mine', tags: ['theirs'] });
    expect(JSON.parse(storage.put.mock.calls[0][1])).toEqual(kept);
    expect(storage.sync.resolveInterruptedWrite).toHaveBeenCalledWith(
      PATH,
      'op',
      'local',
    );
  });

  it('uses the newest local edit, not the one that was being sent', async () => {
    const storage = storageWith({
      base: { title: 'a' },
      push: { title: 'older' },
      local: { title: 'newest' },
      observed: { title: 'a', done: true },
    });
    expect(await settleParkedWrite(storage, PATH)).toEqual({
      title: 'newest',
      done: true,
    });
  });

  it('keeps an edit over a deletion, on either side', async () => {
    const editedHere = storageWith({
      base: { title: 'a' },
      push: { title: 'mine' },
      observed: false,
    });
    expect(await settleParkedWrite(editedHere, PATH)).toEqual({
      title: 'mine',
    });
    const deletedHere = storageWith({
      base: { title: 'a' },
      push: false,
      observed: { title: 'theirs' },
    });
    expect(await settleParkedWrite(deletedHere, PATH)).toEqual({
      title: 'theirs',
    });
    expect(deletedHere.sync.resolveInterruptedWrite).toHaveBeenCalledWith(
      PATH,
      'op',
      'remote',
    );
  });

  it('leaves files and writes that are still being sent alone', async () => {
    const file = storageWith({
      push: new ArrayBuffer(2),
      observed: new ArrayBuffer(3),
    });
    expect(await settleParkedWrite(file, PATH)).toBeNull();
    const sending = storageWith({
      push: { title: 'mine' },
      observed: { title: 'a' },
      state: 'pending',
    });
    expect(await settleParkedWrite(sending, PATH)).toBeNull();
    for (const s of [file, sending]) {
      expect(s.put).not.toHaveBeenCalled();
      expect(s.sync.resolveInterruptedWrite).not.toHaveBeenCalled();
    }
  });
});

describe('parkedWritePath', () => {
  it('only recognizes the parked-write error', () => {
    expect(parkedWritePath({ code: 'interrupted-write', path: PATH })).toBe(
      PATH,
    );
    expect(parkedWritePath(new Error('offline'))).toBeNull();
    expect(parkedWritePath(undefined)).toBeNull();
  });
});
