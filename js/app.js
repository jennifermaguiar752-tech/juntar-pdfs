/**
 * Juntar PDFs — lógica da aplicação (100% client-side).
 *
 * - Miniaturas e contagem de páginas: PDF.js (vendor/pdfjs)
 * - União dos arquivos: pdf-lib (vendor/pdf-lib.min.js)
 * - Ordenação por arrastar (mouse e toque): SortableJS (vendor/Sortable.min.js)
 *
 * Nenhum arquivo é enviado para servidor: os PDFs ficam em memória e o
 * resultado é baixado como Blob pelo próprio navegador.
 */

/* --------------------------------------------------------------------------
 * Compatibilidade: PDF.js usa Promise.withResolvers (Chrome 119+ / Safari 17.4+)
 * ------------------------------------------------------------------------ */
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

/* --------------------------------------------------------------------------
 * Constantes e estado
 * ------------------------------------------------------------------------ */

const PDFJS_MODULE_URL = new URL('../vendor/pdfjs/pdf.min.mjs', import.meta.url).href;
const PDFJS_WORKER_URL = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const PDFJS_ASSETS = {
  cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href,
  standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
};

/** Largura máxima (em pixels de dispositivo) da miniatura renderizada. */
const THUMB_TARGET_WIDTH = 340;
const DEFAULT_FILENAME = 'pdf-unido.pdf';
const MAX_TOASTS = 3;

const state = {
  items: [],
  busy: false,
  sortable: null,
  deferredPrompt: null,
  hideProgressTimer: 0,
  sequence: 0,
};

const els = {};

/** Erro "esperado" durante a união, com mensagem pronta para o usuário. */
class MergeError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'MergeError';
  }
}

/* --------------------------------------------------------------------------
 * Utilidades
 * ------------------------------------------------------------------------ */

const $ = (selector, root = document) => root.querySelector(selector);

function nextId() {
  state.sequence += 1;
  return `pdf-${Date.now().toString(36)}-${state.sequence}`;
}

/**
 * Cede o controle para a interface pintar o progresso antes da próxima etapa.
 * Usa setTimeout (e não requestAnimationFrame) para não travar quando a aba
 * estiver em segundo plano, onde o rAF fica pausado.
 */
function nextFrame() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[index]}`;
}

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Normaliza o nome digitado: mantém .pdf, remove caracteres inválidos. */
function normalizeFilename(raw) {
  let name = String(raw || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');

  if (!name) name = 'pdf-unido';
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  return name.slice(-180);
}

function truncate(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Cria um <svg><use href="#i-nome">. Devolve um elemento, nunca HTML cru. */
function makeIcon(name, extraClass = '') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', `icon ${extraClass}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

/** Anúncio curto para leitores de tela. */
function announce(message) {
  if (!els.srStatus) return;
  els.srStatus.textContent = '';
  window.setTimeout(() => {
    els.srStatus.textContent = message;
  }, 60);
}

/* --------------------------------------------------------------------------
 * Notificações (toasts)
 * ------------------------------------------------------------------------ */

function showToast(message, type = 'info', duration = 6000) {
  if (!els.toasts) return;

  while (els.toasts.children.length >= MAX_TOASTS) {
    els.toasts.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const iconName = type === 'error' || type === 'warning' ? 'alert' : type === 'success' ? 'check' : 'info';
  toast.appendChild(makeIcon(iconName, 'toast__icon'));

  const text = document.createElement('p');
  text.className = 'toast__text';
  text.textContent = message;
  toast.appendChild(text);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast__close';
  close.setAttribute('aria-label', 'Fechar aviso');
  close.appendChild(makeIcon('close'));
  close.addEventListener('click', () => toast.remove());
  toast.appendChild(close);

  els.toasts.appendChild(toast);

  if (duration > 0) {
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, duration);
  }
}

/* --------------------------------------------------------------------------
 * PDF.js: carregamento tardio e geração de miniatura
 * ------------------------------------------------------------------------ */

let pdfjsPromise = null;

/** Importa o PDF.js só quando o primeiro PDF é adicionado (UI abre mais rápido). */
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS_MODULE_URL).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

