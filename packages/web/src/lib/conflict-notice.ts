import { ARTICLE_FIELDS } from '@inbox-rs/rs-module';
import { derived, get, writable } from 'svelte/store';
import {
  type Doc,
  isDoc,
  mergeConflict,
  mergeStringLists,
  same,
} from './merge-conflict';
import { showToast, toast } from './toast';

/**
 * What to do when remoteStorage put another device's version of a document
 * in place of ours (a `conflict` change event).
 */
export type ConflictOutcome = {
  /** What to show now; null when the document was deleted elsewhere. */
  value: Doc | null;
  /** `value` holds changes of ours that the storage does not have yet. */
  save: boolean;
  /** Our edit is no longer visible, so the person has to be told. */
  replaced: boolean;
};

/** Fields the app fills in on its own. When both devices did, take theirs. */
const QUIET_KEYS = new Set([
  ...ARTICLE_FIELDS,
  'articleChecked',
  '_migrateVersion',
  'completedAt',
  'archivedAt',
  'favicon',
  'ogImage',
  'imageGone',
  'siteName',
  'filePath',
  'mimeType',
  'thumbPath',
  'thumbMimeType',
  'duration',
  'transcribed',
  'eventUrl',
  'eventEtag',
  'calendarSync',
  'importedAt',
  'calendarCreatedAt',
  'calendarChangedAt',
]);

const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((entry) => typeof entry === 'string');

/**
 * Edits to different fields are both kept, and so are entries added to or
 * removed from the same list (tags, the cards in a collection). Of the fields
 * the app fills in on its own, the storage's value stays. When both
 * devices changed the same field, the version on the storage wins as a whole.
 */
export function resolveConflict(
  local: unknown,
  remote: unknown,
  base: unknown,
): ConflictOutcome {
  if (!isDoc(remote))
    return { value: null, save: false, replaced: isDoc(local) };
  // Deleted here, edited elsewhere: the document is back.
  if (!isDoc(local)) return { value: remote, save: false, replaced: true };
  const theirs = { value: remote, save: false };
  // Without the version before both, there is no telling who changed what.
  if (!isDoc(base)) return { ...theirs, replaced: !same(local, remote) };

  const mine = { ...local };
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const was = base[key];
    if (same(local[key], remote[key])) continue;
    if (same(local[key], was) || same(remote[key], was)) continue;
    if (QUIET_KEYS.has(key)) {
      mine[key] = remote[key];
      continue;
    }
    if (isDoc(local[key]) && isDoc(remote[key])) {
      const inner = resolveConflict(local[key], remote[key], was ?? {});
      if (inner.replaced) return { ...theirs, replaced: true };
      mine[key] = inner.value;
      continue;
    }
    const lists = [local[key] ?? [], remote[key] ?? [], was ?? []];
    if (!lists.every(isStringList)) return { ...theirs, replaced: true };
    const [ours, others, before] = lists;
    mine[key] = mergeStringLists(ours, others, before);
  }
  const value = mergeConflict(mine, remote, base);
  return { value, save: !same(value, remote), replaced: false };
}

/**
 * How often each card's edit was replaced. An open editor watches this, to
 * drop text that was based on the replaced version instead of saving it.
 */
export const replacedCards = writable<Record<string, number>>({});

export function markCardReplaced(id: string): void {
  replacedCards.update((all) => ({ ...all, [id]: (all[id] ?? 0) + 1 }));
}

/** For an editor that opens now: whether its card was replaced since. */
export function watchReplaced(id: string) {
  let seen = get(replacedCards)[id] ?? 0;
  return {
    count: derived(replacedCards, (all) => all[id] ?? 0),
    /** True once after each time the card was replaced. */
    take(): boolean {
      const now = get(replacedCards)[id] ?? 0;
      const changed = now !== seen;
      seen = now;
      return changed;
    },
  };
}

type Replaced = { message: string; restore?: () => Promise<unknown> };

const NOTICE_MS = 15_000;
let shown: { toastId: number; entries: Replaced[] } | null = null;

/** Tell the person, in one notice however many edits were replaced. */
export function noticeReplaced(entry: Replaced): void {
  const visible = shown && get(toast)?.id === shown.toastId;
  const entries = [...(visible && shown ? shown.entries : []), entry];
  const restores = entries.flatMap((e) => (e.restore ? [e.restore] : []));
  const many = entries.length > 1;
  const message = many
    ? `${entries.length} of your changes were also changed on another device. Those versions are shown now.`
    : entry.message;
  const action = restores.length
    ? {
        label: many ? 'Use my versions' : 'Use my version',
        run: () => {
          Promise.all(restores.map((restore) => restore())).catch((error) => {
            console.error('[inbox] could not put an edit back:', error);
            showToast('Couldn’t save your version');
          });
        },
      }
    : undefined;
  showToast(message, action, NOTICE_MS);
  shown = { toastId: get(toast)?.id ?? 0, entries };
}
