import { createEngineImpl } from "./engine.js";
import { createPdfApi } from "./api.js";
import { encodePngRgba, encodePngRgbaCompressed } from "./png.js";

export { PDFIUM_RELEASE, PDFIUM_WASM_SHA256 } from "./constants.js";
export {
  PdfBudgetError,
  PdfDestroyedError,
  PdfError,
  PdfFormatError,
  PdfPageRangeError,
  PdfPasswordError,
  PdfSecurityError,
} from "./errors.js";
export type { EngineOptions, OpenPdfOptions, PdfDocument, PdfEngine } from "./engine.js";
export type { ExtractMode, ExtractOptions, ExtractResult, PdfImage } from "./extract.js";
export type { PdfInput } from "./input.js";
export type { PdfMetadata } from "./document.js";
export type { PdfPage } from "./page.js";
export type { RenderOptions } from "./render.js";
export type { InlineImageMode, InlineImageProtocol, InlineImage } from "./inline.js";
export { renderInlineImages, resolveInlineImageProtocol } from "./inline.js";

export type EncodePngOptions = {
  width: number;
  height: number;
  compress?: boolean;
};

export const { createEngine, openPdf, extractPdf, releaseExtractEngine } = createPdfApi(createEngineImpl);

export function encodePng(
  rgba: Uint8Array,
  options: EncodePngOptions & { compress: false },
): Uint8Array;
export function encodePng(
  rgba: Uint8Array,
  options: EncodePngOptions & { compress?: true },
): Promise<Uint8Array>;
export function encodePng(
  rgba: Uint8Array,
  options: EncodePngOptions,
): Promise<Uint8Array> | Uint8Array;
export function encodePng(
  rgba: Uint8Array,
  options: EncodePngOptions,
): Promise<Uint8Array> | Uint8Array {
  if (options.compress === false) {
    return encodePngRgba(options.width, options.height, rgba);
  }
  return encodePngRgbaCompressed(options.width, options.height, rgba);
}
