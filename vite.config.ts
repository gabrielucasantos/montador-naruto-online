import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { localData } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), localData()],
  server: { host: 'localhost', watch: { ignored: ['**/data/**', '**/graft/**'] } },
})
