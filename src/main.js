/**
 * Juntar PDFs — controlador da aplicação.
 *
 * Fluxo: adicionar arquivos → conversão sequencial em segundo plano (imagem,
 * Word, Excel) → miniatura e contagem de páginas via PDF.js → reordenação →
 * junção com pdf-lib → download. Tudo no navegador.
 */

import '../css/styles.css';
import Sortable from 'sortablejs';

import { DEFAULT_FILENAME, formatBytes, nextFrame, normalizeFilename, plural, truncate } from './format.js';
import { detectKind, describeUnsupportedList } from './files.js';
import { analyzePdf } from './pdfjs.js';
import { convertToPdf } from './converters/index.js';
import { MergeError, mergePdfs } from './merge.js';
import { initPreview, openPreview } from './preview.js';
import { setupInstall, setupServiceWorker } from './pwa.js';
import * as ui from './ui.js';

/* --------------------------------------------------------------------------
 * Estado
 * ------------------------------------------------------------------------ */

const items = [];
let sequence = 0;
let merging = false;
let sortable = null;
let conversionChain = Promise.resolve();

/* --------------------------------------------------------------------------
 * Adição de arquivos
 * ------------------------------------------------------------------------ */

function createItem(file, kind) {
  sequence += 1;
  return {
    id: `file-${Date.now().toString(36)}-${sequence}`,
    file,
    name: file.name,
    kind,
    size: file.size,
    status: 'queued',
    statusText: 'Na fila',
    pages: 0,
    thumbUrl: null,
    pdfBytes: null,
    error: null,
    removed: false,
    refs: null,
  };
}

function addFiles(fileList) {
  if (merging) {
    ui.showToast('Aguarde a geração do PDF atual terminar.', 'warning');
    return;
  }

  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const accepted = [];
  const rejected = [];

  for (const file of files) {
    const kind = detectKind(file);
    if (kind) accepted.push({ file, kind });
    else rejected.push(file);
  }

  if (rejected.length > 0) {
    ui.showToast(describeUnsupportedList(rejected), 'warning', 9000);
  }

  if (accepted.length === 0) return;

  for (const { file, kind } of accepted) {
    const item = createItem(file, kind);
    items.push(item);
    ui.appendCard(item, { onPreview: previewItem, onMove: moveItem, onRemove: removeItem });
  }

  ui.updatePositions(items);
  refreshControls();
  ui.announce(`${plural(accepted.length, 'arquivo adicionado', 'arquivos adicionados')}.`);

  enqueueConversions();
}

/* --------------------------------------------------------------------------
 * Conversão sequencial (uma por vez para não estourar a memória)
 * ------------------------------------------------------------------------ */

function enqueueConversions() {
  conversionChain = conversionChain
    .then(runConversionQueue)
    .catch((error) => console.error('[Juntar PDFs] Erro na fila de conversão:', error));
}

async function runConversionQueue() {
  let item = items.find((candidate) => candidate.status === 'queued' && !candidate.removed);
  while (item) {
    await processItem(item);
    item = items.find((candidate) => candidate.status === 'queued' && !candidate.removed);
  }
}

function formatProcessError(error, item) {
  const message = String(error?.message || '').trim();

  if (item.kind === 'pdf') {
    const name = error?.name || '';
    if (name === 'PasswordException' || /password/i.test(message)) {
      return `“${item.name}” está protegido por senha. Remova a proteção e adicione novamente.`;
    }
    if (name === 'InvalidPDFException' || /invalid pdf|no pdf header|failed to parse/i.test(message)) {
      return `“${item.name}” não é um PDF válido ou está corrompido.`;
    }
    if (name === 'MissingPDFException') {
      return `“${item.name}” não pôde ser lido. Tente adicioná-lo novamente.`;
    }
    return `Não foi possível abrir “${item.name}”. O arquivo pode estar corrompido ou em um formato não suportado.`;
  }

  return `Falha ao converter “${item.name}”: ${message || 'formato não suportado.'}`;
}

