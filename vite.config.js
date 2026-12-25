import { defineConfig } from 'vite';

// The app is plain HTML/CSS/JS that references its original hosting layout
// (/webui/... and /webos/...), while the files live at the project root.
// Serve it as-is (no bundling) and rewrite those prefixes to the real files.
export default defineConfig({
  appType: 'mpa',
  server: {
    fs: { strict: false },
  },
  plugins: [
    {
      name: 'citadelos-webui-paths',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url) return next();
          let pathname = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
          let rewritten = null;
          if (pathname.startsWith('/webui/os/')) rewritten = pathname.slice('/webui/os/'.length);
          else if (pathname.startsWith('/webui/')) rewritten = pathname.slice('/webui/'.length);
          else if (pathname.startsWith('/webos/')) rewritten = pathname.slice('/webos/'.length);
          if (rewritten) req.url = '/' + rewritten + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '');
          next();
        });
      },
    },
  ],
});
