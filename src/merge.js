/**
 * Junção dos arquivos na ordem da lista (pdf-lib).
 *
 * Funciona tanto com PDFs originais quanto com os PDFs gerados pelos
 * conversores (imagem, Word, Excel). Com 1 arquivo, apenas normaliza o PDF
 * (metadados e nome), funcionando como conversor simples.
 */

export class MergeError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'MergeError';
  }
}

function describeLoadError(error, filename) {
  const message = String(error?.message || '');

  if (/encrypt/i.test(message)) {
    return `“${filename}” está protegido por senha. Remova a senha desse arquivo e tente de novo.`;
  }
  if (/no pdf header|failed to parse|invalid|expected/i.test(message)) {
    return `“${filename}” está corrompido ou não é um PDF válido.`;
  }
  return `Não foi possível ler “${filename}”. ${String(message).slice(0, 140) || 'Formato não suportado.'}`;
}

/**
 * @param {Array<{file: File, pdfBytes?: Uint8Array|null, name: string}>} items
 * @param {{ filename: string, onProgress?: (percent: number, label: string) => void }} options
 * @returns {Promise<Uint8Array>}
 */
export async function mergePdfs(items, { filename, onProgress = () => {} }) {
  const { PDFDocument } = await import('pdf-lib');
  const total = items.length;
  const title = filename.replace(/\.pdf$/i, '');

  const output = await PDFDocument.create();
  output.setProducer('Juntar PDFs');
  output.setCreator('Juntar PDFs — processamento no navegador');
  output.setTitle(title);
  output.setCreationDate(new Date());
  output.setModificationDate(new Date());

  for (let index = 0; index < total; index += 1) {
    const item = items[index];
    const name = item.name;
    const base = 4 + (index / total) * 76;

    onProgress(base, `Lendo “${name}” (${index + 1} de ${total})…`);
    await new Promise((resolve) => setTimeout(resolve, 0));

    let bytes;
    try {
      bytes = item.pdfBytes
        ? item.pdfBytes
        : new Uint8Array(await item.file.arrayBuffer());
    } catch (error) {
      throw new MergeError(
        `Não foi possível ler “${name}”. O arquivo pode ter sido movido ou estar bloqueado.`,
        { cause: error },
      );
    }

    let source;
    try {
      source = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (error) {
      throw new MergeError(describeLoadError(error, name), { cause: error });
    }

    onProgress(base + (76 / total) * 0.5, `Copiando as páginas de “${name}”…`);
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const pages = await output.copyPages(source, source.getPageIndices());
      for (const page of pages) output.addPage(page);
    } catch (error) {
      throw new MergeError(
        `Não foi possível copiar as páginas de “${name}”. O arquivo pode estar protegido ou corrompido.`,
        { cause: error },
      );
    }
  }

  onProgress(86, 'Gerando o arquivo final…');
  await new Promise((resolve) => setTimeout(resolve, 0));

  const bytes = await output.save();
  onProgress(94, 'Finalizando…');
  return bytes;
}
