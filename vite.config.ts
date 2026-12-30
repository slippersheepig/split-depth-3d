import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Prevents Vite SPA fallback from serving index.html (HTTP 200) for missing
 * static files under /models/ or /ort/ (e.g. optional config JSON probes).
 */
function strictStaticAssetsPlugin(): Plugin {
  const checkStaticAsset = (
    url: string | undefined,
    publicDir: string,
  ): boolean => {
    if (!url) return true;
    const cleanPath = decodeURIComponent(url.split('?')[0]);
    if (cleanPath.startsWith('/models/') || cleanPath.startsWith('/ort/')) {
      const targetFile = path.join(publicDir, cleanPath);
      if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
        return false;
      }
    }
    return true;
  };

  return {
    name: 'strict-offline-static-assets',
    configureServer(server) {
      const publicDir = server.config.publicDir;
      server.middlewares.use((req, res, next) => {
        if (!checkStaticAsset(req.url, publicDir)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Not Found');
          return;
        }
        next();
      });
    },
    configurePreviewServer(server) {
      const outDir = path.resolve(
        server.config.root,
        server.config.build.outDir,
      );
      server.middlewares.use((req, res, next) => {
        if (!checkStaticAsset(req.url, outDir)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Not Found');
          return;
        }
        next();
      });
    },
  };
}

const crossOriginIsolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react(), tailwindcss(), strictStaticAssetsPlugin()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['@huggingface/transformers', 'onnxruntime-web'],
  },
  server: {
    headers: crossOriginIsolationHeaders,
  },
  preview: {
    headers: crossOriginIsolationHeaders,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
