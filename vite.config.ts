import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { createHash } from 'node:crypto';
import {defineConfig, loadEnv, type Plugin} from 'vite';

// `npm run dev` has no Vercel runtime: serve the functions in /api from the dev server
function devApiFunctions(env: Record<string, string>): Plugin {
  return {
    name: 'dev-api-functions',
    configureServer(server) {
      if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
      if (env.GEMINI_MODEL && !process.env.GEMINI_MODEL) process.env.GEMINI_MODEL = env.GEMINI_MODEL;
      server.middlewares.use('/api/identify-bird', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/identify-bird.ts');
          await mod.default(req, res);
        } catch (err) {
          console.error(err);
          res.statusCode = 500;
          res.end(JSON.stringify({error: 'dev_api_failed'}));
        }
      });
    },
  };
}

function offlineShell(): Plugin {
  return {
    name: 'offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(name => /\.(js|css)$/.test(name)).sort();
      const revision = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 16);
      this.emitFile({
        type: 'asset',
        fileName: 'pwa-shell.js',
        source: `self.PWA_SHELL = ${JSON.stringify({ revision, assets: assets.map(name => `/${name}`) })};`
      });
    }
  };
}

export default defineConfig(({mode}) => {
  return {
    plugins: [react(), tailwindcss(), devApiFunctions(loadEnv(mode, process.cwd(), '')), offlineShell()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
