export interface AtomicResource {
  subject: string;
  error?: string;
  get(property: string): unknown;
  set(property: string, value: string): void;
  save(): Promise<unknown>;
  destroy(): Promise<unknown>;
}

export interface AtomicStore {
  getData(): Promise<{ table?: string; rowClass?: string }>;
  query(args: {
    property: string;
    value: string;
    page: number;
    pageSize: number;
  }): Promise<string[]>;
  getMany(subjects: string[]): Promise<AtomicResource[]>;
  getResource(subject: string): Promise<AtomicResource>;
  newResource(args: {
    parent: string;
    isA: string[];
    propVals: Record<string, string>;
  }): Promise<AtomicResource>;
  files?: {
    upload(file: File): Promise<string>;
    read(subject: string): Promise<Blob | undefined>;
  };
  ui?: {
    openResource?(subject: string): Promise<true>;
    download?(blob: Blob, name: string): Promise<void>;
    share?(subject: string): Promise<true>;
    openExternal?(url: string): Promise<boolean>;
    getPreferences?(): Promise<Record<string, string>>;
    setPreference?(key: string, value: string | null): Promise<void>;
    getAppLaunchInfo?(): Promise<{
      url: string;
      query: Record<string, string>;
    }>;
    fetchPublicDocument?(
      url: string,
    ): Promise<{ text: string; url: string } | null>;
  };
}

let host: AtomicStore | undefined;
const preferences = new Map<string, string>();

export function atomicHost() {
  return host;
}

export function setAtomicHost(store: AtomicStore) {
  host = store;
}

export async function restorePreferences() {
  const saved = await host?.ui?.getPreferences?.().catch(() => undefined);
  for (const [key, value] of Object.entries(saved ?? {})) {
    preferences.set(key, value);
  }
}

export async function openAtomicAttachment(
  path: string,
  action: 'openResource' | 'share',
) {
  const ui = host?.ui;
  if (!ui) return false;
  const { atomicAttachmentSubject } = await import('./rs-atomic');
  const subject = atomicAttachmentSubject(path);
  if (!subject || !ui[action]) return false;
  await ui[action](subject);
  return true;
}

export function getPreference(key: string) {
  if (host) return preferences.get(key) ?? null;
  return localStorage.getItem(key);
}

export function setPreference(key: string, value: string) {
  if (!host) {
    localStorage.setItem(key, value);
    return;
  }
  if (preferences.get(key) === value) return;
  preferences.set(key, value);
  void host.ui?.setPreference?.(key, value).catch(() => undefined);
}

export function removePreference(key: string) {
  if (!host) {
    localStorage.removeItem(key);
    return;
  }
  preferences.delete(key);
  void host.ui?.setPreference?.(key, null).catch(() => undefined);
}
