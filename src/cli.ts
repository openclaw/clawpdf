#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { defaultMaxPages } from "./constants.js";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import {
  type ExtractMode,
  type ExtractOptions,
  type ExtractResult,
  type InlineImageMode,
  type OpenPdfOptions,
  type RenderOptions,
  PdfBudgetError,
  PdfFormatError,
  PdfPasswordError,
  createEngine,
  extractPdf,
  releaseExtractEngine,
  renderInlineImages,
} from "./index.js";

type Command = "extract" | "render";

type ParsedArgs = {
  command: Command;
  input?: string;
  output?: string;
  outputDir?: string;
  json: boolean;
  plain: boolean;
  quiet: boolean;
  verbose: boolean;
  help: boolean;
  version: boolean;
  passwordFile?: string;
  open: OpenPdfOptions;
  extract: ExtractOptions;
  image: NonNullable<ExtractOptions["image"]>;
  page?: number;
  inline?: InlineImageMode;
};

const maxExplicitPageList = 100_000;

class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
    this.name = "CliError";
  }
}

const helpText = `Usage:
  clawpdf [flags] <file|->
  clawpdf extract [flags] <file|->
  clawpdf render [flags] <file|-> --page <n>

Examples:
  clawpdf report.pdf
  cat report.pdf | clawpdf -
  clawpdf report.pdf --json
  clawpdf extract report.pdf --mode both --pages 1,3-5 --json
  clawpdf render report.pdf --page 1 > page.png
  clawpdf render report.pdf --page 1 -o page.png

Global flags:
  -h, --help                 Show help
  --version                  Print version
  -q, --quiet                Suppress non-error diagnostics
  -v, --verbose              Print verbose diagnostics to stderr
  --no-color                 Disable color output
  --no-input                 Never prompt for input
  --fetch-max-bytes <n>      HTTP(S) body limit in bytes (default: 0, unlimited)
  --password <value>         PDF password
  --password-file <path>     Read PDF password from file
  --inline <mode>            Render result images inline: auto, kitty, iterm, none
  --dpi <n>                  Render DPI
  --scale <n>                Render scale
  --max-pixels <n>           Image pixel budget
  --forms, --no-forms        Enable or disable form rendering

Extraction flags:
  --json                     Print structured JSON
  --plain                    Print plain text output
  --mode <mode>              auto, text, images, or both (default: text)
  --pages <list>             Page list, e.g. 1,3-5
  --max-pages <n>            Maximum pages to process (default: 20)
  --max-text-chars <n>       Maximum text characters
  --min-text-chars <n>       Minimum text before auto image fallback
  --max-dimension <n>        Maximum fallback image width or height
  --output-dir <dir>         Write extracted PNG images to directory

Render flags:
  --page <n>                 One-based page number
  -o, --output <file>        Write PNG to file instead of stdout
`;

