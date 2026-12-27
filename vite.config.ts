import { defineConfig } from 'vite'

/** Lengths in the stylesheet are in retro pixels: 1px there is a hundredth of a rem, and unit.ts sets the rem. PX stays a real pixel. */
const retro = {
  postcssPlugin: 'retro-px',
  Declaration(d: { value: string }) {
    if (d.value.includes('px') && !d.value.includes('url(')) d.value = d.value.replace(/(?<![\w.#-])(-?\d*\.?\d+)px\b/g, (_, n: string) => +n ? `${+(+n / 100).toFixed(5)}rem` : '0')
  },
}
export default defineConfig({
  root: 'client',
  // Only VITE_ settings from the project's .env reach the browser.
  envDir: '..',
  css: { postcss: { plugins: [retro] } },
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } } },
})
