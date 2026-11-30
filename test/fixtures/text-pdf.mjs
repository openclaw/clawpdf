/**
 * @param {string | string[]} text
 * @param {{ width?: number, height?: number, rotate?: 0 | 90 | 180 | 270, date?: string, modificationDate?: string, paddingBytes?: number }} [options]
 */
export function makeTextPdf(text, options = {}) {
  const pages = Array.isArray(text) ? text : [text];
  const width = options.width ?? 612;
  const height = options.height ?? 792;
  const pageObjects = [];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let nextObject = 4;
  for (const pageText of pages) {
    const escaped = pageText.replace(/[()\\]/g, (char) => `\\${char}`);
    const pageObject = nextObject;
    const contentObject = nextObject + 1;
    nextObject += 2;
    pageObjects.push(pageObject);
    const rotation = options.rotate === undefined ? "" : ` /Rotate ${options.rotate}`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}]${rotation} /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObject} 0 R >>`,
      stream(pageText ? `BT /F1 24 Tf 72 ${Math.max(1, height - 72)} Td (${escaped}) Tj ET` : ""),
    );
  }
  objects.splice(1, 0, `<< /Type /Pages /Kids [${pageObjects.map((object) => `${object} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  if (options.paddingBytes) {
    // An unused stream enlarges the download without adding work to page rendering.
    objects.push(stream(" ".repeat(options.paddingBytes)));
  }
  if (options.date !== undefined) {
    const escapeDate = (value) => value.replace(/[()\\]/g, (char) => `\\${char}`);
    objects.push(`<< /CreationDate (${escapeDate(options.date)}) /ModDate (${escapeDate(options.modificationDate ?? options.date)}) >>`);
  }
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  const info = options.date === undefined ? "" : ` /Info ${objects.length} 0 R`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${info} >>\n`;
  body += `startxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

function stream(content) {
  return `<< /Length ${Buffer.byteLength(content, "utf8")} >>\nstream\n${content}\nendstream`;
}
