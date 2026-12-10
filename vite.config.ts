import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// BASE is set by the GitHub Pages workflow (site lives under /inya-observe/)
export default defineConfig({
  base: process.env.BASE ?? '/',
  plugins: [react()],
})