async function processItem(item) {
  item.status = 'converting';
  item.statusText = item.kind === 'pdf' ? 'Lendo PDF…' : 'Convertendo…';
  ui.updateCard(item);
  refreshControls();

  try {
    let bytes;

    if (item.kind === 'pdf') {
      bytes = new Uint8Array(await item.file.arrayBuffer());
    } else {
      bytes = await convertToPdf(item, {
        onProgress: (fraction) => {
          if (item.removed) return;
          const percent = Math.round(Math.min(0.99, Math.max(0, fraction)) * 100);
          item.statusText = `Convertendo… ${percent}%`;
          ui.updateCard(item);
        },
      });
      if (item.removed) return;
      item.statusText = 'Gerando prévia…';
      ui.updateCard(item);
      await nextFrame();
    }

    const { pages, thumbBlob } = await analyzePdf(bytes);
    if (item.removed) return;

    item.pdfBytes = bytes;
    item.pages = pages;
    if (thumbBlob) item.thumbUrl = URL.createObjectURL(thumbBlob);
    item.status = 'ready';
    item.statusText = 'Pronto';
    item.error = null;

    ui.announce(`“${item.name}” está pronto: ${plural(pages, 'página', 'páginas')}.`);
  } catch (error) {
    console.error('[Juntar PDFs] Falha ao processar:', item.name, error);
    if (item.removed) return;

    item.status = 'error';
    item.statusText = 'Erro';
    item.error = formatProcessError(error, item);
    ui.showToast(item.error, 'error', 12000);
    ui.announce(`Erro em “${item.name}”.`);
  } finally {
    if (!item.removed) {
      ui.updateCard(item);
      refreshControls();
    }
  }
}

/* --------------------------------------------------------------------------
 * Ordenação, remoção e limpeza
 * ------------------------------------------------------------------------ */

function moveItem(id, direction) {
  if (merging) return;

  const index = items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return;

  const [item] = items.splice(index, 1);
  items.splice(target, 0, item);

  ui.moveCardDom(item, target);
  ui.updatePositions(items);
  refreshControls();

  ui.announce(`“${item.name}” agora está na posição ${target + 1} de ${items.length}.`);

  const preferred = direction < 0 ? item.refs.up : item.refs.down;
  const fallback = direction < 0 ? item.refs.down : item.refs.up;
  if (!preferred.disabled) preferred.focus();
  else if (!fallback.disabled) fallback.focus();
  else item.refs.grip.focus();
}

function releaseItem(item) {
  item.removed = true;
  if (item.thumbUrl) {
    URL.revokeObjectURL(item.thumbUrl);
    item.thumbUrl = null;
  }
  item.pdfBytes = null;
  item.file = null;
}

function removeItem(id) {
  if (merging) return;

  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return;

  const [item] = items.splice(index, 1);
  ui.removeCard(item);
  releaseItem(item);

  ui.updatePositions(items);
  refreshControls();
  ui.announce(`“${item.name}” foi removido. ${plural(items.length, 'arquivo na lista', 'arquivos na lista')}.`);

  const next = items[Math.min(index, items.length - 1)];
  if (next) next.refs.grip.focus();
  else ui.els.addBtn.focus();
}

function clearAll() {
  if (merging || items.length === 0) return;

  for (const item of items) {
    ui.removeCard(item);
    releaseItem(item);
  }

  items.length = 0;
  ui.updatePositions(items);
  refreshControls();
  ui.hideProgress();
  ui.announce('Lista limpa. Todos os arquivos foram removidos.');
  ui.els.addBtn.focus();
}

function syncOrderFromDom() {
  const order = Array.from(ui.els.list.children).map((element) => element.dataset.id);
  if (order.length !== items.length) return;

  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  ui.updatePositions(items);
  refreshControls();
  ui.announce(`Ordem atualizada. O primeiro arquivo agora é “${items[0]?.name ?? ''}”.`);
}

/* --------------------------------------------------------------------------
 * Estados dos controles
 * ------------------------------------------------------------------------ */

function refreshControls() {
  const count = items.length;
  const readyCount = items.filter((item) => item.status === 'ready').length;
  const failedCount = items.filter((item) => item.status === 'error').length;
  const pending = items.some((item) => item.status === 'queued' || item.status === 'converting');
  const totalPages = items.reduce((sum, item) => sum + (item.pages || 0), 0);
  const totalSize = items.reduce((sum, item) => sum + (item.size || 0), 0);

  let hint = 'Adicione pelo menos 1 arquivo para gerar um PDF.';
  if (pending) hint = 'Convertendo os arquivos. Aguarde para juntar.';
  else if (readyCount === 1 && failedCount === 0) hint = 'Com 1 arquivo, ele é convertido em PDF e baixado.';
  else if (readyCount >= 1 && failedCount > 0) hint = `A união segue a lista. ${plural(failedCount, 'arquivo com erro será ignorado', 'arquivos com erro serão ignorados')}.`;
  else if (readyCount > 1) hint = 'A união segue exatamente a ordem da lista acima.';

  let summary = 'Nenhum arquivo adicionado ainda.';
  if (count > 0) {
    summary = `${plural(count, 'arquivo', 'arquivos')} · ${plural(totalPages, 'página', 'páginas')} · ${formatBytes(totalSize)}`;
    if (failedCount > 0) summary += ` · ${plural(failedCount, 'arquivo com erro', 'arquivos com erro')}`;
  }

  ui.setControls({
    mergeDisabled: merging || readyCount === 0 || pending,
    clearDisabled: merging || count === 0,
    mergeLabel: merging ? 'Juntando…' : 'Juntar em PDF',
    hint,
    summary,
    count,
    filenameDisabled: merging,
  });
}

