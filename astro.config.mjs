import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

// Pages are prerendered to static HTML for crawlability; the /api/* endpoints
// are served by the Worker at the edge. One deploy target, two rendering modes.
export default defineConfig({
  site: 'https://geomat.vb4r.com',
  output: 'server',
  adapter: cloudflare({ imageService: 'compile' }),
  devToolbar: { enabled: false },
});