export async function main(argv = process.argv.slice(2)): Promise<number> {
  try {
    const parsed = parseArgs(argv);
    if (parsed.help) {
      process.stdout.write(helpText);
      return 0;
    }
    if (parsed.version) {
      process.stdout.write(`${await readPackageVersion()}\n`);
      return 0;
    }

    const input = await readInput(parsed);
    if (parsed.passwordFile !== undefined) {
      parsed.open.password = (await readFile(parsed.passwordFile, "utf8")).replace(/\r?\n$/, "");
    }
    if (parsed.command === "render") {
      await runRender(input, parsed);
    } else {
      await runExtract(input, parsed);
    }
    return 0;
  } catch (error) {
    const exitCode = errorExitCode(error);
    process.stderr.write(`${errorMessage(error)}\n`);
    return exitCode;
  } finally {
    await releaseExtractEngine();
  }
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    command: "extract",
    open: {},
    extract: {},
    image: {},
    json: false,
    plain: false,
    quiet: false,
    verbose: false,
    help: false,
    version: false,
  };
  const args = [...argv];
  let pagesValue: string | undefined;
  const first = args[0];
  if (first === "help") {
    parsed.help = true;
    return parsed;
  }
  if (first === "extract" || first === "render") {
    parsed.command = first;
    args.shift();
  }

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    switch (arg) {
      case "-h":
      case "--help":
        parsed.help = true;
        break;
      case "--version":
        parsed.version = true;
        break;
      case "--json":
        parsed.json = true;
        break;
      case "--plain":
        parsed.plain = true;
        break;
      case "-q":
      case "--quiet":
        parsed.quiet = true;
        break;
      case "-v":
      case "--verbose":
        parsed.verbose = true;
        break;
      case "--no-input":
      case "--no-color":
        break;
      case "--password":
        parsed.open.password = nextValue(args, ++index, arg);
        break;
      case "--password-file":
        parsed.passwordFile = nextValue(args, ++index, arg);
        break;
      case "--fetch-max-bytes": {
        const value = Number(nextValue(args, ++index, arg));
        if (!Number.isSafeInteger(value) || value < 0) {
          throw new CliError("fetch-max-bytes must be a non-negative safe integer", 2);
        }
        parsed.open.fetchMaxBytes = value;
        break;
      }
      case "--mode":
        parsed.extract.mode = parseMode(nextValue(args, ++index, arg));
        break;
      case "--pages":
        pagesValue = nextValue(args, ++index, arg);
        break;
      case "--page":
        parsed.page = parsePositiveInteger("page", nextValue(args, ++index, arg));
        break;
      case "--max-pages":
        parsed.extract.maxPages = parsePositiveInteger("max-pages", nextValue(args, ++index, arg));
        break;
      case "--max-text-chars":
        parsed.extract.maxTextChars = parsePositiveInteger("max-text-chars", nextValue(args, ++index, arg));
        break;
      case "--min-text-chars":
        parsed.extract.minTextChars = parsePositiveInteger("min-text-chars", nextValue(args, ++index, arg));
        break;
      case "--dpi":
        parsed.image.dpi = parsePositiveNumber("dpi", nextValue(args, ++index, arg));
        break;
      case "--scale":
        parsed.image.scale = parsePositiveNumber("scale", nextValue(args, ++index, arg));
        break;
      case "--max-pixels":
        parsed.image.maxPixels = parsePositiveInteger("max-pixels", nextValue(args, ++index, arg));
        break;
      case "--max-dimension":
        parsed.image.maxDimension = parsePositiveInteger("max-dimension", nextValue(args, ++index, arg));
        break;
      case "--forms":
        parsed.image.forms = true;
        break;
      case "--no-forms":
        parsed.image.forms = false;
        break;
      case "--inline":
        parsed.inline = parseInlineMode(nextValue(args, ++index, arg));
        break;
      case "-o":
      case "--output":
        parsed.output = nextValue(args, ++index, arg);
        break;
      case "--output-dir":
      case "--outdir":
        parsed.outputDir = nextValue(args, ++index, arg);
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") {
          throw new CliError(`Unknown flag: ${arg}`, 2);
        }
        if (!arg.trim()) {
          throw new CliError("Input must not be blank. Pass - for stdin.", 2);
        }
        if (parsed.input !== undefined) {
          throw new CliError(`Unexpected extra argument: ${arg}`, 2);
        }
        parsed.input = arg;
        break;
    }
  }

  if (parsed.help || parsed.version) {
    return parsed;
  }
  if (parsed.command === "extract" && parsed.page !== undefined) {
    throw new CliError("Use --pages for extraction. --page applies to render.", 2);
  }
  if (parsed.command === "render" && pagesValue !== undefined) {
    throw new CliError("Use --page for rendering. --pages applies to extract.", 2);
  }
  if (parsed.command === "extract" && parsed.output !== undefined) {
    throw new CliError("Use shell redirection to save extracted text or JSON. --output applies to render.", 2);
  }
  if (parsed.command === "render" && parsed.outputDir !== undefined) {
    throw new CliError("Use --output <file> to save a rendered page. --output-dir applies to extract.", 2);
  }
  if (parsed.json && parsed.plain) {
    throw new CliError("Use at most one of --json or --plain", 2);
  }
  if (parsed.command === "render" && (parsed.json || parsed.plain)) {
    throw new CliError("render outputs PNG images. Use extract for --json or --plain", 2);
  }
  if (parsed.json && parsed.inline && parsed.inline !== "none") {
    throw new CliError("--inline is not supported with --json output", 2);
  }
  if (parsed.quiet && parsed.verbose) {
    throw new CliError("Use at most one of --quiet or --verbose", 2);
  }
  if (parsed.command === "render" && Object.keys(parsed.extract).length > 0) {
    throw new CliError("--mode, --max-pages, --max-text-chars and --min-text-chars only apply to extract.", 2);
  }
  if (parsed.command === "render" && parsed.page === undefined) {
    throw new CliError("render requires --page <n>", 2);
  }
  if (parsed.extract.maxPages !== undefined && parsed.extract.maxPages > maxExplicitPageList) {
    throw new CliError(`--max-pages cannot exceed ${maxExplicitPageList}`, 2);
  }
  if (parsed.image.dpi !== undefined && parsed.image.scale !== undefined) {
    throw new CliError("Use at most one of --dpi or --scale", 2);
  }
  if (parsed.open.password !== undefined && parsed.passwordFile !== undefined) {
    throw new CliError("Use at most one of --password or --password-file", 2);
  }
  if (pagesValue !== undefined) {
    parsed.extract.pages = parsePages(pagesValue, parsed.extract.maxPages ?? defaultMaxPages);
  }
  if (parsed.command === "render" && parsed.image.maxDimension !== undefined) {
    throw new CliError("--max-dimension is only supported for extraction image fallback", 2);
  }
  return parsed;
}