/**
 * Abre o PDF com PDF.js, lê o número de páginas e renderiza a primeira página
 * em um canvas, devolvendo um data URL JPEG para o card.
 *
 * Importante: PDF.js "transfere" o ArrayBuffer informado, por isso lemos uma
 * cópia dos bytes aqui — o File original continua intacto para a união.
 */
async function analyzePdf(file) {
  let pdfjs;
  try {
    pdfjs = await loadPdfJs();
  } catch (error) {
    throw new Error('A biblioteca de leitura (PDF.js) não carregou. Recarregue a página e tente novamente.', { cause: error });
  }

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data,
    ...PDFJS_ASSETS,
    cMapPacked: true,
    isEvalSupported: false,
  });

  let doc;
  try {
    doc = await loadingTask.promise;
  } catch (error) {
    // Libera o worker mesmo quando o PDF é inválido/protegido.
    loadingTask.destroy?.();
    throw error;
  }

  try {
    const pages = doc.numPages;
    let thumb = null;

    try {
      const page = await doc.getPage(1);
      thumb = await renderPageThumbnail(page);
      page.cleanup();
    } catch (error) {
      // Se apenas a miniatura falhar, o arquivo continua válido para a união.
      console.warn('[Juntar PDFs] Não foi possível gerar a miniatura:', file.name, error);
    }

    return { pages, thumb };
  } finally {
    try {
      await doc.destroy();
    } catch {
      /* ignora falha ao encerrar o documento */
    }
  }
}

/** Renderiza a primeira página em um canvas e devolve um data URL JPEG. */
async function renderPageThumbnail(page) {
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetWidth = THUMB_TARGET_WIDTH * dpr;
  const scale = Math.min(3, Math.max(0.05, targetWidth / base.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return null;

  // Fundo branco: PDFs com transparência ficariam pretos sem isso.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport,
    background: '#ffffff',
  }).promise;

  return canvas.toDataURL('image/jpeg', 0.85);
}

/* --------------------------------------------------------------------------
 * Mensagens de erro específicas
 * ------------------------------------------------------------------------ */

function describeAnalysisError(error, filename) {
  const name = error?.name || '';
  const message = String(error?.message || '');

  if (name === 'PasswordException' || /password/i.test(message)) {
    return `“${filename}” está protegido por senha. Remova a proteção desse PDF e adicione novamente.`;
  }
  if (name === 'InvalidPDFException' || /invalid pdf|no pdf header|failed to parse/i.test(message)) {
    return `“${filename}” não é um PDF válido ou está corrompido.`;
  }
  if (name === 'MissingPDFException') {
    return `“${filename}” não pôde ser lido. Tente adicioná-lo novamente.`;
  }
  return `Não foi possível abrir “${filename}”. O arquivo pode estar corrompido ou em um formato não suportado.`;
}

function describeMergeLoadError(error, filename) {
  const message = String(error?.message || '');

  if (/encrypt/i.test(message)) {
    return `“${filename}” está protegido por senha. Remova a senha desse arquivo e tente de novo.`;
  }
  if (/no pdf header|failed to parse|invalid|expected/i.test(message)) {
    return `“${filename}” está corrompido ou não é um PDF válido.`;
  }
  return `Não foi possível ler “${filename}”. ${truncate(message, 140) || 'Formato não suportado.'}`;
}

/* --------------------------------------------------------------------------
 * Cards da lista
 * ------------------------------------------------------------------------ */

