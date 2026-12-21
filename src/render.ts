import { PdfBudgetError, PdfError } from "./errors.js";

export type RenderOptions = (
  | { dpi?: number; scale?: never; width?: never; height?: never }
  | { dpi?: never; scale?: number; width?: never; height?: never }
  | { dpi?: never; scale?: never; width?: number; height?: never }
  | { dpi?: never; scale?: never; width?: never; height?: number }
) & {
  background?: "white" | "transparent";
  forms?: boolean;
  rotate?: 0 | 90 | 180 | 270;
};

type ResolvedRenderSize = {
  width: number;
  height: number;
  rotate: 0 | 1 | 2 | 3;
};

export function resolveRenderSize(
  pageWidth: number,
  pageHeight: number,
  options: RenderOptions = {},
  maxRenderPixels: number,
): ResolvedRenderSize {
  const sizeKeys = (["dpi", "scale", "width", "height"] as const).filter((key) => options[key] !== undefined);
  if (sizeKeys.length > 1) {
    throw new PdfError("size_conflict", `render() expects at most one of dpi, scale, width, height; got ${sizeKeys.join(", ")}`);
  }

  const rotate = (((options.rotate ?? 0) % 360) / 90) as 0 | 1 | 2 | 3;
  const rotated = rotate % 2 === 1;
  const baseWidth = rotated ? pageHeight : pageWidth;
  const baseHeight = rotated ? pageWidth : pageHeight;
  let width: number;
  let height: number;

  if (options.width !== undefined) {
    width = positiveInteger("width", options.width);
    const scale = width / positiveFiniteNumber("page width", baseWidth);
    height = requestedPixelSize(baseHeight, scale);
  } else if (options.height !== undefined) {
    height = positiveInteger("height", options.height);
    const scale = height / positiveFiniteNumber("page height", baseHeight);
    width = requestedPixelSize(baseWidth, scale);
  } else {
    const scale = renderScale(options);
    width = requestedPixelSize(baseWidth, scale);
    height = requestedPixelSize(baseHeight, scale);
  }

  const pixels = width * height;
  if (!Number.isSafeInteger(pixels) || pixels > maxRenderPixels) {
    throw new PdfBudgetError("renderPixels", pixels, `Rendered page has ${pixels} pixels; limit is ${maxRenderPixels}`);
  }

  return { width, height, rotate };
}

export function renderScale({ scale, dpi }: { scale?: number; dpi?: number }): number {
  return scale !== undefined
    ? positiveFiniteNumber("scale", scale)
    : positiveFiniteNumber("dpi", dpi ?? 96) / 72;
}

export function planImageRender(
  pageWidth: number,
  pageHeight: number,
  requestedScale: number,
  remainingPixels: number,
  maxDimension: number,
): { scale: number; width: number; height: number; capped: boolean } | null {
  if (pageWidth <= 0 || pageHeight <= 0 || remainingPixels <= 0) {
    return null;
  }
  const dimensionLimit = positiveInteger("maxDimension", maxDimension);
  const pixelLimit = positiveInteger("maxPixels", remainingPixels);
  const width = requestedPixelSize(pageWidth, requestedScale);
  const height = requestedPixelSize(pageHeight, requestedScale);
  if (width <= dimensionLimit && height <= dimensionLimit && width * height <= pixelLimit) {
    return { scale: requestedScale, width, height, capped: false };
  }

  const maxScale = Math.min(
    requestedScale,
    Math.sqrt(pixelLimit / (pageWidth * pageHeight)),
    dimensionLimit / pageWidth,
    dimensionLimit / pageHeight,
  );
  if (!Number.isFinite(maxScale) || maxScale <= 0) {
    return null;
  }

  let best: { scale: number; width: number; height: number } | null = null;
  let low = 0;
  let high = maxScale;
  for (let i = 0; i < 32; i += 1) {
    const scale = (low + high) / 2;
    const width = requestedPixelSize(pageWidth, scale);
    const height = requestedPixelSize(pageHeight, scale);
    if (width <= dimensionLimit && height <= dimensionLimit && width * height <= pixelLimit) {
      best = { scale, width, height };
      low = scale;
    } else {
      high = scale;
    }
  }
  return best ? { ...best, capped: true } : null;
}

// 792 * (150 / 72) is 1650 in real math and 1650.0000000000002 in float.
// Ceil of that exact page is one pixel too tall, so snap to the nearest integer before rounding up.
function requestedPixelSize(pageSize: number, scale: number): number {
  const raw = pageSize * scale;
  const nearest = Math.round(raw);
  if (Number.isFinite(raw) && Math.abs(raw - nearest) <= Number.EPSILON * Math.abs(raw) * 2) {
    return Math.max(1, nearest);
  }
  return Math.max(1, Math.ceil(raw));
}

export function positiveInteger(name: string, value: number): number {
  return Math.max(1, Math.floor(positiveFiniteNumber(name, value)));
}

export function nonNegativeInteger(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new PdfError("budget", `${name} must be a finite non-negative number`);
  }
  return Math.floor(value);
}

function positiveFiniteNumber(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new PdfError("budget", `${name} must be a finite positive number`);
  }
  return value;
}
