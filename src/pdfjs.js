/**
 * Camada única de acesso ao PDF.js (miniaturas, contagem de páginas e prévia).
 *
 * O worker e os recursos auxiliares (CMaps e fontes padrão) são servidos
 * localmente. `?url` faz o Vite emitir o worker como asset com hash, que o
 * Service Worker também pré-cacheia.
 */

import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// O PDF.js (~430 kB) só é baixado quando o primeiro arquivo é adicionado.
let pdfjsPromise = null;

function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjsLib) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
      return pdfjsLib;
    });
  }
  return pdfjsPromise;
}

// Compatibilidade: PDF.js usa Promise.withResolvers (Safari < 17.4).
if (typeof Promise.withResolvers !== 'function') {
  Promise.withResolvers = function withResolvers() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

// Resolve relativo à página: funciona na raiz e em subpastas (GitHub Pages).
const assetUrl = (path) => new URL(path, document.baseURI).href;

const DOC_OPTIONS = {
  cMapUrl: assetUrl('pdfjs/cmaps/'),
  cMapPacked: true,
  standardFontDataUrl: assetUrl('pdfjs/standard_fonts/'),
  isEvalSupported: false,
};

/** Abre um documento a partir dos bytes (cópia, pois o worker os transfere). */
export async function openDocument(bytes) {
  const pdfjsLib = await loadPdfjs();
  return pdfjsLib.getDocument({ ...DOC_OPTIONS, data: copyBytes(bytes) }).promise;
}

/**
 * O PDF.js transfere o buffer para o worker (detached). Sempre entregamos uma
 * cópia para o arquivo original continuar válido para a junção/prévia.
 */
function copyBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
}

/** Renderiza uma página em um canvas já existente, ajustando ao container. */
export async function renderPage(page, canvas, maxWidth) {
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const available = Math.max(120, maxWidth || canvas.parentElement?.clientWidth || 480);
  const scale = Math.min(3, Math.max(0.1, (available * dpr) / base.width));
  const viewport = page.getViewport({ scale });

  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
  canvas.style.height = `${Math.round(viewport.height / dpr)}px`;

  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('O navegador não conseguiu criar o canvas de prévia.');

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
}

/** Gera a miniatura da 1ª página como Blob JPEG (para usar com object URL). */
async function renderThumbnail(page) {
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(3, Math.max(0.05, (340 * dpr) / base.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return null;

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85);
  });
}

/**
 * Lê o número de páginas e a miniatura. Se apenas a miniatura falhar, o
 * arquivo continua válido para a união.
 */
export async function analyzePdf(bytes) {
  const doc = await openDocument(bytes);

  try {
    const pages = doc.numPages;
    let thumbBlob = null;

    try {
      const page = await doc.getPage(1);
      thumbBlob = await renderThumbnail(page);
      page.cleanup();
    } catch (error) {
      console.warn('[Juntar PDFs] Miniatura indisponível:', error);
    }

    return { pages, thumbBlob };
  } finally {
    try {
      await doc.destroy();
    } catch {
      /* ignora falha ao encerrar */
    }
  }
}