function iconButton(iconName, label, onClick, extraClass = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `icon-btn ${extraClass}`.trim();
  button.setAttribute('aria-label', label);
  button.appendChild(makeIcon(iconName));
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function createCard(item) {
  const card = document.createElement('li');
  card.className = 'file-card';
  card.dataset.id = item.id;

  // Número da posição (o texto "Posição" fica só para leitores de tela)
  const position = document.createElement('span');
  position.className = 'file-card__position';
  const positionSr = document.createElement('span');
  positionSr.className = 'visually-hidden';
  positionSr.textContent = 'Posição ';
  const positionNumber = document.createElement('span');
  positionNumber.className = 'pos-number';
  positionNumber.textContent = '0';
  position.append(positionSr, positionNumber);

  // Miniatura
  const thumb = document.createElement('div');
  thumb.className = 'file-card__thumb is-loading';
  thumb.setAttribute('aria-hidden', 'true');
  thumb.appendChild(makeIcon('file'));

  // Nome + metadados
  const info = document.createElement('div');
  info.className = 'file-card__info';
  const name = document.createElement('h3');
  name.className = 'file-card__name';
  name.textContent = item.file.name;
  name.title = item.file.name;
  const meta = document.createElement('p');
  meta.className = 'file-card__meta';
  meta.textContent = 'Lendo PDF…';
  info.append(name, meta);

  // Ações acessíveis (alternativa ao arrastar)
  const actions = document.createElement('div');
  actions.className = 'file-card__actions';

  const up = iconButton('arrow-up', `Mover “${item.file.name}” para cima`, () => moveItem(item.id, -1));
  const down = iconButton('arrow-down', `Mover “${item.file.name}” para baixo`, () => moveItem(item.id, 1));
  const remove = iconButton(
    'trash',
    `Remover “${item.file.name}” da lista`,
    () => removeItem(item.id),
    'icon-btn--danger',
  );
  actions.append(up, down, remove);

  // Alça de arrastar (funciona com mouse e toque; touch-action: none no CSS)
  const grip = iconButton('grip', `Arrastar “${item.file.name}” para reordenar`, null, 'drag-handle');

  card.append(position, thumb, info, actions, grip);

  item.refs = { card, position: positionNumber, thumb, name, meta, up, down, remove, grip };
  return card;
}

/** Atualiza miniatura e metadados de um card depois da análise. */
function updateCard(item) {
  if (!item.refs) return;
  const { thumb, meta, up, down, remove, grip } = item.refs;

  meta.textContent = item.pages
    ? `${plural(item.pages, 'página', 'páginas')} · ${formatBytes(item.file.size)}`
    : 'Lendo PDF…';

  // Sem miniatura (PDF que abriu mas não renderizou), mantém o ícone de arquivo
  // e apenas encerra o esqueleto de carregamento.
  thumb.classList.remove('is-loading');

  if (item.thumb) {
    thumb.replaceChildren();
    const image = document.createElement('img');
    image.src = item.thumb;
    image.alt = '';
    image.decoding = 'async';
    thumb.appendChild(image);
  }

  [up, down, remove, grip].forEach((button) => {
    button.disabled = state.busy;
  });
}

/** Renumera os cards e ajusta os rótulos/estado dos botões. */
function updatePositions() {
  state.items.forEach((item, index) => {
    const refs = item.refs;
    if (!refs) return;

    const label = refs.name.textContent;
    refs.position.textContent = String(index + 1);
    refs.card.dataset.position = String(index + 1);

    refs.up.disabled = state.busy || index === 0;
    refs.down.disabled = state.busy || index === state.items.length - 1;
    refs.remove.disabled = state.busy;
    refs.grip.disabled = state.busy;

    refs.up.setAttribute('aria-label', `Mover “${label}” para cima (posição ${index + 1})`);
    refs.down.setAttribute('aria-label', `Mover “${label}” para baixo (posição ${index + 1})`);
    refs.remove.setAttribute('aria-label', `Remover “${label}” da lista`);
    refs.grip.setAttribute('aria-label', `Arrastar “${label}” para reordenar (posição ${index + 1})`);
  });
}

/* --------------------------------------------------------------------------
 * Adição de arquivos
 * ------------------------------------------------------------------------ */

function isPdfFile(file) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function addFiles(fileList) {
  if (state.busy) {
    showToast('Aguarde o processamento atual terminar para adicionar mais arquivos.', 'warning');
    return;
  }

  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const accepted = [];
  const rejected = [];

  for (const file of files) {
    if (isPdfFile(file)) accepted.push(file);
    else rejected.push(file.name);
  }

  if (rejected.length > 0) {
    const names = rejected.slice(0, 3).map((name) => `“${name}”`).join(', ');
    const extra = rejected.length > 3 ? ` e mais ${rejected.length - 3}` : '';
    showToast(
      rejected.length === 1
        ? `${names} não é um PDF. Envie apenas arquivos .pdf.`
        : `${plural(rejected.length, 'arquivo ignorado', 'arquivos ignorados')}: ${names}${extra}. Envie apenas PDFs.`,
      'warning',
      8000,
    );
  }

  if (accepted.length === 0) return;

  for (const file of accepted) {
    const item = {
      id: nextId(),
      file,
      pages: null,
      thumb: null,
      status: 'loading',
      refs: null,
    };
    state.items.push(item);
    const card = createCard(item);
    els.list.appendChild(card);
  }

  updatePositions();
  updateUI();
  queueAnalysis();
}

/* Fila sequencial: evita abrir vários workers do PDF.js ao mesmo tempo. */
let analysisChain = Promise.resolve();

function queueAnalysis() {
  analysisChain = analysisChain.then(processPendingItems).catch((error) => {
    console.error('[Juntar PDFs] Erro na fila de análise:', error);
  });
}

async function processPendingItems() {
  let item = state.items.find((candidate) => candidate.status === 'loading');
  while (item) {
    await analyzeItem(item);
    item = state.items.find((candidate) => candidate.status === 'loading');
  }
}

async function analyzeItem(item) {
  item.status = 'reading';
  const meta = item.refs?.meta;
  if (meta) meta.textContent = 'Gerando prévia…';

  try {
    const result = await analyzePdf(item.file);
    item.pages = result.pages;
    item.thumb = result.thumb;
    item.status = 'ready';
    updateCard(item);
    updatePositions();
    updateUI();
  } catch (error) {
    console.error('[Juntar PDFs] Falha ao analisar:', item.file.name, error);
    removeItem(item.id, { silent: true });
    showToast(describeAnalysisError(error, item.file.name), 'error', 10000);
  }
}

/* --------------------------------------------------------------------------
 * Reordenação e remoção
 * ------------------------------------------------------------------------ */

function moveItem(id, direction) {
  if (state.busy) return;

  const index = state.items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= state.items.length) return;

  const [item] = state.items.splice(index, 1);
  state.items.splice(target, 0, item);

  // Move o card no DOM para a posição equivalente.
  const reference = els.list.children[target] ?? null;
  els.list.insertBefore(item.refs.card, reference);

  updatePositions();
  updateUI();
  announce(`“${item.file.name}” agora está na posição ${target + 1} de ${state.items.length}.`);

  // Mantém o foco dentro do card movido (teclado).
  const preferred = direction < 0 ? item.refs.up : item.refs.down;
  const fallback = direction < 0 ? item.refs.down : item.refs.up;
  if (!preferred.disabled) preferred.focus();
  else if (!fallback.disabled) fallback.focus();
  else item.refs.grip.focus();
}

