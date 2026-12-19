import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Serve the same build at localhost/ or at a GitHub Pages project path.
  base: './',
  plugins: [react(), mode === 'https' ? basicSsl() : undefined].filter(Boolean),
}))
