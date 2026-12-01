import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'

function swVersionStamp() {
  return {
    name: 'sw-version-stamp',
    closeBundle() {
      const swPath = path.resolve(process.cwd(), 'dist/sw.js')
      const assetsDir = path.resolve(process.cwd(), 'dist/assets')
      if (fs.existsSync(swPath)) {
        const version = `v5-${Date.now()}`
        let content = fs.readFileSync(swPath, 'utf8')
        content = content.replace(
          /const CACHE_VERSION = ['"][^'"]+['"];/,
          `const CACHE_VERSION = '${version}';`
        )
        if (fs.existsSync(assetsDir)) {
          const assetEntries = fs
            .readdirSync(assetsDir)
            .filter((f) => !f.endsWith('.map'))
            .map((f) => `'${`/assets/${f}`}'`)
            .join(',\n  ')
          content = content.replace('/* __PRECACHE_ASSETS__ */', assetEntries)
        }
        fs.writeFileSync(swPath, content)
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), swVersionStamp()],
  resolve: {
    dedupe: [
      'firebase',
      '@firebase/app',
      '@firebase/firestore',
      '@firebase/database',
      '@firebase/analytics',
    ],
  },
  optimizeDeps: {
    include: [
      'firebase/app',
      'firebase/firestore',
      'firebase/database',
      'firebase/analytics',
    ],
  },
})
