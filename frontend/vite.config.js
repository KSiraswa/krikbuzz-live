import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter(file => file.startsWith('assets/')).map(file => '/' + file)
      const template = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
      const version = createHash('sha256').update(template).update(JSON.stringify(assets))
        .update(String(bundle['index.html']?.source)).digest('hex').slice(0, 16)
      this.emitFile({ type: 'asset', fileName: 'sw.js',
        source: template.replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(assets)) })
    },
  }],
  server: {
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:5000', ws: true },
      '/api/live': { target: 'ws://127.0.0.1:5000', ws: true },
      '/api': 'http://127.0.0.1:5000',
    },
  },
})
