/**
 * Copia os recursos auxiliares do PDF.js (CMaps, fontes padrão e decodificadores
 * de imagem) para `public/pdfjs/`. Roda antes de `dev` e de `build`.
 *
 * Assim o app não depende de CDN e o Workbox consegue pré-cachear tudo.
 */

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules/pdfjs-dist');
const target = resolve(root, 'public/pdfjs');

if (!existsSync(source)) {
  console.error('[pdfjs] node_modules/pdfjs-dist não encontrado. Rode "npm install".');
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

// Apenas o que o PDF.js 4.x realmente busca em tempo de execução.
for (const folder of ['cmaps', 'standard_fonts']) {
  const from = resolve(source, folder);
  if (!existsSync(from)) continue;
  cpSync(from, resolve(target, folder), { recursive: true });
  console.log(`[pdfjs] copiado ${folder}`);
}

console.log('[pdfjs] recursos prontos em public/pdfjs');
