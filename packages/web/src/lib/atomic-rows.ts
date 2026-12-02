import type { Collection, InboxItem } from '@inbox-rs/rs-module';
import type { AtomicResource, AtomicStore } from './atomic-host';

const core = 'https://atomicdata.dev/properties/';
const name = `${core}name`;
const description = `${core}description`;
const parent = `${core}parent`;
const isA = `${core}isA`;
const recordPrefix = 'inbox-rs/v2:';
const legacyPrefix = 'inbox-rs-item/v1:';
const archivedId = 'atomic-inbox-rs-archive';
const archivedFolder = `collections/${archivedId}`;
const originalFilePrefix = 'files/atomic-original/';
const pageSize = 100;

type StoredRow = { subject: string; value: Record<string, unknown> };

type LegacyRecord = {
  url?: string;
  body?: string;
  createdAt?: string;
  archived?: boolean;
  file?: { name: string; subject: string };
};

function legacyItem(row: AtomicResource, legacy: LegacyRecord): InboxItem {
  const title = row.get(name);
  const base = {
    id: `atomic-${encodeURIComponent(row.subject)}`,
    title: typeof title === 'string' ? title : 'Untitled',
    createdAt: legacy.createdAt ?? new Date(0).toISOString(),
    ...(legacy.archived ? { collectionId: archivedId } : {}),
  };

  if (legacy.file?.subject) {
    return {
      ...base,
      type: 'document',
      fileName: legacy.file.name,
      filePath: `${originalFilePrefix}${encodeURIComponent(legacy.file.subject)}`,
      mimeType: 'application/octet-stream',
      description: [legacy.url, legacy.body].filter(Boolean).join('\n\n'),
    };
  }
  if (legacy.url) {
    return {
      ...base,
      type: 'bookmark',
      url: legacy.url,
      description: legacy.body,
    };
  }
  return { ...base, type: 'note', body: legacy.body ?? '' };
}

export async function createAtomicRows(store: AtomicStore) {
  const { table, rowClass } = await store.getData();
  if (!table || !rowClass) throw new Error('Inbox RS needs an inbox table.');
  const tableSubject = table;
  const rowClassSubject = rowClass;
  const records = new Map<string, StoredRow>();

  async function refresh() {
    const next = new Map<string, StoredRow>();
    for (let page = 0; ; page += 1) {
      const subjects = await store.query({
        property: parent,
        value: tableSubject,
        page,
        pageSize,
      });
      for (const row of await store.getMany(subjects)) {
        if (row.error) throw new Error('Atomic could not read an inbox row.');
        const classes = row.get(isA);
        const data = row.get(description);
        if (
          row.get(parent) !== tableSubject ||
          !Array.isArray(classes) ||
          !classes.includes(rowClassSubject) ||
          typeof data !== 'string'
        )
          continue;
        if (data.startsWith(recordPrefix)) {
          const { path, value } = JSON.parse(data.slice(recordPrefix.length));
          if (typeof path === 'string' && value && typeof value === 'object') {
            next.set(path, { subject: row.subject, value });
          }
        } else if (data.startsWith(legacyPrefix)) {
          const item = legacyItem(
            row,
            JSON.parse(data.slice(legacyPrefix.length)),
          );
          next.set(`items/${item.id}`, {
            subject: row.subject,
            value: { ...item },
          });
        }
      }
      if (subjects.length < pageSize) break;
    }
    records.clear();
    for (const [path, entry] of next) records.set(path, entry);
  }

  await refresh();

  function archivedCollection() {
    const itemIds = Array.from(records)
      .filter(
        ([path, row]) =>
          path.startsWith('items/') && row.value.collectionId === archivedId,
      )
      .map(([path]) => path.slice('items/'.length));
    if (!itemIds.length && !records.has(archivedFolder)) return undefined;
    const saved = records.get(archivedFolder)?.value;
    return {
      id: archivedId,
      name: 'Archived',
      createdAt: new Date(0).toISOString(),
      ...saved,
      itemIds: [
        ...new Set([
          ...(Array.isArray(saved?.itemIds) ? saved.itemIds : []),
          ...itemIds,
        ]),
      ],
    } satisfies Collection;
  }

  async function write(path: string, value: Record<string, unknown>) {
    const existing = records.get(path);
    const title = [value.title, value.name, path].find(
      (item) => typeof item === 'string' && item,
    ) as string;
    const propVals = {
      [name]: title,
      [description]: recordPrefix + JSON.stringify({ path, value }),
    };
    if (existing) {
      const row = await store.getResource(existing.subject);
      if (row.error) throw new Error('Atomic could not read this inbox row.');
      for (const [property, value] of Object.entries(propVals))
        row.set(property, value);
      await row.save();
    } else {
      const row = await store.newResource({
        parent: tableSubject,
        isA: [rowClassSubject],
        propVals,
      });
      records.set(path, { subject: row.subject, value });
      return;
    }
    records.set(path, { subject: existing.subject, value });
  }

  function fileSubject(path: string) {
    const stored = records.get(path)?.value.fileSubject;
    if (typeof stored === 'string') return stored;
    if (!path.startsWith(originalFilePrefix)) return undefined;
    try {
      return decodeURIComponent(path.slice(originalFilePrefix.length));
    } catch {
      return undefined;
    }
  }

  return {
    refresh,
    declareType() {},
    on(_event: 'change', _handler: (event: unknown) => void) {},
    async getAll(folder: string) {
      const found = Object.fromEntries(
        Array.from(records)
          .filter(([path]) => path.startsWith(folder))
          .map(([path, row]) => [
            path.slice(folder.length),
            structuredClone(row.value),
          ]),
      );
      if (folder === 'collections/') {
        const archive = archivedCollection();
        if (archive) found[archivedId] = { ...archive };
      }
      return found;
    },
    async getObject(path: string) {
      if (path === archivedFolder) return archivedCollection();
      return structuredClone(records.get(path)?.value);
    },
    async storeObject(_type: string, path: string, value: object) {
      await write(path, { ...value });
    },
    async storeFile(mimeType: string, path: string, bytes: ArrayBuffer) {
      if (!store.files?.upload)
        throw new Error(
          'This version of Atomic cannot upload Inbox RS attachments.',
        );
      const filename = path.split('/').pop() || 'Attachment';
      const subject = await store.files.upload(
        new File([bytes], filename, { type: mimeType }),
      );
      await write(path, { fileSubject: subject, mimeType });
    },
    async getFile(path: string) {
      const subject = fileSubject(path);
      if (typeof subject !== 'string') return undefined;
      const bytes = await store.files?.read?.(subject);
      if (bytes)
        return { data: await bytes.arrayBuffer(), mimeType: bytes.type };
    },
    async remove(path: string) {
      const entry = records.get(path);
      if (!entry) return;
      const row = await store.getResource(entry.subject);
      if (row.error) throw new Error('Atomic could not read this inbox row.');
      await row.destroy();
      records.delete(path);
    },
    fileSubject,
  };
}
