import { beforeEach, describe, expect, it } from 'vitest';
import type { AtomicResource, AtomicStore } from './atomic-host';
import { createAtomicRows } from './atomic-rows';

const core = 'https://atomicdata.dev/properties/';
const table = 'https://atomic.example/inbox';
const rowClass = 'https://atomic.example/inbox-row';
const oldSubject = 'https://atomic.example/old-note';
const legacyFile = 'https://atomic.example/files/original';
const title = `${core}name`;
const description = `${core}description`;
const props = new Map<string, Record<string, unknown>>();
const blobs = new Map<string, Blob>();

function row(subject: string): AtomicResource {
  const value = props.get(subject);
  if (!value) throw new Error(`Unknown row ${subject}`);
  const draft = { ...value };
  return {
    subject,
    get: (field) => draft[field],
    set: (field, value) => {
      draft[field] = value;
    },
    async save() {
      props.set(subject, draft);
    },
    async destroy() {
      props.delete(subject);
    },
  };
}

const store: AtomicStore = {
  async getData() {
    return { table, rowClass };
  },
  async query({ page, pageSize }) {
    return Array.from(props.keys()).slice(
      page * pageSize,
      (page + 1) * pageSize,
    );
  },
  async getMany(subjects) {
    return subjects.map(row);
  },
  async getResource(subject) {
    return row(subject);
  },
  async newResource({ parent, isA, propVals }) {
    const subject = `${table}/row-${props.size}`;
    props.set(subject, {
      [`${core}parent`]: parent,
      [`${core}isA`]: isA,
      ...propVals,
    });
    return row(subject);
  },
  files: {
    async upload(file) {
      const subject = `${table}/file-${blobs.size}`;
      blobs.set(subject, file);
      return subject;
    },
    async read(subject) {
      return blobs.get(subject);
    },
  },
};

function seed(subject: string, value: Record<string, unknown>) {
  props.set(subject, {
    [`${core}parent`]: table,
    [`${core}isA`]: [rowClass],
    [title]: 'Old item',
    [description]: `inbox-rs-item/v1:${JSON.stringify(value)}`,
  });
}

beforeEach(() => {
  props.clear();
  blobs.clear();
});

describe('Inbox RS Atomic rows', () => {
  it('reads an archived prototype attachment under the same subject and keeps its bytes', async () => {
    seed(oldSubject, {
      body: 'Old note',
      archived: true,
      file: { name: 'draft.txt', subject: legacyFile },
    });
    blobs.set(legacyFile, new Blob(['Draft contents'], { type: 'text/plain' }));
    const rows = await createAtomicRows(store);
    const id = `atomic-${encodeURIComponent(oldSubject)}`;
    const item = await rows.getObject(`items/${id}`);
    expect(item).toMatchObject({
      title: 'Old item',
      fileName: 'draft.txt',
      description: 'Old note',
      type: 'document',
    });
    const collections = await rows.getAll('collections/');
    expect(Object.values(collections)).toEqual([
      expect.objectContaining({ name: 'Archived', itemIds: [id] }),
    ]);
    const file = await rows.getFile(String(item?.filePath));
    expect(new TextDecoder().decode(file?.data)).toBe('Draft contents');
    await rows.storeObject('document', `items/${id}`, {
      ...item,
      title: 'Edited old item',
    });
    expect(props.size).toBe(1);
    expect(props.get(oldSubject)?.[title]).toBe('Edited old item');
    expect(
      await (await createAtomicRows(store)).getObject(`items/${id}`),
    ).toMatchObject({ title: 'Edited old item' });
  });

  it('pages through the full table and reloads file and app records', async () => {
    for (let i = 0; i < 104; i += 1) seed(`${table}/old-${i}`, {});
    const rows = await createAtomicRows(store);
    expect(Object.keys(await rows.getAll('items/'))).toHaveLength(104);
    await rows.storeObject('app-config', 'config/app', { groupsOrder: ['g1'] });
    await rows.storeFile(
      'text/plain',
      'files/new.txt',
      new TextEncoder().encode('New file').buffer,
    );
    const reloaded = await createAtomicRows(store);
    expect(await reloaded.getObject('config/app')).toEqual({
      groupsOrder: ['g1'],
    });
    const file = await reloaded.getFile('files/new.txt');
    expect(new TextDecoder().decode(file?.data)).toBe('New file');
  });
});