function removeItem(id, options = {}) {
  if (state.busy && !options.silent) return;

  const index = state.items.findIndex((item) => item.id === id);
  if (index < 0) return;

  const [item] = state.items.splice(index, 1);
  item.refs?.card.remove();

  updatePositions();
  updateUI();

  if (state.items.length === 0) hideProgress();

  if (!options.silent) {
    announce(`“${item.file.name}” foi removido. ${plural(state.items.length, 'arquivo na lista', 'arquivos na lista')}.`);
    const next = state.items[Math.min(index, state.items.length - 1)];
    (next ? next.refs.grip : els.addBtn).focus();
  }
}

function clearAll() {
  if (state.busy || state.items.length === 0) return;

  for (const item of state.items) item.refs?.card.remove();
  state.items = [];

  updatePositions();
  updateUI();
  hideProgress();
  announce('Lista limpa. Todos os arquivos foram removidos.');
  els.addBtn.focus();
}

/** Depois de um drag, sincroniza o array com a ordem real do DOM. */
function syncOrderFromDom() {
  const order = Array.from(els.list.children).map((element) => element.dataset.id);
  if (order.length !== state.items.length) return;

  state.items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  updatePositions();
  updateUI();
}

/* --------------------------------------------------------------------------
 * Interface: estado geral, progresso e botões
 * ------------------------------------------------------------------------ */

