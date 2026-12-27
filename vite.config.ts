import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function normalizeBasePath(raw?: string): string {
  if (!raw || raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(({ command, mode }) => {
  const isDemo = mode === 'demo' || process.env.VITE_APP_ENV === 'demo';
  const defaultBase =
    command === 'build' ? (isDemo ? '/WorkDesk-Gastos/demo/' : '/WorkDesk-Gastos/') : '/';
  const basePath = normalizeBasePath(process.env.VITE_BASE_PATH || defaultBase);
  const buildId = process.env.VITE_BUILD_ID || new Date().toISOString();
  const cacheId = isDemo ? 'workdesk-gastos-demo' : 'workdesk-gastos-prod';

  return {
    base: basePath,
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
      __APP_CACHE_ID__: JSON.stringify(cacheId),
    },
    plugins: [
      react(),
      {
        name: 'emit-version-json',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({
              buildId,
              environment: isDemo ? 'demo' : 'production',
            }),
          });
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icon.svg', 'icon-maskable.svg'],
        manifest: {
          name: isDemo ? 'WorkDesk Gastos (Prueba)' : 'WorkDesk Gastos',
          short_name: isDemo ? 'Gastos Demo' : 'Gastos',
          description:
            'Control de gastos en terreno (Materiales y Maquinarias) con escaneo IA sincronizado con WorkDesk',
          theme_color: '#F5F5F7',
          background_color: '#F5F5F7',
          display: 'standalone',
          start_url: basePath,
          scope: basePath,
          icons: [
            {
              src: 'icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
            {
              src: 'icon-maskable.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cacheId,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          globIgnores: ['**/version.json', '**/LocalGastosRepository-*.js'],
          navigateFallbackDenylist: isDemo ? [] : [new RegExp(`^${basePath}demo(?:/|$)`)],
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (!normalized.includes('/node_modules/')) return undefined;
            if (normalized.includes('/node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
