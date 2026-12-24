import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
export default {
  root: 'apps/web',
  plugins: [tailwindcss()],
  resolve: {alias: {'@':resolve('apps/web')}},
  build: {outDir:resolve('dist/web'),emptyOutDir:true}
}