function updateUI() {
  const count = state.items.length;
  const totalPages = state.items.reduce((sum, item) => sum + (item.pages || 0), 0);
  const totalSize = state.items.reduce((sum, item) => sum + item.file.size, 0);

  els.count.textContent = String(count);
  els.clearBtn.disabled = state.busy || count === 0;
  els.mergeBtn.disabled = state.busy || count < 2;

  if (count === 0) {
    els.summary.textContent = 'Nenhum arquivo adicionado ainda.';
  } else {
    els.summary.textContent = `${plural(count, 'arquivo', 'arquivos')} · ${plural(totalPages, 'página', 'páginas')} · ${formatBytes(totalSize)}`;
  }

  if (state.busy) {
    els.mergeHint.textContent = 'Processando os PDFs. Aguarde o término.';
  } else if (count === 0) {
    els.mergeHint.textContent = 'Adicione pelo menos 2 PDFs para juntar.';
  } else if (count === 1) {
    els.mergeHint.textContent = 'Adicione mais 1 PDF para poder juntar.';
  } else {
    els.mergeHint.textContent = 'A união segue a ordem da lista acima.';
  }
}

function setBusy(busy) {
  state.busy = busy;
  els.app.setAttribute('aria-busy', String(busy));
  els.mergeLabel.textContent = busy ? 'Juntando…' : 'Juntar PDFs';
  els.addBtn.disabled = busy;
  els.fileInput.disabled = busy;
  els.clearBtn.disabled = busy || state.items.length === 0;
  els.mergeBtn.disabled = busy || state.items.length < 2;
  els.sortable?.option('disabled', busy);
  updatePositions();
}

function setProgress(value, label) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  els.progressBar.style.width = `${clamped}%`;
  els.progressbar.setAttribute('aria-valuenow', String(clamped));
  if (typeof label === 'string') els.progressLabel.textContent = label;
}

function showProgress(value, label) {
  window.clearTimeout(state.hideProgressTimer);
  els.progress.hidden = false;
  els.progress.classList.remove('is-error');
  setProgress(value, label);
}

function hideProgress() {
  els.progress.hidden = true;
  els.progress.classList.remove('is-error');
  setProgress(0, 'Preparando…');
}

/* --------------------------------------------------------------------------
 * União dos PDFs (pdf-lib)
 * ------------------------------------------------------------------------ */