function nextValue(args: string[], index: number, flag: string): string {
  const value = args[index];
  if (!value?.trim() || (value.startsWith("-") && value !== "-")) {
    throw new CliError(`${flag} requires a nonblank value`, 2);
  }
  return value;
}

function parseMode(value: string): ExtractMode {
  if (value === "auto" || value === "text" || value === "images" || value === "both") {
    return value;
  }
  throw new CliError(`Unsupported mode: ${value}`, 2);
}

function parseInlineMode(value: string): InlineImageMode {
  if (value === "none" || value === "auto" || value === "kitty" || value === "iterm") {
    return value;
  }
  throw new CliError(`Unsupported inline mode: ${value}`, 2);
}

function parsePages(value: string, limit: number): number[] {
  const pages = new Set<number>();
  for (const part of value.split(",")) {
    if (pages.size >= limit) {
      break;
    }
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const range = /^(\d+)-(\d+)$/.exec(trimmed);
    if (range) {
      const start = parsePositiveInteger("pages", range[1] ?? "");
      const end = parsePositiveInteger("pages", range[2] ?? "");
      if (end < start) {
        throw new CliError(`Invalid page range: ${trimmed}`, 2);
      }
      for (let page = start; page <= end && pages.size < limit; page += 1) {
        pages.add(page);
      }
      continue;
    }
    pages.add(parsePositiveInteger("pages", trimmed));
  }
  if (!pages.size) {
    throw new CliError("--pages requires at least one page", 2);
  }
  return [...pages];
}

function parsePositiveInteger(name: string, value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new CliError(`${name} must be a positive safe integer`, 2);
  }
  return parsed;
}

function parsePositiveNumber(name: string, value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new CliError(`${name} must be a positive number`, 2);
  }
  return parsed;
}

