import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const backendUrl = process.env.VITE_BACKEND_URL || 'http://127.0.0.1:4000';

/**
 * Injects a <link rel="preload"> tag for the self-hosted Latin variable font
 * in production builds so typography renders immediately with zero CDN calls.
 */
function preloadPrimaryFont(): Plugin {
  return {
    name: 'rsg-preload-primary-font',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const fontAsset = Object.keys(ctx.bundle).find((key) =>
          /plus-jakarta-sans-latin-wght-normal.*\.woff2$/i.test(key)
        );
        if (!fontAsset) return html;
        const href = fontAsset.startsWith('/') ? fontAsset : `/${fontAsset}`;
        const tag = `    <link rel="preload" as="font" type="font/woff2" href="${href}" crossorigin />\n`;
        return html.replace('</head>', `${tag}  </head>`);
      },
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadPrimaryFont()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    watch: {
      usePolling: true,
      interval: 800,
    },
    proxy: {
      // ONLY /api is proxied — strips /api prefix before forwarding to backend.
      '/api': {
        target: backendUrl,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // Proxy static uploads to backend server
      '/uploads': {
        target: backendUrl,
        changeOrigin: true,
      },
    },
  },
});
