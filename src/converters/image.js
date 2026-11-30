/**
 * Conversor de imagens (PNG/JPG) para PDF.
 *
 * - Uma página A4 por imagem, com margem e proporção preservada.
 * - Retrato ou paisagem escolhidos pelo formato da imagem.
 * - Orientação EXIF corrigida: `createImageBitmap(..., { imageOrientation:
 *   'from-image' })` aplica a rotação da câmera. Navegadores antigos caem no
 *   `<img>` + canvas, que também respeita o EXIF nos motores atuais.
 * - Imagens muito grandes são reduzidas (lado maior de 2600 px) para não
 *   estourar a memória ao gerar o PDF.
 */

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 36; // 0,5 polegada
const MAX_EDGE = 2600;
const JPEG_QUALITY = 0.92;

let pdfLibPromise = null;

function loadPdfLib() {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

/** Decodifica a imagem já com a orientação EXIF aplicada. */
async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      try {
        return await createImageBitmap(file);
      } catch {
        /* cai para o elemento <img> abaixo */
      }
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToCanvas(source) {
  const width = source.width;
  const height = source.height;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext('2d', { alpha: true });
  if (!context) throw new Error('O navegador não conseguiu preparar a imagem.');

  // Fundo branco: JPGs opacos e PNGs com transparência ficam legíveis no PDF.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  return canvas;
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Falha ao codificar a imagem.'))),
      type,
      JPEG_QUALITY,
    );
  });
}

/**
 * @param {File} file
 * @returns {Promise<Uint8Array>} bytes do PDF gerado
 */
export async function convert(file) {
  const [{ PDFDocument }, source] = await Promise.all([loadPdfLib(), decodeImage(file)]);
  const canvas = drawToCanvas(source);
  if (typeof source.close === 'function') source.close();

  const isPng = /^image\/png$/i.test(file.type) || /\.png$/i.test(file.name);
  const blob = isPng
    ? await canvasToBlob(canvas, 'image/png')
    : await canvasToBlob(canvas, 'image/jpeg');
  const imageBytes = new Uint8Array(await blob.arrayBuffer());

  const pdf = await PDFDocument.create();
  const image = isPng ? await pdf.embedPng(imageBytes) : await pdf.embedJpg(imageBytes);

  const landscape = canvas.width > canvas.height;
  const pageWidth = landscape ? A4.height : A4.width;
  const pageHeight = landscape ? A4.width : A4.height;
  const page = pdf.addPage([pageWidth, pageHeight]);

  const usableWidth = pageWidth - MARGIN * 2;
  const usableHeight = pageHeight - MARGIN * 2;
  const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;

  page.drawImage(image, {
    x: (pageWidth - drawWidth) / 2,
    y: (pageHeight - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight,
  });

  pdf.setTitle(file.name.replace(/\.[^.]+$/, ''));
  pdf.setProducer('Juntar PDFs');
  pdf.setCreator('Juntar PDFs — imagem convertida no navegador');
  pdf.setCreationDate(new Date());

  return pdf.save();
}