async function readInput(parsed: ParsedArgs): Promise<string | Uint8Array> {
  if (parsed.input !== undefined && parsed.input !== "-") {
    return parsed.input;
  }
  if (process.stdin.isTTY) {
    throw new CliError("Missing input file. Pass <file>, -, or pipe PDF bytes on stdin.", 2);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function runExtract(input: string | Uint8Array, parsed: ParsedArgs): Promise<void> {
  const result = await extractPdf(input, { mode: "text", ...parsed.open, ...parsed.extract, image: parsed.image });
  if (parsed.outputDir) {
    await writeImages(parsed.outputDir, result);
  }
  if (parsed.inline && parsed.inline !== "none" && result.images.length > 0) {
    const hint = parsed.outputDir ? `Images saved to ${parsed.outputDir}. ` : "";
    writeInlinePages(parsed.inline, result.images, hint, parsed.quiet);
  }
  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(jsonResult(result), null, 2)}\n`);
    return;
  }
  process.stdout.write(result.text);
  if (result.text && !result.text.endsWith("\n")) {
    process.stdout.write("\n");
  }
}

async function writeImages(outputDir: string, result: ExtractResult): Promise<void> {
  await mkdir(outputDir, { recursive: true });
  await Promise.all(
    result.images.map((image) => writeFile(join(outputDir, `page-${image.page}.png`), image.bytes)),
  );
}

function jsonResult(result: ExtractResult): object {
  return {
    text: result.text,
    pagesProcessed: result.pagesProcessed,
    truncated: result.truncated,
    images: result.images.map((image) => ({
      page: image.page,
      width: image.width,
      height: image.height,
      mimeType: image.mimeType,
      base64: Buffer.from(image.bytes).toString("base64"),
    })),
  };
}

function writeInlinePages(
  mode: InlineImageMode,
  pages: readonly { page: number; bytes: Uint8Array }[],
  savedHint: string,
  quiet: boolean,
): void {
  const { rendered } = renderInlineImages({
    mode,
    env: process.env,
    stdout: process.stdout,
    images: pages.map(({ page, bytes }) => ({
      data: bytes,
      name: `page-${page}.png`,
      label: `Page ${page}`,
    })),
  });
  if (rendered === 0 && !quiet) {
    process.stderr.write(`${savedHint}Inline images unavailable for this terminal.\n`);
  }
}

async function runRender(input: string | Uint8Array, parsed: ParsedArgs): Promise<void> {
  const { maxPixels, dpi, scale, forms } = parsed.image;
  const engine = await createEngine(maxPixels === undefined ? {} : { maxRenderPixels: maxPixels });
  try {
    const pdf = await engine.open(input, parsed.open);
    const renderOptions: RenderOptions = {};
    if (dpi !== undefined) renderOptions.dpi = dpi;
    if (scale !== undefined) renderOptions.scale = scale;
    if (forms !== undefined) renderOptions.forms = forms;
    const page = parsed.page ?? 1;
    const png = await pdf.page(page).png(renderOptions);
    if (parsed.output) {
      await writeFile(parsed.output, png);
    }
    if (parsed.inline && parsed.inline !== "none") {
      const hint = parsed.output ? `Image saved to ${parsed.output}. ` : "";
      writeInlinePages(parsed.inline, [{ page, bytes: png }], hint, parsed.quiet);
      return;
    }
    if (!parsed.output) {
      process.stdout.write(png);
    }
  } finally {
    await engine.destroy();
  }
}

async function readPackageVersion(): Promise<string> {
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  return packageJson.version ?? "0.0.0";
}

function errorExitCode(error: unknown): number {
  if (error instanceof CliError) return error.exitCode;
  if (error instanceof PdfPasswordError) return 4;
  if (error instanceof PdfBudgetError) return 5;
  if (error instanceof PdfFormatError) return 3;
  return 1;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function isCliEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(import.meta.filename) === realpathSync(process.argv[1]);
  } catch {
    return import.meta.filename === process.argv[1];
  }
}

if (isCliEntrypoint()) {
  main().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
