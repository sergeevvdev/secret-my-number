import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig(({ mode }) => ({
  plugins:
    mode === 'prototype'
      ? [
          viteSingleFile(),
          {
            name: 'standalone-entry',
            transformIndexHtml: {
              order: 'pre',
              handler: (html) =>
                html
                  .replace('/src/entry.tsx', '/src/main.tsx')
                  .replace(/<link[^>]+(?:manifest|apple-touch-icon)[^>]+>/g, ''),
            },
          },
        ]
      : [
          {
            name: 'offline-shell',
            generateBundle(_options, bundle) {
              const files = [
                '/index.html',
                '/manifest.webmanifest',
                '/card-192.png',
                '/card-512.png',
                ...Object.keys(bundle)
                  .filter((f) => f.startsWith('assets/'))
                  .map((f) => '/' + f),
              ];
              const template = readFileSync('server/sw-template.js', 'utf8');
              const hash = createHash('sha256')
                .update(template + files.join(' '))
                .digest('hex')
                .slice(0, 12);
              this.emitFile({
                type: 'asset',
                fileName: 'sw.js',
                source: template
                  .replace('__VERSION__', hash)
                  .replace('__ASSETS__', JSON.stringify(files)),
              });
            },
          },
        ],
  publicDir: mode === 'prototype' ? false : 'public',
}));
