import type { createEngineImpl, EngineOptions, OpenPdfOptions, PdfDocument, PdfEngine } from "./engine.js";
import type { ExtractOptions, ExtractResult } from "./extract.js";
import type { PdfInput } from "./input.js";

export function createPdfApi(makeEngine: typeof createEngineImpl) {
  let sharedEngine: Promise<PdfEngine> | undefined;
  let sharedInFlight = 0;
  let sharedReleaseRequested = false;

  async function createEngine(options: EngineOptions = {}): Promise<PdfEngine> {
    return makeEngine(options);
  }

  async function openPdf(
    input: PdfInput,
    options: OpenPdfOptions = {},
  ): Promise<PdfDocument> {
    const engine = await makeEngine();
    try {
      return await engine.openPrivate(input, options);
    } catch (error) {
      await engine.destroy();
      throw error;
    }
  }

  async function extractPdf(input: PdfInput, options: ExtractOptions = {}): Promise<ExtractResult> {
    if (options.engine) {
      const { engine, ...rest } = options;
      return engine.extract(input, rest);
    }

    sharedInFlight += 1;
    try {
      const engine = await getSharedEngine();
      return await engine.extract(input, options);
    } finally {
      sharedInFlight -= 1;
      if (sharedReleaseRequested && sharedInFlight === 0) {
        await disposeSharedEngine();
      }
    }
  }

  async function releaseExtractEngine(): Promise<void> {
    sharedReleaseRequested = true;
    if (sharedInFlight === 0) {
      await disposeSharedEngine();
    }
  }

  async function getSharedEngine(): Promise<PdfEngine> {
    if (!sharedEngine) {
      sharedReleaseRequested = false;
      const nextEngine: Promise<PdfEngine> = createEngine().catch((error: unknown) => {
        if (sharedEngine === nextEngine) {
          sharedEngine = undefined;
        }
        throw error;
      });
      sharedEngine = nextEngine;
    }
    return sharedEngine;
  }

  async function disposeSharedEngine(): Promise<void> {
    const engine = sharedEngine;
    sharedEngine = undefined;
    sharedReleaseRequested = false;
    if (engine) {
      await (await engine).destroy();
    }
  }

  return { createEngine, openPdf, extractPdf, releaseExtractEngine };
}
