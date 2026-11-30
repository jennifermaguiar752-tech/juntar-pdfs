/**
 * Conversor de planilhas (.xlsx/.xls) para PDF com SheetJS + jsPDF/autotable.
 *
 * - Cada aba com conteúdo vira uma seção do PDF, começando em página nova.
 * - O cabeçalho (primeira linha) se repete no topo de cada página.
 * - Abas vazias são ignoradas.
 * - Orientação paisagem automática quando a tabela é larga.
 * - O texto do PDF é real (selecionável), diferente da conversão de Word.
 */

let xlsxPromise = null;
let jspdfPromise = null;
let autotablePromise = null;

function loadXlsx() {
  if (!xlsxPromise) xlsxPromise = import('xlsx');
  return xlsxPromise;
}

function loadJsPdf() {
  if (!jspdfPromise) jspdfPromise = import('jspdf');
  return jspdfPromise;
}

function loadAutoTable() {
  if (!autotablePromise) {
    autotablePromise = import('jspdf-autotable').then((mod) => mod.default ?? mod.autoTable);
  }
  return autotablePromise;
}

function isBlankRow(row) {
  return !row || row.every((cell) => String(cell ?? '').trim() === '');
}

/** Converte a aba em matriz de strings, descartando linhas vazias do fim. */
function sheetToRows(XLSX, worksheet) {
  const matrix = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });

  const rows = matrix
    .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []))
    .filter((row) => !isBlankRow(row));

  // Remove colunas totalmente vazias à direita para não abrir espaço em branco.
  let lastColumn = 0;
  for (const row of rows) {
    for (let index = row.length - 1; index >= 0; index -= 1) {
      if (row[index].trim() !== '') {
        lastColumn = Math.max(lastColumn, index + 1);
        break;
      }
    }
  }

  return rows.map((row) => row.slice(0, lastColumn));
}

/** Estimativa de largura em "caracteres" para decidir retrato x paisagem. */
function estimateWidth(rows) {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  let total = 0;

  for (let column = 0; column < columns; column += 1) {
    const longest = Math.max(0, ...rows.map((row) => String(row[column] ?? '').length));
    total += Math.min(longest, 40);
  }

  return { columns, total };
}

/**
 * @param {File} file
 * @param {{ onProgress?: (fraction: number) => void }} [context]
 * @returns {Promise<Uint8Array>}
 */
export async function convert(file, context = {}) {
  const XLSX = await loadXlsx();

  let workbook;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    workbook = XLSX.read(data, { type: 'array' });
  } catch (error) {
    throw new Error(
      'não foi possível ler esta planilha. O arquivo pode estar corrompido ou protegido por senha.',
      { cause: error },
    );
  }

  const sheets = [];
  for (const name of workbook.SheetNames) {
    const worksheet = workbook.Sheets[name];
    if (!worksheet || !worksheet['!ref']) continue;

    const rows = sheetToRows(XLSX, worksheet);
    if (rows.length === 0) continue;

    sheets.push({ name, rows });
  }

  if (sheets.length === 0) {
    throw new Error('a planilha não tem células com conteúdo.');
  }

  const [{ jsPDF }, autoTable] = await Promise.all([loadJsPdf(), loadAutoTable()]);

  let doc = null;

  sheets.forEach((sheet, index) => {
    const { columns, total } = estimateWidth(sheet.rows);
    const landscape = columns > 6 || total > 95;

    const pageWidth = landscape ? 297 : 210;
    const pageHeight = landscape ? 210 : 297;

    if (!doc) {
      doc = new jsPDF({
        orientation: landscape ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });
    } else {
      doc.addPage('a4', landscape ? 'landscape' : 'portrait');
    }

    // Título da aba
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(30, 36, 54);
    doc.text(sheet.name, 10, 13);

    const [head, ...body] = sheet.rows;
    const hasHeader = sheet.rows.length > 1;

    autoTable(doc, {
      startY: 18,
      head: hasHeader ? [head] : undefined,
      body: hasHeader ? body : sheet.rows,
      theme: 'grid',
      margin: { left: 10, right: 10, top: 18, bottom: 14 },
      styles: {
        font: 'helvetica',
        fontSize: columns > 10 ? 7 : 8,
        cellPadding: 1.6,
        overflow: 'linebreak',
        lineColor: [214, 219, 232],
        lineWidth: 0.1,
        textColor: [30, 36, 54],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [67, 56, 202],
        textColor: 255,
        fontStyle: 'bold',
        halign: 'left',
      },
      alternateRowStyles: { fillColor: [247, 248, 253] },
      // Repete o cabeçalho no topo de cada página.
      showHead: 'everyPage',
      // Se uma linha não couber, ela quebra em vez de invadir a margem.
      rowPageBreak: 'avoid',
    });

    // Rodapé: nome da aba e número da página.
    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(125, 133, 154);
      doc.text(
        `${sheet.name} · página ${page} de ${pageCount}`,
        pageWidth - 10,
        pageHeight - 6,
        { align: 'right' },
      );
    }

    context.onProgress?.((index + 1) / sheets.length);
  });

  if (!doc) throw new Error('a planilha não tem conteúdo para converter.');
  return doc.output('arraybuffer');
}
