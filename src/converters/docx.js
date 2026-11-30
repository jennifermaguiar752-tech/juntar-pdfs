/**
 * Conversor de Word (.docx) para PDF.
 *
 * Fluxo: mammoth.js lê o DOCX e devolve HTML semântico (títulos, negrito,
 * listas, tabelas, imagens) → o HTML é sanitizado → html2pdf.js (html2canvas +
 * jsPDF) rasteriza em páginas A4.
 *
 * Detalhes importantes:
 * - O HTML do mammoth é sempre sanitizado antes de entrar no DOM (links só
 *   http(s)/mailto e imagens apenas data:image/).
 * - O conteúdo é dividido em blocos de ~6 páginas antes de rasterizar, para
 *   não estourar o limite de altura de canvas do navegador em documentos
 *   longos. Os PDFs parciais são unidos com pdf-lib.
 * - As cores são fixas (fundo branco, texto escuro), independentes do tema.
 */

const MAX_CHUNK_HEIGHT = 6800; // px de CSS (~6 páginas A4)
const PAGE_CONTENT_WIDTH = 718; // 190 mm a 96 dpi (A4 com margens de 10 mm)

let mammothPromise = null;
let html2pdfPromise = null;
let pdfLibPromise = null;

/** Carrega o bundle de navegador do mammoth (com jszip embutido). */
function loadMammoth() {
  if (!mammothPromise) {
    mammothPromise = import('mammoth/mammoth.browser.min.js').then((mod) => {
      const api = mod.default ?? mod.mammoth ?? globalThis.mammoth;
      if (!api?.convertToHtml) {
        throw new Error('O conversor de Word não carregou. Recarregue a página e tente de novo.');
      }
      return api;
    });
  }
  return mammothPromise;
}

function loadHtml2Pdf() {
  if (!html2pdfPromise) html2pdfPromise = import('html2pdf.js');
  return html2pdfPromise;
}

function loadPdfLib() {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

const BLOCKED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'VIDEO', 'AUDIO', 'CANVAS',
]);

/**
 * Remove qualquer coisa perigosa do HTML gerado pelo mammoth.
 * Devolve os nós já importados para o documento atual.
 */
function sanitize(html) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const body = parsed.body;

  for (const element of [...body.querySelectorAll('*')]) {
    if (BLOCKED_TAGS.has(element.tagName)) {
      element.remove();
      continue;
    }

    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();

      if (name.startsWith('on')) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'href') {
        const value = attribute.value.trim().toLowerCase();
        if (!/^(https?:|mailto:|#)/.test(value)) element.removeAttribute('href');
      } else if (name === 'src') {
        if (!attribute.value.trim().toLowerCase().startsWith('data:image/')) {
          element.removeAttribute('src');
        }
      } else if (name === 'style') {
        // Só propriedades inofensivas de alinhamento/espaçamento.
        element.removeAttribute('style');
      }
    }

    if (element.tagName === 'IMG' && !element.getAttribute('src')) element.remove();
  }

  return document.importNode(body, true);
}

/** Espera as imagens (data URIs) decodificarem para medir a altura real. */
async function waitForImages(root) {
  const pending = [...root.querySelectorAll('img')].map((img) => new Promise((resolve) => {
    const src = img.getAttribute('src');
    if (!src) return resolve();
    const probe = new Image();
    probe.onload = () => resolve();
    probe.onerror = () => resolve();
    probe.src = src;
    return undefined;
  }));
  await Promise.all(pending);
}

function createBlock() {
  const block = document.createElement('div');
  block.className = 'docx-chunk';
  return block;
}

/**
 * Divide os nós em blocos com altura limitada. Blocos maiores que uma página
 * (tabelas gigantes, por exemplo) ficam sozinhos e são paginados pelo html2pdf.
 */
function splitIntoChunks(nodes) {
  const host = document.createElement('div');
  host.className = 'docx-measure';
  document.body.appendChild(host);

  const chunks = [];
  let current = createBlock();
  host.appendChild(current);

  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) continue;

    current.appendChild(node);

    if (current.scrollHeight > MAX_CHUNK_HEIGHT && current.childNodes.length > 1) {
      const last = current.lastChild;
      current.removeChild(last);
      chunks.push(current);

      current = createBlock();
      host.appendChild(current);
      current.appendChild(last);
    }
  }

  if (current.childNodes.length > 0) chunks.push(current);

  return { chunks, host };
}

const PDF_OPTIONS = {
  margin: [10, 10, 12, 10],
  image: { type: 'jpeg', quality: 0.94 },
  html2canvas: {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  },
  jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
  // Evita cortar títulos, linhas de tabela e imagens no meio entre páginas.
  pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', 'img', 'h1', 'h2', 'h3', 'h4', 'li'] },
};

async function renderChunkToPdf(block) {
  const { default: html2pdf } = await loadHtml2Pdf();
  return html2pdf()
    .set(PDF_OPTIONS)
    .from(block)
    .toPdf()
    .outputPdf('arraybuffer');
}

/**
 * @param {File} file
 * @param {{ onProgress?: (fraction: number) => void }} [context]
 * @returns {Promise<Uint8Array>}
 */
export async function convert(file, context = {}) {
  const mammoth = await loadMammoth();
  const arrayBuffer = await file.arrayBuffer();

  let html;
  try {
    const result = await mammoth.convertToHtml({ arrayBuffer });
    html = result.value;
    if (result.messages?.length) {
      console.info('[Juntar PDFs] Avisos do Word:', result.messages.map((m) => m.message).join(' | '));
    }
  } catch (error) {
    throw new Error(
      'não foi possível ler este .docx. O arquivo pode estar corrompido ou protegido; salve novamente no Word e tente de novo.',
      { cause: error },
    );
  }

  if (!html || !html.trim()) {
    throw new Error('o documento não tem texto nem imagens que possam ser convertidos.');
  }

  const body = sanitize(html);
  await waitForImages(body);

  const { chunks, host } = splitIntoChunks([...body.childNodes]);
  if (chunks.length === 0) {
    host.remove();
    throw new Error('o documento não tem conteúdo visível.');
  }

  try {
    const buffers = [];
    for (let index = 0; index < chunks.length; index += 1) {
      context.onProgress?.(0.15 + (index / chunks.length) * 0.7);
      // Um respiro para a interface atualizar o status entre páginas.
      await new Promise((resolve) => setTimeout(resolve, 0));
      buffers.push(await renderChunkToPdf(chunks[index]));
    }

    const { PDFDocument } = await loadPdfLib();
    const output = await PDFDocument.create();

    for (const buffer of buffers) {
      if (!buffer || buffer.byteLength < 200) continue;
      const source = await PDFDocument.load(buffer);
      const pages = await output.copyPages(source, source.getPageIndices());
      for (const page of pages) output.addPage(page);
    }

    if (output.getPageCount() === 0) {
      throw new Error('a conversão não gerou nenhuma página.');
    }

    output.setTitle(file.name.replace(/\.[^.]+$/, ''));
    output.setProducer('Juntar PDFs');
    output.setCreator('Juntar PDFs — Word convertido no navegador');
    output.setCreationDate(new Date());

    context.onProgress?.(1);
    return output.save();
  } finally {
    host.remove();
  }
}
