import { defineConfig } from 'vite';

// CitadelOS is a plain multi-page static app: every asset path is now
// root-relative (/css/..., /js/..., /apps/...), so serve the files as-is
// with no bundling or path-rewriting middleware.
export default defineConfig({
  appType: 'mpa',
  server: {
    fs: { strict: false },
  },
});
