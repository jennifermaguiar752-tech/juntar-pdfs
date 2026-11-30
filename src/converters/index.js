/**
 * Registro de conversores com carregamento sob demanda.
 *
 * Cada formato só baixa (e só executa) o chunk correspondente quando o usuário
 * adiciona um arquivo daquele tipo — o app abre rápido e continua funcionando
 * offline porque o Service Worker pré-cacheia todos os chunks no 1º acesso.
 */

const LOADERS = {
  image: () => import('./image.js'),
  docx: () => import('./docx.js'),
  excel: () => import('./excel.js'),
};

/**
 * @param {{ kind: string, file: File }} item
 * @param {{ onProgress?: (fraction: number) => void }} [context]
 * @returns {Promise<Uint8Array>}
 */
export async function convertToPdf(item, context = {}) {
  const loader = LOADERS[item.kind];
  if (!loader) throw new Error('Este formato ainda não tem conversor.');

  const module = await loader();
  const result = await module.convert(item.file, context);
  // Normaliza para Uint8Array (pdf-lib pode devolver ArrayBuffer em alguns casos).
  return result instanceof Uint8Array ? result : new Uint8Array(result);
}
