import { mount, unmount } from 'svelte';
import {
  type AtomicStore,
  getPreference,
  restorePreferences,
  setAtomicHost,
} from './lib/atomic-host';
import './styles/global.css';
import { getLayout, layout } from './lib/layout';
import { connectAtomic } from './lib/rs-atomic';
import { applyTheme, isAccent } from './lib/theme';
import Root from './Root.svelte';

const hosted = 'https://inbox-rs.pondersource.com';

export async function view({
  root,
  store,
}: {
  root: HTMLElement;
  store: AtomicStore;
}) {
  setAtomicHost(store);
  await restorePreferences();
  layout.set(getLayout());
  const accent = getPreference('inbox-rs:accent');
  const theme = getPreference('inbox-rs:theme');
  applyTheme(
    isAccent(accent) ? accent : 'indigo',
    theme === 'light' || theme === 'dark' ? theme : 'system',
  );
  await connectAtomic(store);

  const abort = new AbortController();
  root.addEventListener(
    'click',
    (event) => {
      const anchor = (
        event.target as Element | null
      )?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || event.defaultPrevented) return;
      const href = anchor.getAttribute('href');
      if (!href) return;
      if (href.startsWith('#/')) {
        event.preventDefault();
        window.dispatchEvent(
          new CustomEvent('inbox-rs:route', { detail: href }),
        );
        return;
      }
      let url: URL;
      try {
        url = new URL(href, hosted);
      } catch {
        return;
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
      event.preventDefault();
      if (store.ui?.openExternal) {
        void store.ui.openExternal(url.href).catch(() => undefined);
      } else {
        const address = document.createElement('input');
        address.setAttribute('aria-label', 'External address');
        address.readOnly = true;
        address.value = url.href;
        anchor.after(address);
        address.select();
        address.addEventListener('blur', () => address.remove(), {
          once: true,
        });
      }
    },
    { signal: abort.signal },
  );
  root.id = 'app';
  const app = mount(Root, { target: root });

  return () => {
    abort.abort();
    void unmount(app);
  };
}
