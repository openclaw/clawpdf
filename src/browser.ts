import { createPdfApi } from "./api.js";
import { createEngineImpl } from "./engine.js";

export * from "./index.js";

const wasmUrl = new URL("./vendor/pdfium.esm.wasm", import.meta.url).href;
export const { createEngine, openPdf, extractPdf, releaseExtractEngine } = createPdfApi(
  (options) => createEngineImpl({ wasmUrl, ...options }),
);
