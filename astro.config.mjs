import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://pmsenthilphotography.com',
  output: 'static',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
})
