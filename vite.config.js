import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
