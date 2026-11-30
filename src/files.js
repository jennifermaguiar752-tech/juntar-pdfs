/**
 * Detecção de formato e mensagens para arquivos não suportados.
 *
 * A decisão usa a extensão do nome (mais confiável que o MIME, que alguns
 * sistemas enviam vazio ou genérico) e cai para o MIME quando necessário.
 */

export const KIND_LABELS = {
  pdf: 'PDF',
  image: 'IMG',
  docx: 'WORD',
  excel: 'EXCEL',
};

const EXTENSION_KINDS = new Map([
  ['pdf', 'pdf'],
  ['png', 'image'],
  ['jpg', 'image'],
  ['jpeg', 'image'],
  ['docx', 'docx'],
  ['xlsx', 'excel'],
  ['xls', 'excel'],
]);

const MIME_KINDS = new Map([
  ['application/pdf', 'pdf'],
  ['image/png', 'image'],
  ['image/jpeg', 'image'],
  ['image/jpg', 'image'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'excel'],
  ['application/vnd.ms-excel', 'excel'],
]);

/** Tipos aceitos pelo input[type=file]. */
export const ACCEPT_ATTRIBUTE = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.docx',
  '.xlsx',
  '.xls',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
].join(',');

function getExtension(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

/** Devolve 'pdf' | 'image' | 'docx' | 'excel' | null. */
export function detectKind(file) {
  const byExtension = EXTENSION_KINDS.get(getExtension(file?.name));
  if (byExtension) return byExtension;
  return MIME_KINDS.get(String(file?.type || '').toLowerCase()) || null;
}

export function formatBadgeLabel(kind) {
  return KIND_LABELS[kind] || 'ARQUIVO';
}

const SUGGESTIONS = {
  doc: 'Documentos .doc antigos não são suportados: abra no Word e salve como .docx ou PDF.',
  ppt: 'Apresentações do PowerPoint não são suportadas: exporte como PDF e adicione o PDF.',
  pptx: 'Apresentações do PowerPoint não são suportadas: exporte como PDF e adicione o PDF.',
  gif: 'Envie a imagem como PNG ou JPG.',
  webp: 'Envie a imagem como PNG ou JPG.',
  heic: 'Fotos HEIC do iPhone precisam ser convertidas para JPG ou PNG antes.',
  heif: 'Fotos HEIC do iPhone precisam ser convertidas para JPG ou PNG antes.',
  svg: 'Envie a imagem como PNG ou JPG.',
  txt: 'Envie o texto como PDF ou salve no Word como .docx.',
  rtf: 'Salve o arquivo como .docx ou PDF antes de adicionar.',
  odt: 'Salve o arquivo como .docx ou PDF antes de adicionar.',
  ods: 'Salve a planilha como .xlsx ou PDF antes de adicionar.',
  csv: 'Abra a planilha no Excel e salve como .xlsx, ou exporte como PDF.',
};

/** Explica, em pt-BR, por que um arquivo foi recusado e o que fazer. */
export function describeUnsupported(file) {
  const extension = getExtension(file?.name);
  const suggestion = SUGGESTIONS[extension]
    || 'Envie PDF, PNG, JPG, DOCX, XLSX ou XLS.';
  return `“${file?.name || 'arquivo'}” não é um formato suportado. ${suggestion}`;
}

/** Junta várias recusas em uma única mensagem curta. */
export function describeUnsupportedList(files) {
  if (files.length === 1) return describeUnsupported(files[0]);

  const names = files.slice(0, 2).map((file) => `“${file.name}”`).join(' e ');
  const extra = files.length > 2 ? ` e mais ${files.length - 2}` : '';
  return `${names}${extra} não têm formato suportado. Aceitamos PDF, PNG, JPG, DOCX, XLSX e XLS.`;
}
