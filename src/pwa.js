/**
 * PWA: registro do Service Worker (gerado pelo vite-plugin-pwa/Workbox) e
 * instalação — prompt nativo quando disponível e instruções no iOS.
 */

import { registerSW } from 'virtual:pwa-register';

let ready = false;

/**
 * Registra o Service Worker. O Workbox pré-cacheia o app inteiro, inclusive
 * os chunks carregados sob demanda (Word, Excel, imagem, PDF.js).
 */
export function setupServiceWorker({ onReady } = {}) {
  if (!('serviceWorker' in navigator)) return;

  if (location.protocol === 'file:') {
    console.warn('[Juntar PDFs] Service Worker exige localhost ou HTTPS.');
    return;
  }

  const markReady = () => {
    if (ready) return;
    ready = true;
    onReady?.();
  };

  registerSW({
    immediate: true,
    onOfflineReady: markReady,
    onRegisterError(error) {
      console.warn('[Juntar PDFs] Service Worker não registrado:', error);
    },
  });

  // Em alguns navegadores onOfflineReady só dispara no próximo carregamento.
  navigator.serviceWorker.ready.then(markReady).catch(() => {});
}

/**
 * Configura o botão "Instalar app".
 * @param {{ button: HTMLButtonElement, dialog: HTMLDialogElement, close: HTMLButtonElement, onInstalled?: () => void }} options
 */
export function setupInstall({ button, dialog, close, onInstalled }) {
  let deferredPrompt = null;

  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    button.hidden = true;
    onInstalled?.();
  });

  // iOS não dispara beforeinstallprompt: mostramos as instruções manuais.
  if (isIOS && !standalone) button.hidden = false;

  const recommended = isIOS ? 'ios' : 'other';
  dialog.querySelector(`[data-platform="${recommended}"]`)?.classList.add('is-recommended');

  button.addEventListener('click', async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        await deferredPrompt.userChoice;
      } catch {
        /* o usuário pode fechar o prompt */
      }
      deferredPrompt = null;
      button.hidden = true;
      return;
    }

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });

  close.addEventListener('click', () => dialog.close());

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
