// @vitest-environment jsdom
import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noticeReplaced, resolveConflict } from './conflict-notice';
import { dismissToast, showToast, toast } from './toast';

describe('resolveConflict', () => {
  const base = { title: 'a', body: 'b', tags: ['x', 'y'], boardColumns: {} };

  it('keeps edits to different fields and lists of both devices', () => {
    expect(
      resolveConflict(
        { ...base, title: 'mine', tags: ['x', 'm'], boardColumns: { s: '1' } },
        {
          ...base,
          body: 'theirs',
          tags: ['x', 'y', 't'],
          boardColumns: { r: '2' },
        },
        base,
      ),
    ).toEqual({
      value: {
        title: 'mine',
        body: 'theirs',
        tags: ['x', 't', 'm'],
        boardColumns: { s: '1', r: '2' },
      },
      save: true,
      replaced: false,
    });
  });

  it('takes the version on the storage when both changed the same field', () => {
    const remote = { ...base, body: 'theirs' };
    expect(
      resolveConflict({ ...base, title: 'm', body: 'mine' }, remote, base),
    ).toEqual({ value: remote, save: false, replaced: true });
  });

  it('is quiet about fields that the app fills in on its own', () => {
    const remote = { ...base, eventEtag: '2' };
    expect(resolveConflict({ ...base, eventEtag: '1' }, remote, base)).toEqual({
      value: remote,
      save: false,
      replaced: false,
    });
  });

  it('takes the version on the storage when the base is unknown', () => {
    expect(resolveConflict(base, { title: 'b' }, undefined)).toEqual({
      value: { title: 'b' },
      save: false,
      replaced: true,
    });
    expect(resolveConflict(base, { ...base }, undefined).replaced).toBe(false);
  });

  it('follows a deletion on the storage, and undoes one made here', () => {
    expect(resolveConflict(base, undefined, base)).toEqual({
      value: null,
      save: false,
      replaced: true,
    });
    expect(resolveConflict(false, base, base)).toEqual({
      value: base,
      save: false,
      replaced: true,
    });
  });
});

describe('noticeReplaced', () => {
  afterEach(dismissToast);

  it('collects several replaced edits in one notice', () => {
    const [first, second] = [vi.fn(async () => {}), vi.fn(async () => {})];
    noticeReplaced({ message: 'One', restore: first });
    expect(get(toast)).toMatchObject({
      message: 'One',
      action: { label: 'Use my version' },
    });
    noticeReplaced({ message: 'Two', restore: second });
    expect(get(toast)?.message).toContain('2 of your changes');
    get(toast)?.action?.run();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();

    showToast('Something else');
    noticeReplaced({ message: 'Three' });
    expect(get(toast)?.message).toBe('Three');
    expect(get(toast)?.action).toBeUndefined();
  });
});