function setMerging(value) {
  merging = value;
  ui.setBusy(value);
  sortable?.option('disabled', value);
  if (!value) refreshControls();
}

/* --------------------------------------------------------------------------
 * Junção e download
 * ------------------------------------------------------------------------ */

async function mergeAll() {
  if (merging) return;

  const ready = items.filter((item) => item.status === 'ready' && !item.removed);
  const pending = items.some((item) => item.status === 'queued' || item.status === 'converting');
  const failed = items.filter((item) => item.status === 'error');

  if (pending) {
    ui.showToast('Aguarde a conversão dos arquivos terminar.', 'warning');
    return;
  }

  if (ready.length === 0) {
    ui.showToast('Adicione pelo menos 1 arquivo para gerar o PDF.', 'warning');
    return;
  }

  const filename = normalizeFilename(ui.els.filename.value);
  ui.els.filename.value = filename;

  if (failed.length > 0) {
    ui.showToast(
      `${plural(failed.length, 'arquivo com erro foi ignorado', 'arquivos com erro foram ignorados')}: ${failed.map((item) => `“${item.name}”`).join(', ')}.`,
      'warning',
      9000,
    );
  }

  setMerging(true);
  ui.showProgress(2, 'Preparando os arquivos…');
  await nextFrame();

  try {
    const bytes = await mergePdfs(ready, {
      filename,
      onProgress: (percent, label) => ui.setProgress(percent, label),
    });

    ui.setProgress(96, 'Iniciando o download…');
    await nextFrame();
    ui.downloadPdf(bytes, filename);

    ui.setProgress(100, `Pronto! “${filename}” foi gerado.`);
    ui.showToast(
      `“${filename}” foi gerado com ${plural(ready.length, 'arquivo', 'arquivos')}.`,
      'success',
      8000,
    );
    ui.announce(`PDF gerado: ${filename}. O download começou.`);
  } catch (error) {
    console.error('[Juntar PDFs] Falha ao juntar:', error);
    const message = error instanceof MergeError
      ? error.message
      : `Não foi possível juntar os arquivos: ${truncate(error?.message || 'erro inesperado.', 160)}`;

    ui.failProgress(message);
    ui.showToast(message, 'error', 12000);
    ui.announce(`Falha ao juntar: ${message}`);
  } finally {
    setMerging(false);
    ui.scheduleHideProgress(9000);
  }
}

/* --------------------------------------------------------------------------
 * Prévia
 * ------------------------------------------------------------------------ */

async function previewItem(item) {
  try {
    await openPreview(item);
  } catch (error) {
    ui.showToast(`Não foi possível abrir a prévia de “${item.name}”: ${error?.message || 'erro inesperado.'}`, 'error', 9000);
  }
}

/* --------------------------------------------------------------------------
 * Arrastar e soltar arquivos do sistema
 * ------------------------------------------------------------------------ */

function setupDragAndDrop() {
  const zone = ui.els.dropzone;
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
    if (event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)) return;
    zone.classList.remove('is-dragover');
  });

  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-dragover');
    addFiles(event.dataTransfer?.files);
  });

  document.addEventListener('dragover', (event) => {
    if (!hasFiles(event) || insideZone(event.target)) return;
    event.preventDefault();
  });

  document.addEventListener('drop', (event) => {
    if (!hasFiles(event) || insideZone(event.target)) return;
    event.preventDefault();
    ui.showToast('Solte os arquivos na área “Arraste seus arquivos para cá”.', 'info', 5000);
  });
}

/* --------------------------------------------------------------------------
 * Inicialização
 * ------------------------------------------------------------------------ */

function init() {
  ui.initUI();
  const { els } = ui;

  if (els.filename) els.filename.value = DEFAULT_FILENAME;

  els.addBtn.addEventListener('click', () => els.fileInput.click());

  els.dropzone.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button, a, input, label, summary')) return;
    els.fileInput.click();
  });

  els.fileInput.addEventListener('change', () => {
    addFiles(els.fileInput.files);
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

  sortable = new Sortable(els.list, {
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
    onEnd: syncOrderFromDom,
  });

  setupDragAndDrop();
  setupServiceWorker({
    onReady: () => {
      els.offlineBadge.hidden = false;
    },
  });

  setupInstall({
    button: els.installBtn,
    dialog: els.installDialog,
    close: els.installClose,
    onInstalled: () => ui.showToast('App instalado. Você já pode abri-lo pela tela inicial.', 'success', 8000),
  });

  initPreview();

  if (location.protocol === 'file:') {
    ui.showToast(
      'O modo offline precisa de http://localhost ou HTTPS. Rode "npm run dev" e abra pelo endereço local.',
      'warning',
      12000,
    );
  }

  refreshControls();
  ui.updatePositions(items);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
