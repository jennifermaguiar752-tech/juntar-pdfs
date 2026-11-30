/**
 * Utilidades de formatação e de fluxo.
 */

export const DEFAULT_FILENAME = 'documento-unido.pdf';

export function formatBytes(bytes) {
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

export function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Cede o controle para a interface pintar o progresso antes da próxima etapa.
 * Usa setTimeout (e não requestAnimationFrame) para continuar funcionando com
 * a aba em segundo plano, onde o rAF fica pausado.
 */
export function nextFrame() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function truncate(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Normaliza o nome digitado: mantém .pdf, remove caracteres inválidos. */
export function normalizeFilename(raw) {
  let name = String(raw || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');

  if (!name) name = DEFAULT_FILENAME.replace(/\.pdf$/i, '');
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  return name.slice(-180);
}
