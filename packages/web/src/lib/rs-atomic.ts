import InboxModule from '@inbox-rs/rs-module';
import type { AtomicStore } from './atomic-host';
import { createAtomicRows } from './atomic-rows';

let rows: Awaited<ReturnType<typeof createAtomicRows>>;
const callbacks = new Map<string, Set<() => void | Promise<void>>>();
const inbox = InboxModule.builder({
  declareType() {},
  on() {},
  getAll: (path) => rows.getAll(path),
  getObject: (path) => rows.getObject(path),
  storeObject: (type, path, value) => rows.storeObject(type, path, value),
  storeFile: (type, path, bytes) => rows.storeFile(type, path, bytes),
  getFile: (path) => rows.getFile(path),
  remove: (path) => rows.remove(path),
}).exports;

const session = {
  inbox,
  connected: false,
  remote: { connected: false, userAddress: 'Atomic Drive' },
  on(event: string, handler: () => void | Promise<void>) {
    if (!callbacks.has(event)) callbacks.set(event, new Set());
    callbacks.get(event)?.add(handler);
    if (event === 'connected' && session.connected) void handler();
  },
  async startSync() {
    try {
      await rows.refresh();
      await Promise.all(
        Array.from(callbacks.get('connected') ?? [], (load) => load()),
      );
    } catch (error) {
      console.warn('Could not refresh Inbox RS', error);
    }
  },
};

export async function connectAtomic(store: AtomicStore) {
  rows = await createAtomicRows(store);
  session.connected = true;
  session.remote.connected = true;
  await Promise.all(
    Array.from(callbacks.get('connected') ?? [], (load) => load()),
  );
}

export async function fetchFileBlobUrl(
  path: string,
  expectedMimeType?: string,
) {
  try {
    const file = await inbox.getFile(path);
    if (!file) return null;
    return URL.createObjectURL(
      new Blob([file.data], { type: expectedMimeType || file.mimeType }),
    );
  } catch {
    return null;
  }
}

export function atomicAttachmentSubject(path: string) {
  const subject = rows.fileSubject(path);
  return typeof subject === 'string' ? subject : undefined;
}

export default session;
