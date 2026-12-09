/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

/** In dev, fill the placeholders that scripts/prerender.mjs fills at build time. */
function devHtml(): Plugin {
  return {
    name: 'erglon-dev-html',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace('%%LANG%%', 'en')
        .replace('%%PATH%%', '')
        .replace('%%RENDER%%', 'render')
        .replace('<!--app-guard-->', '<script>document.documentElement.classList.add("js")</script>');
    },
  };
}

export default defineConfig(({ isSsrBuild }) => ({
  base: '/',
  // The server build is only entry-server.js for the prerender: public/ (about 50 MB) belongs to dist/ alone.
  publicDir: isSsrBuild ? false : 'public',
  plugins: [react(), tailwindcss(), devHtml()],
  build: {
    outDir: isSsrBuild ? '.ssr' : 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    manifest: isSsrBuild ? false : '.vite/manifest.json',
    assetsInlineLimit: 1024,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: isSsrBuild
      ? { input: resolve(import.meta.dirname, 'src/entry-server.tsx') }
      : {
          input: { main: resolve(import.meta.dirname, 'index.html'), admin: resolve(import.meta.dirname, 'admin/index.html') },
          output: {
            // The shell's strings (i18n/index.ts SHELL_NAMESPACES): one file per language, not five.
            manualChunks(id: string) {
              const m = /\/src\/i18n\/([a-z]{2})\/(common|forms|errors|seo|contact)\.json$/.exec(id);
              return m ? `strings-${m[1]}` : undefined;
            },
          },
        },
  },
  ssr: {
    noExternal: true,
  },
  server: {
    port: Number(process.env.VITE_PORT || 4532),
    strictPort: false,
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.DEV_PHP_PORT || 4531}`, changeOrigin: false },
      '/uploads': { target: `http://127.0.0.1:${process.env.DEV_PHP_PORT || 4531}`, changeOrigin: false },
    },
  },
  preview: { port: 4533, host: '127.0.0.1' },
  // Unit tests only: tests/e2e holds Playwright specs, which Vitest must not load.
  test: { include: ['tests/unit/**/*.test.ts'] },
}));
