/**
 * Prévia do PDF (original ou convertido) antes de juntar.
 *
 * Usa o PDF.js para renderizar página por página em um canvas, com navegação
 * por botões e setas do teclado.
 */

import { openDocument, renderPage } from './pdfjs.js';

let el = null;
const session = { doc: null, item: null, page: 1, token: 0 };

function readElements() {
  return {
    dialog: document.getElementById('preview-dialog'),
    title: document.getElementById('preview-title'),
    meta: document.getElementById('preview-meta'),
    stage: document.getElementById('preview-stage'),
    canvas: document.getElementById('preview-canvas'),
    empty: document.getElementById('preview-empty'),
    prev: document.getElementById('preview-prev'),
    next: document.getElementById('preview-next'),
    close: document.getElementById('preview-close'),
  };
}

function updateNav() {
  const total = session.doc?.numPages || 0;
  el.meta.textContent = total ? `Página ${session.page} de ${total}` : '';
  el.prev.disabled = session.page <= 1;
  el.next.disabled = session.page >= total;
}

async function renderCurrentPage() {
  if (!session.doc) return;
  const token = (session.token += 1);

  el.empty.hidden = false;
  el.empty.textContent = 'Gerando prévia…';

  try {
    const page = await session.doc.getPage(session.page);
    const maxWidth = el.stage.clientWidth || 460;
    await renderPage(page, el.canvas, maxWidth);
    page.cleanup();

    if (token !== session.token) return;
    el.empty.hidden = true;
    updateNav();
  } catch (error) {
    console.error('[Juntar PDFs] Falha na prévia:', error);
    if (token !== session.token) return;
    el.empty.hidden = false;
    el.empty.textContent = 'Não foi possível renderizar esta página.';
  }
}

async function go(delta) {
  if (!session.doc) return;
  const next = session.page + delta;
  if (next < 1 || next > session.doc.numPages) return;
  session.page = next;
  updateNav();
  await renderCurrentPage();
}

function destroy() {
  session.token += 1;
  if (session.doc) {
    try {
      session.doc.destroy();
    } catch {
      /* ignora */
    }
  }
  session.doc = null;
  session.item = null;
  const context = el.canvas.getContext('2d');
  context?.clearRect(0, 0, el.canvas.width, el.canvas.height);
}

function close() {
  if (el.dialog.open) el.dialog.close();
}

export function initPreview() {
  el = readElements();

  el.close.addEventListener('click', close);
  el.prev.addEventListener('click', () => go(-1));
  el.next.addEventListener('click', () => go(1));

  el.dialog.addEventListener('click', (event) => {
    if (event.target === el.dialog) close();
  });

  el.dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    }
  });

  el.dialog.addEventListener('close', destroy);
  window.addEventListener('resize', () => {
    if (el.dialog.open) renderCurrentPage();
  });
}

/**
 * @param {{ name: string, pdfBytes?: Uint8Array|null, file: File }} item
 */
export async function openPreview(item) {
  if (!el) return;

  try {
    let bytes = item.pdfBytes;
    if (!bytes) bytes = new Uint8Array(await item.file.arrayBuffer());

    session.token += 1;
    session.item = item;
    session.page = 1;
    session.doc?.destroy?.();
    session.doc = await openDocument(bytes);

    el.title.textContent = item.name;
    el.meta.textContent = `Página 1 de ${session.doc.numPages}`;

    if (typeof el.dialog.showModal === 'function') el.dialog.showModal();
    else el.dialog.setAttribute('open', '');

    await renderCurrentPage();
  } catch (error) {
    console.error('[Juntar PDFs] Não foi possível abrir a prévia:', error);
    close();
    throw error;
  }
}
