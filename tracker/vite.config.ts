import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/murdough-matrix/tracker/',
  plugins: [react()],
})
