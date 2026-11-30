/**
 * Gera a lista de arquivos do pré-cache do Service Worker e uma versão
 * baseada no hash do conteúdo de tudo que vai para o cache.
 *
 * Isso garante que:
 *  - todo arquivo do app e das bibliotecas seja cacheado (funciona offline);
 *  - ao rodar "npm run build" depois de alterar o app, o sw.js muda de bytes
 *    e o navegador instala a nova versão do Service Worker.
 *
 * Uso: npm run precache  (o "npm run build" roda vendor, icons e precache)
 */
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const SW_FILE = path.join(ROOT, 'sw.js');

const ROOT_FILES = ['index.html', 'manifest.json'];
const DIRECTORIES = ['css', 'js', 'icons', 'vendor'];

// Só entra no cache o que o app realmente usa em tempo de execução.
const ALLOWED_EXTENSIONS = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.png', '.svg',
  '.bcmap', '.pfb', '.ttf', '.wasm', '.icc', '.txt',
]);
const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

async function walk(relativeDir, output) {
  const directory = path.join(ROOT, relativeDir);
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const relativePath = path.posix.join(relativeDir, entry.name);

    if (entry.isDirectory()) {
      await walk(relativePath, output);
      continue;
    }

    const extension = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) continue;
    if (entry.name.endsWith('.map')) continue;

    output.push(relativePath);
  }
}

function toCacheUrl(relativePath) {
  return `./${relativePath.split(path.sep).join('/')}`;
}

async function main() {
  const files = [...ROOT_FILES];

  for (const directory of DIRECTORIES) {
    try {
      await stat(path.join(ROOT, directory));
    } catch {
      throw new Error(`Pasta ausente: ${directory}/. Rode "npm run vendor" e "npm run icons" antes.`);
    }
    await walk(directory, files);
  }

  files.sort((a, b) => a.localeCompare(b));

  // Versão = hash do caminho + conteúdo de cada arquivo cacheado.
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update(await readFile(path.join(ROOT, file)));
  }
  const version = hash.digest('hex').slice(0, 12);

  const cacheUrls = files.map(toCacheUrl).sort();

  let sw = await readFile(SW_FILE, 'utf8');

  const filesBlock = [
    '/* BUILD:FILES:START */',
    'const PRECACHE_FILES = [',
    ...cacheUrls.map((url) => `  '${url}',`),
    '];',
    '/* BUILD:FILES:END */',
  ].join('\n');

  const versionBlock = [
    '/* BUILD:VERSION:START */',
    `const CACHE_VERSION = '${version}';`,
    '/* BUILD:VERSION:END */',
  ].join('\n');

  const filesPattern = /\/\* BUILD:FILES:START \*\/[\s\S]*?\/\* BUILD:FILES:END \*\//;
  const versionPattern = /\/\* BUILD:VERSION:START \*\/[\s\S]*?\/\* BUILD:VERSION:END \*\//;

  if (!filesPattern.test(sw) || !versionPattern.test(sw)) {
    throw new Error('Marcadores BUILD:FILES / BUILD:VERSION não encontrados em sw.js.');
  }

  sw = sw.replace(filesPattern, filesBlock).replace(versionPattern, versionBlock);

  await writeFile(SW_FILE, sw);

  console.log(`[precache] ${cacheUrls.length} arquivos listados no sw.js (versão ${version}).`);
}

main().catch((error) => {
  console.error('[precache] Falha:', error.message);
  process.exitCode = 1;
});
