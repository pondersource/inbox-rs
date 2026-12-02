import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import pkg from './package.json';

const root = fileURLToPath(new URL('.', import.meta.url));
const webSource = resolve(root, 'src');
const output = resolve(root, '../../dist/atomic');
const fileName = 'inbox-rs-0.2.0.js';

export default defineConfig({
  root,
  publicDir: false,
  plugins: [
    {
      name: 'inbox-rs-atomic-host',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === 'remotestorage-widget')
          return '\0atomic-no-storage-widget';
        if (source === '@xenova/transformers')
          return '\0atomic-no-transcription';
        if (!importer?.startsWith(webSource)) return;
        if (source === './rs' || /\/lib\/rs$/.test(source)) {
          return resolve(webSource, 'lib/rs-atomic.ts');
        }
      },
      load(id) {
        if (id === '\0atomic-no-storage-widget')
          return 'export default undefined;';
        if (id === '\0atomic-no-transcription')
          return 'export const env = {}; export function pipeline() { throw new Error("Transcription requires the hosted Inbox RS app."); }';
      },
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          const script = bundle[fileName];
          const css = Object.values(bundle).find(
            (file) => file.type === 'asset' && file.fileName.endsWith('.css'),
          );
          if (
            !script ||
            script.type !== 'chunk' ||
            !css ||
            css.type !== 'asset'
          ) {
            throw new Error(
              `Inbox RS Atomic build must contain its application and styles (${Object.keys(bundle).join(', ')})`,
            );
          }
          if (Object.keys(bundle).length !== 2)
            throw new Error('Unexpected non-inline Atomic build assets');
          script.code = `const styles = document.createElement('style');\nstyles.textContent = ${JSON.stringify(css.source)};\ndocument.head.append(styles);\n${script.code}`;
          delete bundle[css.fileName];
          if (Buffer.byteLength(script.code) > 4 * 1024 * 1024)
            throw new Error('Inbox RS Atomic bundle exceeds the release limit');
        },
      },
    },
    svelte(),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __STAGING__: 'false',
  },
  build: {
    target: 'es2022',
    outDir: output,
    emptyOutDir: true,
    assetsInlineLimit: () => true,
    lib: {
      entry: resolve(webSource, 'atomic.ts'),
      formats: ['es'],
      fileName: () => fileName,
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
