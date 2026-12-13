import { defineConfig, passthroughImageService } from 'astro/config'
import base from './astro.config.mjs'

// Compile the same Astro pages for the online library, outside the public asset directory.
const name = 'portfolio-online'
export default defineConfig({
  ...base,
  output: 'server',
  outDir: './.online',
  image: { service: passthroughImageService() },
  adapter: {
    name,
    hooks: {
      'astro:config:done': ({ setAdapter }) =>
        setAdapter({
          name,
          entrypointResolution: 'auto',
          serverEntrypoint: new URL('./online/render.mjs', import.meta.url),
          supportedAstroFeatures: {
            serverOutput: 'stable',
            hybridOutput: 'stable',
            staticOutput: 'stable',
            sharpImageService: 'unsupported',
          },
        }),
    },
  },
  vite: { ...base.vite, ssr: { noExternal: true } },
})
