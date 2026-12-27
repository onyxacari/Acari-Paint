import { readFileSync } from 'node:fs'
import { type Plugin, defineConfig, mergeConfig } from 'vite'
import base from './vite.config.ts'

/** Builds the whole app into one HTML file that opens from disk: npm run build:file */
const single: Plugin = {
  name: 'single-file',
  enforce: 'post',
  transformIndexHtml: {
    order: 'pre',
    handler: html => html.replace('/src/main.ts', '/src/file/main.ts').replace(/ *<link rel="(apple-touch-icon|manifest|preload)".*\n/g, '')
      .replace('/icon.svg', `data:image/svg+xml;base64,${readFileSync('client/public/icon.svg').toString('base64')}`),
  },
  generateBundle(_, bundle) {
    const page = bundle['index.html']
    if (page?.type !== 'asset') throw new Error('No page was built')
    let html = String(page.source)
    for (const [name, f] of Object.entries(bundle)) {
      if (f === page) continue
      const at = name.replaceAll('.', '\\.')
      if (f.type === 'chunk') {
        html = html.replace(new RegExp(` *<script[^>]*${at}[^>]*></script>\n?`), '')
          .replace('</body>', () => `<script type="module">${f.code.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--')}</script>\n</body>`)
      } else if (name.endsWith('.css')) html = html.replace(new RegExp(`<link rel="stylesheet"[^>]*${at}[^>]*>`), () => `<style>${String(f.source)}</style>`)
      else throw new Error(`${name} was not inlined`)
      delete bundle[name]
    }
    page.source = html
    page.fileName = 'Acari-Paint.html'
  },
}
export default mergeConfig(base, defineConfig({
  mode: 'file',
  publicDir: false,
  plugins: [single],
  resolve: { alias: [{ find: /^node:.+$/, replacement: new URL('client/src/file/node.ts', import.meta.url).pathname.replace(/^\/(?=\w:)/, '').replaceAll('%20', ' ') }] },
  build: { outDir: '../download', assetsInlineLimit: 1 << 30, cssCodeSplit: false, modulePreload: false },
}))
