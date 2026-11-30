import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Configuração do Vite.
 *
 * base: './' — o app é publicado na raiz (Vercel/Netlify) e também em
 * subpastas (GitHub Pages). Caminhos relativos funcionam nos dois casos.
 */
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2020',
    // html2pdf, SheetJS e PDF.js são pesados e carregados sob demanda.
    chunkSizeWarningLimit: 1600,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // O registro é feito em src/pwa.js via virtual:pwa-register.
      injectRegister: null,
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Juntar PDFs — PDF, imagens, Word e Excel',
        short_name: 'Juntar PDFs',
        description:
          'Combine PDFs, imagens, documentos do Word e planilhas do Excel em um único PDF, direto no navegador e sem enviar arquivos para servidores.',
        lang: 'pt-BR',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#4338ca',
        background_color: '#f4f6fb',
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Pré-cache de TODOS os arquivos do build, inclusive os chunks que só
        // são baixados quando o usuário adiciona um Word/Excel/imagem.
        globPatterns: ['**/*.{js,mjs,css,html,webmanifest,png,svg,ico,woff,woff2,ttf,pfb,bcmap,wasm}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