function downloadPdf(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Libera a URL depois que o download já começou.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function mergeAll() {
  if (state.busy) return;

  if (state.items.length < 2) {
    showToast('Adicione pelo menos 2 PDFs para juntar.', 'warning');
    els.addBtn.focus();
    return;
  }

  if (!window.PDFLib?.PDFDocument) {
    showToast('A biblioteca de união (pdf-lib) não carregou. Recarregue a página e tente novamente.', 'error', 10000);
    return;
  }

  const { PDFDocument } = window.PDFLib;
  const filename = normalizeFilename(els.filename.value);
  els.filename.value = filename;

  setBusy(true);
  updateUI();
  showProgress(3, 'Preparando os arquivos…');
  await nextFrame();

  const total = state.items.length;
  let merged = 0;

  try {
    const output = await PDFDocument.create();
    output.setProducer('Juntar PDFs');
    output.setCreator('Juntar PDFs — processamento no navegador');
    output.setTitle(filename.replace(/\.pdf$/i, ''));
    output.setCreationDate(new Date());
    output.setModificationDate(new Date());

    for (let index = 0; index < total; index += 1) {
      const item = state.items[index];
      const name = item.file.name;
      const baseProgress = 5 + (index / total) * 72;

      setProgress(baseProgress, `Lendo “${name}” (${index + 1} de ${total})…`);
      await nextFrame();

      let bytes;
      try {
        bytes = new Uint8Array(await item.file.arrayBuffer());
      } catch (error) {
        throw new MergeError(
          `Não foi possível ler “${name}”. O arquivo pode ter sido movido ou está bloqueado pelo sistema.`,
          { cause: error },
        );
      }

      let source;
      try {
        source = await PDFDocument.load(bytes, { updateMetadata: false });
      } catch (error) {
        throw new MergeError(describeMergeLoadError(error, name), { cause: error });
      }

      setProgress(baseProgress + (72 / total) * 0.45, `Copiando as páginas de “${name}”…`);
      await nextFrame();

      let pages;
      try {
        pages = await output.copyPages(source, source.getPageIndices());
      } catch (error) {
        throw new MergeError(
          `Não foi possível copiar as páginas de “${name}”. O PDF pode estar protegido por senha ou corrompido.`,
          { cause: error },
        );
      }

      for (const page of pages) output.addPage(page);
      merged += 1;

      // Mantém o card coerente com a contagem real de páginas.
      const realPages = source.getPageCount();
      if (realPages !== item.pages) {
        item.pages = realPages;
        updateCard(item);
        updatePositions();
        updateUI();
      }
    }

    setProgress(84, 'Gerando o arquivo final…');
    await nextFrame();
    const result = await output.save();

    setProgress(96, 'Iniciando o download…');
    await nextFrame();
    downloadPdf(result, filename);

    setProgress(100, `Pronto! ${plural(merged, 'PDF unido', 'PDFs unidos')} em “${filename}”.`);
    showToast(`“${filename}” foi gerado com ${plural(merged, 'arquivo', 'arquivos')}.`, 'success', 8000);
    announce(`PDF unido com sucesso: ${filename}. O download começou.`);
  } catch (error) {
    console.error('[Juntar PDFs] Falha ao juntar:', error);
    const message = error instanceof MergeError
      ? error.message
      : `Não foi possível juntar os PDFs${error?.message ? `: ${truncate(error.message, 160)}` : '.'}`;

    els.progress.classList.add('is-error');
    els.progressLabel.textContent = message;
    showToast(message, 'error', 12000);
    announce(`Falha ao juntar: ${message}`);
  } finally {
    setBusy(false);
    updateUI();
    window.clearTimeout(state.hideProgressTimer);
    state.hideProgressTimer = window.setTimeout(() => {
      if (!state.busy) hideProgress();
    }, 9000);
  }
}

/* --------------------------------------------------------------------------
 * Arrastar e soltar arquivos do sistema
 * ------------------------------------------------------------------------ */

function setupDragAndDrop() {
  const zone = els.dropzone;

  const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const insideZone = (target) => target instanceof Element && target.closest('#dropzone') !== null;

  zone.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    zone.classList.add('is-dragover');
  });

  zone.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    zone.classList.add('is-dragover');
  });

  zone.addEventListener('dragleave', (event) => {
    // Ignora a saída para elementos internos da própria área.
    if (event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)) return;
    zone.classList.remove('is-dragover');
  });

  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-dragover');
    addFiles(event.dataTransfer?.files);
  });

  // Evita que o navegador abra o PDF quando o drop acontece fora da área.
  document.addEventListener('dragover', (event) => {
    if (!hasFiles(event) || insideZone(event.target)) return;
    event.preventDefault();
  });

  document.addEventListener('drop', (event) => {
    if (!hasFiles(event) || insideZone(event.target)) return;
    event.preventDefault();
    showToast('Solte os arquivos na área “Arraste seus PDFs para cá”.', 'info', 5000);
  });
}

/* --------------------------------------------------------------------------
 * Service Worker e instalação (PWA)
 * ------------------------------------------------------------------------ */

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    els.offlineBadge.hidden = true;
    return;
  }

  if (location.protocol === 'file:') {
    showToast(
      'O modo offline precisa de http://localhost ou HTTPS. Rode "npm start" e abra pelo endereço local.',
      'warning',
      12000,
    );
    return;
  }

  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      els.offlineBadge.hidden = false;
    } catch (error) {
      console.warn('[Juntar PDFs] Service Worker não registrado:', error);
    }
  });
}

