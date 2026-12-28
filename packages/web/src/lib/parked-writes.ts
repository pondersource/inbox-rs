import { mergeConflict } from './merge-conflict';

/**
 * Settle a save that the server refused because another device saved first.
 *
 * Upstream's remotestorage.js takes the server's version in that case. Our
 * build keeps ("parks") both versions and stops syncing the document until the
 * app decides, so without this the document would never sync again. We put the
 * fields this device changed on top of the server's version and save that.
 *
 * See docs/interrupted-writes.md in the remotestoragejs package.
 */

type Version = { body?: unknown; contentType?: string };
type ParkedNode = {
  path: string;
  local?: Version;
  push?: Version & {
    operation?: {
      id: string;
      state: string;
      base?: Version;
      observed?: Version;
    };
  };
};

/** The parts of the remoteStorage instance this uses. */
export type ParkedWritesStorage = {
  sync?: {
    listInterruptedWrites(): Promise<ParkedNode[]>;
    resolveInterruptedWrite(
      path: string,
      operationId: string,
      choice: 'local' | 'remote',
    ): Promise<void>;
  };
  put(path: string, body: string, contentType: string): Promise<unknown>;
};

type Doc = Record<string, unknown>;

const JSON_TYPE = 'application/json; charset=UTF-8';

/** The JSON object in a cached version, or null when it holds anything else. */
function docOf(version: Version | undefined): Doc | null {
  let body = version?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  return ArrayBuffer.isView(body) || body instanceof ArrayBuffer
    ? null
    : (body as Doc);
}

/** The path when `error` reports a parked write, otherwise null. */
export function parkedWritePath(error: unknown): string | null {
  const e = error as { code?: unknown; path?: unknown } | null | undefined;
  return e?.code === 'interrupted-write' && typeof e.path === 'string'
    ? e.path
    : null;
}

/**
 * Settle the parked write on `path`. Returns the document that was kept, or
 * null when nothing was settled. A version that is not a JSON object (a file)
 * stays parked: there is nothing to merge, and dropping one would lose data.
 */
export async function settleParkedWrite(
  storage: ParkedWritesStorage,
  path: string,
): Promise<Doc | null> {
  const { sync } = storage;
  if (!sync) return null;
  const node = (await sync.listInterruptedWrites()).find(
    (n) => n.path === path,
  );
  const operation = node?.push?.operation;
  if (!node || operation?.state !== 'conflict') return null;

  const pending = node.local ?? node.push;
  const mine = docOf(pending);
  const theirs = docOf(operation.observed);

  if (mine && theirs) {
    const merged = mergeConflict(mine, theirs, docOf(operation.base) ?? {});
    await storage.put(path, JSON.stringify(merged), JSON_TYPE);
    await sync.resolveInterruptedWrite(path, operation.id, 'local');
    return merged;
  }
  if (mine && operation.observed?.body === false) {
    // Deleted elsewhere, edited here: keep the edit.
    await sync.resolveInterruptedWrite(path, operation.id, 'local');
    return mine;
  }
  if (theirs && pending?.body === false) {
    // Deleted here, edited elsewhere: keep the edit.
    await sync.resolveInterruptedWrite(path, operation.id, 'remote');
    return theirs;
  }
  return null;
}
