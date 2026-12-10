import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Served by the Tallytale service under /landing/, next to the app at /.
  base: '/landing/',
  plugins: [react()],
})
