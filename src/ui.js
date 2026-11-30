/**
 * Camada de interface: cards da lista, status de conversão, avisos, progresso
 * e download. Não conhece detalhes de conversão — só recebe estado pronto.
 */

import { formatBytes, plural } from './format.js';
import { formatBadgeLabel } from './files.js';

const MAX_TOASTS = 3;

const STATUS_TEXT = {
  queued: 'Na fila',
  converting: 'Convertendo…',
  ready: 'Pronto',
  error: 'Erro',
};

export const els = {};
let busy = false;
let hideTimer = 0;

const $ = (selector) => document.querySelector(selector);

export function initUI() {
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

  return els;
}

/* --------------------------------------------------------------------------
 * Ícones e avisos
 * ------------------------------------------------------------------------ */

export function makeIcon(name, extraClass = '') {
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

export function announce(message) {
  if (!els.srStatus) return;
  els.srStatus.textContent = '';
  window.setTimeout(() => {
    els.srStatus.textContent = message;
  }, 60);
}

export function showToast(message, type = 'info', duration = 6000) {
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
 * Cards
 * ------------------------------------------------------------------------ */

function iconButton(iconName, label, onClick, extraClass = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `icon-btn ${extraClass}`.trim();
  button.setAttribute('aria-label', label);
  button.title = label;
  button.appendChild(makeIcon(iconName));
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

/**
 * Cria o card e guarda as referências em `item.refs`.
 * @param {object} item
 * @param {{ onPreview: (item: object) => void, onMove: (id: string, dir: number) => void, onRemove: (id: string) => void }} handlers
 */
export function appendCard(item, handlers) {
  const card = document.createElement('li');
  card.className = 'file-card';
  card.dataset.id = item.id;
  card.dataset.kind = item.kind;

  const position = document.createElement('span');
  position.className = 'file-card__position';
  const positionSr = document.createElement('span');
  positionSr.className = 'visually-hidden';
  positionSr.textContent = 'Posição ';
  const positionNumber = document.createElement('span');
  positionNumber.className = 'pos-number';
  positionNumber.textContent = '0';
  position.append(positionSr, positionNumber);

  const thumb = document.createElement('div');
  thumb.className = 'file-card__thumb is-loading';
  thumb.setAttribute('aria-hidden', 'true');
  thumb.appendChild(makeIcon('file'));

  const info = document.createElement('div');
  info.className = 'file-card__info';

  const name = document.createElement('h3');
  name.className = 'file-card__name';
  name.textContent = item.name;
  name.title = item.name;

  const badges = document.createElement('div');
  badges.className = 'file-card__badges';
  const badge = document.createElement('span');
  badge.className = `format-tag format-tag--${item.kind}`;
  badge.textContent = formatBadgeLabel(item.kind);
  const status = document.createElement('span');
  status.className = 'status-chip status-chip--queued';
  status.textContent = STATUS_TEXT.queued;
  badges.append(badge, status);

  const meta = document.createElement('p');
  meta.className = 'file-card__meta';

  const errorEl = document.createElement('p');
  errorEl.className = 'file-card__error';
  errorEl.hidden = true;

  info.append(name, badges, meta, errorEl);

  const actions = document.createElement('div');
  actions.className = 'file-card__actions';

  const preview = iconButton('eye', `Visualizar “${item.name}”`, () => handlers.onPreview(item));
  const up = iconButton('arrow-up', `Mover “${item.name}” para cima`, () => handlers.onMove(item.id, -1));
  const down = iconButton('arrow-down', `Mover “${item.name}” para baixo`, () => handlers.onMove(item.id, 1));
  const remove = iconButton(
    'trash',
    `Remover “${item.name}” da lista`,
    () => handlers.onRemove(item.id),
    'icon-btn--danger',
  );
  actions.append(preview, up, down, remove);

  const grip = iconButton('grip', `Arrastar “${item.name}” para reordenar`, null, 'drag-handle');

  card.append(position, thumb, info, actions, grip);
  els.list.appendChild(card);

  item.refs = { card, position: positionNumber, thumb, name, badge, status, meta, errorEl, preview, up, down, remove, grip, thumbImg: null };
  updateCard(item);
  return card;
}

/** Atualiza miniatura, etiquetas, status e metadados. */
export function updateCard(item) {
  const refs = item.refs;
  if (!refs) return;

  const processing = item.status === 'queued' || item.status === 'converting';
  const failed = item.status === 'error';

  refs.card.dataset.status = item.status;
  refs.card.classList.toggle('is-error', failed);
  refs.card.setAttribute('aria-busy', String(processing));

  refs.status.className = `status-chip status-chip--${item.status}`;
  refs.status.textContent = item.statusText || STATUS_TEXT[item.status] || '';

  refs.thumb.classList.toggle('is-loading', processing && !item.thumbUrl);
  if (item.thumbUrl) {
    if (!refs.thumbImg) {
      refs.thumb.replaceChildren();
      const image = document.createElement('img');
      image.alt = '';
      image.decoding = 'async';
      refs.thumbImg = image;
      refs.thumb.appendChild(image);
    }
    if (refs.thumbImg.src !== item.thumbUrl) refs.thumbImg.src = item.thumbUrl;
  }

  if (failed) {
    refs.meta.textContent = formatBytes(item.size);
    refs.errorEl.hidden = false;
    refs.errorEl.textContent = item.error || 'Não foi possível processar este arquivo.';
  } else {
    refs.errorEl.hidden = true;
    refs.errorEl.textContent = '';
    refs.meta.textContent = item.pages > 0
      ? `${plural(item.pages, 'página', 'páginas')} · ${formatBytes(item.size)}`
      : `${formatBytes(item.size)} · ${item.statusText || STATUS_TEXT[item.status]}`;
  }

  refs.preview.disabled = item.status !== 'ready';
  refs.preview.setAttribute(
    'aria-label',
    item.status === 'ready'
      ? `Visualizar “${item.name}”`
      : `Prévia de “${item.name}” disponível depois da conversão`,
  );
  refs.remove.disabled = busy;
  refs.grip.disabled = busy;
  refs.up.disabled = busy;
  refs.down.disabled = busy;
}

/** Renumera a lista e ajusta os botões de mover. */
export function updatePositions(items) {
  items.forEach((item, index) => {
    const refs = item.refs;
    if (!refs) return;

    refs.position.textContent = String(index + 1);
    refs.card.dataset.position = String(index + 1);

    refs.up.disabled = busy || index === 0;
    refs.down.disabled = busy || index === items.length - 1;
    refs.remove.disabled = busy;
    refs.grip.disabled = busy;

    refs.up.setAttribute('aria-label', `Mover “${item.name}” para cima (posição ${index + 1} de ${items.length})`);
    refs.down.setAttribute('aria-label', `Mover “${item.name}” para baixo (posição ${index + 1} de ${items.length})`);
    refs.preview.setAttribute('aria-label', `Visualizar “${item.name}” (posição ${index + 1})`);
    refs.remove.setAttribute('aria-label', `Remover “${item.name}” da lista`);
    refs.grip.setAttribute('aria-label', `Arrastar “${item.name}” para reordenar (posição ${index + 1})`);
  });
}

export function moveCardDom(item, index) {
  const reference = els.list.children[index] ?? null;
  els.list.insertBefore(item.refs.card, reference);
}

export function removeCard(item) {
  item.refs?.card.remove();
}

export function setBusy(value) {
  busy = value;
  els.app?.setAttribute('aria-busy', String(value));
  els.addBtn.disabled = value;
  els.fileInput.disabled = value;
  if (value) els.clearBtn.disabled = true;
}

export function setControls({ mergeDisabled, clearDisabled, mergeLabel, hint, summary, count, filenameDisabled }) {
  els.mergeBtn.disabled = mergeDisabled;
  els.clearBtn.disabled = clearDisabled;
  if (typeof mergeLabel === 'string') els.mergeLabel.textContent = mergeLabel;
  if (typeof hint === 'string') els.mergeHint.textContent = hint;
  if (typeof summary === 'string') els.summary.textContent = summary;
  if (typeof count === 'number') els.count.textContent = String(count);
  if (typeof filenameDisabled === 'boolean') els.filename.disabled = filenameDisabled;
}

/* --------------------------------------------------------------------------
 * Progresso e download
 * ------------------------------------------------------------------------ */

export function setProgress(value, label) {
  if (!els.progress) return;
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  els.progressBar.style.width = `${clamped}%`;
  els.progressbar.setAttribute('aria-valuenow', String(clamped));
  if (typeof label === 'string') els.progressLabel.textContent = label;
}

export function showProgress(value, label) {
  window.clearTimeout(hideTimer);
  els.progress.hidden = false;
  els.progress.classList.remove('is-error');
  setProgress(value, label);
}

export function hideProgress() {
  window.clearTimeout(hideTimer);
  els.progress.hidden = true;
  els.progress.classList.remove('is-error');
  setProgress(0, 'Preparando…');
}

export function failProgress(message) {
  window.clearTimeout(hideTimer);
  els.progress.hidden = false;
  els.progress.classList.add('is-error');
  els.progressLabel.textContent = message;
}

export function scheduleHideProgress(delay = 9000) {
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => hideProgress(), delay);
}

export function downloadPdf(bytes, filename) {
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

  // Libera memória depois que o download já começou.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
