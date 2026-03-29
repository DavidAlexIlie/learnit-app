import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'fs'

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'))

export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist' },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __UPDATE_REPO__:  JSON.stringify(pkg.updateRepo || ''),
  },
})
