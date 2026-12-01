import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'

function swVersionStamp() {
  return {
    name: 'sw-version-stamp',
    closeBundle() {
      const swPath = path.resolve(process.cwd(), 'dist/sw.js')
      if (fs.existsSync(swPath)) {
        const version = `v5-${Date.now()}`
        const content = fs.readFileSync(swPath, 'utf8')
        fs.writeFileSync(
          swPath,
          content.replace(/const CACHE_VERSION = ['"][^'"]+['"];/, `const CACHE_VERSION = '${version}';`)
        )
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