function setupInstall() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredPrompt = event;
    els.installBtn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    state.deferredPrompt = null;
    els.installBtn.hidden = true;
    showToast('App instalado. Você já pode abri-lo pela tela inicial.', 'success', 8000);
  });

  // iOS não dispara beforeinstallprompt: mostramos as instruções.
  if (isIOS && !standalone) els.installBtn.hidden = false;

  const recommended = isIOS ? 'ios' : 'other';
  els.installDialog.querySelector(`[data-platform="${recommended}"]`)?.classList.add('is-recommended');

  els.installBtn.addEventListener('click', async () => {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      try {
        await state.deferredPrompt.userChoice;
      } catch {
        /* o usuário pode fechar o prompt */
      }
      state.deferredPrompt = null;
      els.installBtn.hidden = true;
      return;
    }
    if (typeof els.installDialog.showModal === 'function') els.installDialog.showModal();
  });

  els.installClose.addEventListener('click', () => els.installDialog.close());

  // Fecha ao clicar no fundo escuro.
  els.installDialog.addEventListener('click', (event) => {
    if (event.target === els.installDialog) els.installDialog.close();
  });
}

/* --------------------------------------------------------------------------
 * Inicialização
 * ------------------------------------------------------------------------ */

function init() {
  Object.assign(els, {
    app: $('#app'),
    dropzone: $('#dropzone'),
    addBtn: $('#add-btn'),
    fileInput: $('#file-input'),
    list: $('#file-list'),
    count: $('#files-count'),
    summary: $('#files-summary'),
    clearBtn: $('#clear-btn'),
    mergeBtn: $('#merge-btn'),
    mergeLabel: $('#merge-label'),
    mergeHint: $('#merge-hint'),
    filename: $('#filename'),
    progress: $('#progress'),
    progressbar: $('#progressbar'),
    progressBar: $('#progress-bar'),
    progressLabel: $('#progress-label'),
    toasts: $('#toasts'),
    srStatus: $('#sr-status'),
    offlineBadge: $('#offline-badge'),
    installBtn: $('#install-btn'),
    installDialog: $('#install-dialog'),
    installClose: $('#install-close'),
  });

  if (!window.PDFLib?.PDFDocument || !window.Sortable) {
    showToast(
      'Algumas bibliotecas não carregaram. Verifique a pasta vendor/ (rode "npm run build") e recarregue a página.',
      'error',
      0,
    );
  }

  // Upload
  els.addBtn.addEventListener('click', () => els.fileInput.click());

  // Clicar na área (fora de botões/links) também abre o seletor.
  els.dropzone.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button, a, input, label')) return;
    els.fileInput.click();
  });

  els.fileInput.addEventListener('change', () => {
    addFiles(els.fileInput.files);
    // Limpa para permitir selecionar o mesmo arquivo de novo.
    els.fileInput.value = '';
  });

  els.clearBtn.addEventListener('click', clearAll);
  els.mergeBtn.addEventListener('click', mergeAll);

  els.filename.addEventListener('blur', () => {
    els.filename.value = normalizeFilename(els.filename.value);
  });

  els.filename.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !els.mergeBtn.disabled) {
      event.preventDefault();
      mergeAll();
    }
  });

  // SortableJS: arrastar pelo ícone de pontos, com suporte a toque.
  if (window.Sortable) {
    state.sortable = new window.Sortable(els.list, {
      animation: 170,
      handle: '.drag-handle',
      draggable: '.file-card',
      ghostClass: 'is-ghost',
      chosenClass: 'is-chosen',
      dragClass: 'is-dragging',
      // O handle é um <button>; removemos "button" do filtro padrão.
      filter: 'input, textarea, select, option, a',
      preventOnFilter: true,
      delay: 120,
      delayOnTouchOnly: true,
      touchStartThreshold: 4,
      forceFallback: false,
      onEnd: () => {
        syncOrderFromDom();
        announce(`Ordem atualizada. O primeiro arquivo agora é “${state.items[0]?.file.name ?? ''}”.`);
      },
    });
  }

  setupDragAndDrop();
  setupServiceWorker();
  setupInstall();

  els.filename.value = DEFAULT_FILENAME;
  updateUI();
  updatePositions();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
