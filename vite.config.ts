import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { localData } from './server/plugin.ts'

export default defineConfig({
  base: './', // o GitHub Pages serve o site dentro de uma pasta
  plugins: [react(), localData()],
  server: { host: 'localhost', watch: { ignored: ['**/data/**', '**/graft/**'] } },
})
