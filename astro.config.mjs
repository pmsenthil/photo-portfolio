// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  // Change this to your real domain once you have one
  site: 'https://example.com',
  // Plain static HTML output: no server, nothing to hack
  output: 'static',
  image: {
    // Re-encodes photos on build; metadata such as GPS is not copied to the web versions
    service: { entrypoint: 'astro/assets/services/sharp' },
  },
});
