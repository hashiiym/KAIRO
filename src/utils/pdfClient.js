export const CLIENT_MAX_PDF_BYTES = 3_500_000; // Matches server / Vercel ceiling
export const CLIENT_MAX_PDF_PAGES = 5;

function readFileAsArrayBuffer(file) {
  if (typeof file?.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read selected PDF file.'));
    reader.readAsArrayBuffer(file);
  });
}

export async function inspectPdfFile(file, { maxBytes = CLIENT_MAX_PDF_BYTES } = {}) {
  if (!file) return { valid: false, error: 'No file selected.' };
  const name = String(file.name || 'document.pdf');
  const isPdfExt = /\.pdf$/i.test(name) || file.type === 'application/pdf';
  if (!isPdfExt) {
    return { valid: false, error: 'Only PDF documents (.pdf) are supported.' };
  }

  const buffer = await readFileAsArrayBuffer(file);
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8) {
    return { valid: false, error: 'Selected PDF file appears empty.' };
  }

  const headerText = String.fromCharCode(...bytes.slice(0, 16));
  if (!headerText.includes('%PDF-')) {
    return { valid: false, error: 'Invalid PDF signature: file is not a valid PDF.' };
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const pageCount = pdfDoc.getPageCount();
    if (pageCount <= 0) {
      return { valid: false, error: 'PDF contains no readable pages.' };
    }

    const oversizedDirect = bytes.length > maxBytes;
    const needsPageSelection = pageCount > CLIENT_MAX_PDF_PAGES || oversizedDirect;

    return {
      valid: true,
      filename: name,
      sizeBytes: bytes.length,
      pageCount,
      needsPageSelection,
      oversizedDirect,
      defaultStartPage: 1,
      defaultEndPage: Math.min(pageCount, CLIENT_MAX_PDF_PAGES),
    };
  } catch (err) {
    return {
      valid: false,
      error: /encrypted/i.test(err?.message || '')
        ? 'Encrypted/password-protected PDFs are not supported yet.'
        : 'Unable to parse PDF structure. Check that the file is not corrupted.',
    };
  }
}

/**
 * Physically extracts ONLY [startPage..endPage] (1-indexed inclusive, max 5 pages)
 * using `pdf-lib` so oversized multi-page PDFs never upload unneeded pages.
 */
export async function extractPdfPageRange(
  file,
  startPage = 1,
  endPage = CLIENT_MAX_PDF_PAGES,
  { maxPages = CLIENT_MAX_PDF_PAGES, maxBytes = CLIENT_MAX_PDF_BYTES } = {}
) {
  const s = Math.max(1, Math.trunc(Number(startPage) || 1));
  const e = Math.max(s, Math.trunc(Number(endPage) || s));
  const selectedCount = e - s + 1;
  if (selectedCount > maxPages) {
    throw new Error(`Please select at most ${maxPages} pages per extraction (selected ${selectedCount}).`);
  }

  const buffer = await readFileAsArrayBuffer(file);
  const srcBytes = new Uint8Array(buffer);
  const { PDFDocument } = await import('pdf-lib');
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: false });
  const totalPages = srcDoc.getPageCount();

  if (e > totalPages) {
    throw new Error(`Page range ${s}-${e} exceeds document length (${totalPages} pages).`);
  }

  // If the full document already fits within page & size limits, send as-is cleanly
  if (s === 1 && e === totalPages && srcBytes.length <= maxBytes) {
    return {
      blob: new Blob([srcBytes], { type: 'application/pdf' }),
      sizeBytes: srcBytes.length,
      processedPages: totalPages,
      originalPageCount: totalPages,
      selectedPagesLabel: totalPages === 1 ? '1' : `1-${totalPages}`,
    };
  }

  const outDoc = await PDFDocument.create();
  const indices = Array.from({ length: selectedCount }, (_, idx) => s - 1 + idx);
  const copied = await outDoc.copyPages(srcDoc, indices);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  const slicedBytes = await outDoc.save();

  if (slicedBytes.length > maxBytes) {
    throw new Error(
      `Selected ${selectedCount}-page PDF slice is ${(slicedBytes.length / (1024 * 1024)).toFixed(2)} MB, exceeding the ${(maxBytes / (1024 * 1024)).toFixed(1)} MB limit. Try fewer pages.`
    );
  }

  return {
    blob: new Blob([slicedBytes], { type: 'application/pdf' }),
    sizeBytes: slicedBytes.length,
    processedPages: selectedCount,
    originalPageCount: totalPages,
    selectedPagesLabel: s === e ? `${s}` : `${s}-${e}`,
  };
}

export function formatBytesCompact(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}
