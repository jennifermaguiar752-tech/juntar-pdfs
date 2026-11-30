/**
 * Copia as bibliotecas necessárias de node_modules/ para vendor/.
 *
 * Motivo: o app precisa funcionar 100% offline e sem CDN. Os arquivos em
 * vendor/ ficam versionados no projeto, então o site pode ser servido como
 * arquivos estáticos puros (GitHub Pages, Netlify, Vercel, etc.).
 */
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const VENDOR = path.join(ROOT, 'vendor');

/** Arquivos únicos: [origem em node_modules, destino em vendor] */
const FILES = [
  ['pdf-lib/dist/pdf-lib.min.js', 'pdf-lib.min.js'],
  ['sortablejs/Sortable.min.js', 'Sortable.min.js'],
  ['pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
];

/** Pastas de recursos do PDF.js (CMaps e fontes padrão para PDFs sem fonte embutida). */
const DIRS = [
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
];

/** Licenças copiadas junto para cumprir as licenças das bibliotecas. */
const LICENSES = [
  ['pdfjs-dist/LICENSE', 'pdfjs/LICENSE'],
  ['pdf-lib/LICENSE.md', 'pdf-lib-LICENSE.md'],
  ['sortablejs/LICENSE', 'SortableJS-LICENSE'],
];

function assertDeps() {
  if (!existsSync(NODE_MODULES)) {
    throw new Error('node_modules não encontrado. Rode "npm install" antes.');
  }
}

/** Remove o comentário de sourceMappingURL (o .map não é publicado). */
async function copyStripped(from, to) {
  const source = await readFile(from, 'utf8');
  const cleaned = source.replace(/\n?\/\/# sourceMappingURL=.*$/gm, '');
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, cleaned);
}

async function main() {
  assertDeps();

  // Recria vendor/ para evitar arquivos órfãos de versões antigas.
  await rm(VENDOR, { recursive: true, force: true });
  await mkdir(VENDOR, { recursive: true });

  for (const [from, to] of FILES) {
    const src = path.join(NODE_MODULES, from);
    if (!existsSync(src)) throw new Error(`Arquivo não encontrado: ${from}`);
    await copyStripped(src, path.join(VENDOR, to));
  }

  for (const [from, to] of DIRS) {
    const src = path.join(NODE_MODULES, from);
    if (!existsSync(src)) throw new Error(`Pasta não encontrada: ${from}`);
    await cp(src, path.join(VENDOR, to), { recursive: true });
  }

  for (const [from, to] of LICENSES) {
    const src = path.join(NODE_MODULES, from);
    if (existsSync(src)) await cp(src, path.join(VENDOR, to));
  }

  console.log('[vendor] Bibliotecas copiadas para vendor/.');
}

main().catch((error) => {
  console.error('[vendor] Falha:', error.message);
  process.exitCode = 1;
});
