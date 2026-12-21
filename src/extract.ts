import { defaultMaxTextChars } from "./constants.js";
import { type DocumentImpl } from "./document.js";
import { type PdfEngine } from "./engine.js";
import { type PdfInputOptions } from "./input.js";
import { PdfFormatError } from "./errors.js";
import { planImageRender, positiveInteger, renderScale } from "./render.js";

export type ExtractMode = "auto" | "text" | "images" | "both";

export type ExtractOptions = PdfInputOptions & {
  mode?: ExtractMode;
  password?: string;
  pages?: number[];
  maxPages?: number;
  minTextChars?: number;
  maxTextChars?: number;
  engine?: PdfEngine;
  image?: {
    dpi?: number;
    scale?: number;
    maxPixels?: number;
    maxDimension?: number;
    forms?: boolean;
    format?: "png";
  };
};

export type ExtractResult = {
  text: string;
  images: PdfImage[];
  pagesProcessed: number[];
  truncated: {
    text: boolean;
    images: boolean;
  };
};

export type PdfImage = {
  page: number;
  width: number;
  height: number;
  bytes: Uint8Array;
  mimeType: "image/png";
};

const defaultMinTextChars = 200;
const defaultImageMaxPixels = 4_000_000;
const defaultImageMaxDimension = 10_000;

export async function extractDocument(document: DocumentImpl, options: ExtractOptions = {}): Promise<ExtractResult> {
  const mode = options.mode ?? "auto";
  if (!["auto", "text", "images", "both"].includes(mode)) {
    throw new PdfFormatError(`Unsupported extraction mode: ${String(mode)}`);
  }
  const pages = document.effectivePageNumbers(options);
  const extracted = mode === "images"
    ? { text: "", pagesProcessed: [], truncated: false }
    : document.extractText(pages, positiveInteger("maxTextChars", options.maxTextChars ?? defaultMaxTextChars));

  const shouldRenderImages = mode === "images"
    || mode === "both"
    || (mode === "auto" && extracted.text.trim().length < positiveInteger("minTextChars", options.minTextChars ?? defaultMinTextChars));

  const rendered = shouldRenderImages ? await renderImages(document, pages, options.image ?? {}) : { images: [], truncated: false };
  const imagePages = rendered.images.map((image) => image.page);
  const pagesProcessed = [...new Set([...extracted.pagesProcessed, ...imagePages])];
  return {
    text: extracted.text,
    images: rendered.images,
    pagesProcessed,
    truncated: {
      text: extracted.truncated,
      images: rendered.truncated,
    },
  };
}

async function renderImages(
  document: DocumentImpl,
  pages: number[],
  image: NonNullable<ExtractOptions["image"]>,
): Promise<{ images: PdfImage[]; truncated: boolean }> {
  const maxPixels = positiveInteger("maxPixels", image.maxPixels ?? defaultImageMaxPixels);
  const maxDimension = positiveInteger("maxDimension", image.maxDimension ?? defaultImageMaxDimension);
  if (image.format !== undefined && image.format !== "png") {
    throw new PdfFormatError(`Unsupported image format: ${String(image.format)}`);
  }
  if (image.dpi !== undefined && image.scale !== undefined) {
    throw new PdfFormatError("image sizing expects at most one of dpi or scale");
  }
  const requestedScale = renderScale(image);
  const images: PdfImage[] = [];
  let remainingPixels = maxPixels;
  let truncated = false;

  for (const pageNumber of pages) {
    const page = document.page(pageNumber);
    const plan = planImageRender(page.width, page.height, requestedScale, remainingPixels, maxDimension);
    if (!plan) return { images, truncated: true };
    truncated ||= plan.capped;
    const bytes = await page.png({
      scale: plan.scale,
      forms: image.forms ?? true,
    });
    images.push({
      page: pageNumber,
      width: plan.width,
      height: plan.height,
      bytes,
      mimeType: "image/png",
    });
    remainingPixels -= plan.width * plan.height;
  }

  return { images, truncated };
}
