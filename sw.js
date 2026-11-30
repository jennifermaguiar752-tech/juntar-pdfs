/**
 * Service Worker do Juntar PDFs.
 *
 * - Pré-cache: todos os arquivos do app e das bibliotecas (lista gerada por
 *   scripts/build-precache.mjs) para funcionar 100% offline após o 1º acesso.
 * - Navegação: responde com o index.html em cache (app shell).
 * - Demais recursos: cache primeiro, rede como reserva, guardando o que faltar.
 *
 * A versão do cache muda junto com o hash do conteúdo (npm run build), o que
 * faz o navegador instalar o novo Service Worker e limpar o cache antigo.
 */

'use strict';

/* BUILD:VERSION:START */
const CACHE_VERSION = 'd8e0eaa3d3d1';
/* BUILD:VERSION:END */

const CACHE_PREFIX = 'juntar-pdfs-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

/* BUILD:FILES:START */
const PRECACHE_FILES = [
  './css/styles.css',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/favicon-96.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './index.html',
  './js/app.js',
  './manifest.json',
  './vendor/Sortable.min.js',
  './vendor/pdf-lib.min.js',
  './vendor/pdfjs/cmaps/78-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/78-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/78-H.bcmap',
  './vendor/pdfjs/cmaps/78-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/78-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/78-V.bcmap',
  './vendor/pdfjs/cmaps/78ms-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/78ms-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/83pv-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/90ms-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/90ms-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/90msp-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/90msp-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/90pv-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/90pv-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/Add-H.bcmap',
  './vendor/pdfjs/cmaps/Add-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/Add-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/Add-V.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-0.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-1.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-3.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-4.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-5.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-6.bcmap',
  './vendor/pdfjs/cmaps/Adobe-CNS1-UCS2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-0.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-1.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-3.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-4.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-5.bcmap',
  './vendor/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-0.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-1.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-3.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-4.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-5.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-6.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Korea1-0.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Korea1-1.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Korea1-2.bcmap',
  './vendor/pdfjs/cmaps/Adobe-Korea1-UCS2.bcmap',
  './vendor/pdfjs/cmaps/B5-H.bcmap',
  './vendor/pdfjs/cmaps/B5-V.bcmap',
  './vendor/pdfjs/cmaps/B5pc-H.bcmap',
  './vendor/pdfjs/cmaps/B5pc-V.bcmap',
  './vendor/pdfjs/cmaps/CNS-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/CNS-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/CNS1-H.bcmap',
  './vendor/pdfjs/cmaps/CNS1-V.bcmap',
  './vendor/pdfjs/cmaps/CNS2-H.bcmap',
  './vendor/pdfjs/cmaps/CNS2-V.bcmap',
  './vendor/pdfjs/cmaps/ETHK-B5-H.bcmap',
  './vendor/pdfjs/cmaps/ETHK-B5-V.bcmap',
  './vendor/pdfjs/cmaps/ETen-B5-H.bcmap',
  './vendor/pdfjs/cmaps/ETen-B5-V.bcmap',
  './vendor/pdfjs/cmaps/ETenms-B5-H.bcmap',
  './vendor/pdfjs/cmaps/ETenms-B5-V.bcmap',
  './vendor/pdfjs/cmaps/EUC-H.bcmap',
  './vendor/pdfjs/cmaps/EUC-V.bcmap',
  './vendor/pdfjs/cmaps/Ext-H.bcmap',
  './vendor/pdfjs/cmaps/Ext-RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/Ext-RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/Ext-V.bcmap',
  './vendor/pdfjs/cmaps/GB-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GB-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/GB-H.bcmap',
  './vendor/pdfjs/cmaps/GB-V.bcmap',
  './vendor/pdfjs/cmaps/GBK-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GBK-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/GBK2K-H.bcmap',
  './vendor/pdfjs/cmaps/GBK2K-V.bcmap',
  './vendor/pdfjs/cmaps/GBKp-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GBKp-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/GBT-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GBT-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/GBT-H.bcmap',
  './vendor/pdfjs/cmaps/GBT-V.bcmap',
  './vendor/pdfjs/cmaps/GBTpc-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GBTpc-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/GBpc-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/GBpc-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/H.bcmap',
  './vendor/pdfjs/cmaps/HKdla-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKdla-B5-V.bcmap',
  './vendor/pdfjs/cmaps/HKdlb-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKdlb-B5-V.bcmap',
  './vendor/pdfjs/cmaps/HKgccs-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKgccs-B5-V.bcmap',
  './vendor/pdfjs/cmaps/HKm314-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKm314-B5-V.bcmap',
  './vendor/pdfjs/cmaps/HKm471-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKm471-B5-V.bcmap',
  './vendor/pdfjs/cmaps/HKscs-B5-H.bcmap',
  './vendor/pdfjs/cmaps/HKscs-B5-V.bcmap',
  './vendor/pdfjs/cmaps/Hankaku.bcmap',
  './vendor/pdfjs/cmaps/Hiragana.bcmap',
  './vendor/pdfjs/cmaps/KSC-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/KSC-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/KSC-H.bcmap',
  './vendor/pdfjs/cmaps/KSC-Johab-H.bcmap',
  './vendor/pdfjs/cmaps/KSC-Johab-V.bcmap',
  './vendor/pdfjs/cmaps/KSC-V.bcmap',
  './vendor/pdfjs/cmaps/KSCms-UHC-H.bcmap',
  './vendor/pdfjs/cmaps/KSCms-UHC-HW-H.bcmap',
  './vendor/pdfjs/cmaps/KSCms-UHC-HW-V.bcmap',
  './vendor/pdfjs/cmaps/KSCms-UHC-V.bcmap',
  './vendor/pdfjs/cmaps/KSCpc-EUC-H.bcmap',
  './vendor/pdfjs/cmaps/KSCpc-EUC-V.bcmap',
  './vendor/pdfjs/cmaps/Katakana.bcmap',
  './vendor/pdfjs/cmaps/NWP-H.bcmap',
  './vendor/pdfjs/cmaps/NWP-V.bcmap',
  './vendor/pdfjs/cmaps/RKSJ-H.bcmap',
  './vendor/pdfjs/cmaps/RKSJ-V.bcmap',
  './vendor/pdfjs/cmaps/Roman.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UCS2-H.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UCS2-V.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF16-H.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF16-V.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF8-H.bcmap',
  './vendor/pdfjs/cmaps/UniCNS-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UCS2-H.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UCS2-V.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF16-H.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF16-V.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF8-H.bcmap',
  './vendor/pdfjs/cmaps/UniGB-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UCS2-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UCS2-HW-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UCS2-HW-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UCS2-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF16-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF16-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF8-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF16-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF16-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF8-H.bcmap',
  './vendor/pdfjs/cmaps/UniJIS2004-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/UniJISPro-UCS2-HW-V.bcmap',
  './vendor/pdfjs/cmaps/UniJISPro-UCS2-V.bcmap',
  './vendor/pdfjs/cmaps/UniJISPro-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/UniJISX0213-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniJISX0213-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniJISX02132004-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniJISX02132004-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UCS2-H.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UCS2-V.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF16-H.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF16-V.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF32-H.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF32-V.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF8-H.bcmap',
  './vendor/pdfjs/cmaps/UniKS-UTF8-V.bcmap',
  './vendor/pdfjs/cmaps/V.bcmap',
  './vendor/pdfjs/cmaps/WP-Symbol.bcmap',
  './vendor/pdfjs/pdf.min.mjs',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './vendor/pdfjs/standard_fonts/FoxitDingbats.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixed.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedBold.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerif.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifBold.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSymbol.pfb',
  './vendor/pdfjs/standard_fonts/LiberationSans-Bold.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-Italic.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf',
];
/* BUILD:FILES:END */

/* -------------------------------------------------------------------------- */

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Cada arquivo é guardado individualmente: um 404 isolado (ou um recurso
    // opcional) não impede a instalação do restante do app.
    await Promise.all(PRECACHE_FILES.map(async (url) => {
      try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response.ok) await cache.put(url, response);
      } catch (error) {
        console.warn('[SW] Falha ao pré-cachear', url, error);
      }
    }));

    // Ativa imediatamente a nova versão.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );

    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navegação (inclusive ao abrir o app offline)
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('./index.html');
      if (cached) return cached;

      try {
        return await fetch(request);
      } catch {
        return new Response(
          '<!doctype html><meta charset="utf-8"><title>Offline</title><p>O app ainda não está disponível offline. Abra uma vez com internet para guardar os arquivos.</p>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        );
      }
    })());
    return;
  }

  // Recursos do app: cache primeiro
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);

      if (response.ok && response.status === 200) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone()).catch(() => {});
      }

      return response;
    } catch {
      return new Response('Recurso indisponível offline.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
