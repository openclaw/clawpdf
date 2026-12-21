import { pngSize } from "./png.js";

export type InlineImageMode = "none" | "auto" | "kitty" | "iterm";
export type InlineImageProtocol = "none" | "kitty" | "iterm";

export type InlineImage = {
  data: Uint8Array;
  name: string;
  label?: string;
};

type Writable = {
  write(chunk: string | Uint8Array): unknown;
  isTTY?: boolean;
  columns?: number;
};

type TerminalOptions = {
  mode: InlineImageMode;
  env: Record<string, string | undefined>;
  stdout: Writable;
};

export function resolveInlineImageProtocol({ mode, env, stdout }: TerminalOptions): InlineImageProtocol {
  if (mode === "none") return "none";
  if (!stdout.isTTY) return "none";
  if (mode === "kitty" || mode === "iterm") return mode;

  const termProgram = (env.TERM_PROGRAM ?? "").toLowerCase();
  const term = (env.TERM ?? "").toLowerCase();
  const isWezTerm = termProgram.includes("wezterm") || Boolean(env.WEZTERM_EXECUTABLE);
  if (
    env.KITTY_WINDOW_ID ||
    term.includes("xterm-kitty") ||
    isWezTerm ||
    termProgram.includes("ghostty") ||
    termProgram.includes("konsole") ||
    env.KONSOLE_VERSION
  ) {
    return isWezTerm ? "iterm" : "kitty";
  }
  if (termProgram.includes("iterm") || env.ITERM_SESSION_ID) {
    return "iterm";
  }
  return "none";
}

export function renderInlineImages({
  images,
  mode,
  env,
  stdout,
}: TerminalOptions & { images: InlineImage[] }): { rendered: number; protocol: InlineImageProtocol } {
  const protocol = resolveInlineImageProtocol({ mode, env, stdout });
  if (protocol === "none") {
    return { rendered: 0, protocol };
  }

  let rendered = 0;
  for (const image of images) {
    if (image.label) {
      const label = safeTerminalText(image.label);
      if (label) {
        stdout.write(`${label}\n`);
      }
    }
    const { cols, rows } = inlineCellSize(pngSize(image.data), terminalWidth(stdout, env));
    if (protocol === "kitty") {
      writeKittyImage({ stdout, data: image.data, cols, rows, id: rendered + 1 });
    } else {
      writeItermImage({ stdout, data: image.data, cols, rows, name: image.name });
    }
    stdout.write("\n".repeat(rows + 1));
    rendered += 1;
  }
  return { rendered, protocol };
}

function safeTerminalText(value: string): string {
  return value
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, "");
}

function inlineCellSize(size: ReturnType<typeof pngSize>, termCols: number) {
  const maxCols = clampInt(24, 64, Math.floor(termCols * 0.75));
  const preferredCols = Math.floor(termCols * 0.6);
  const cols = clampInt(16, maxCols, preferredCols);
  if (!size) {
    return { cols, rows: 10 };
  }
  const rows = clampInt(4, 24, Math.round(cols * 0.5 * (size.height / size.width)));
  return { cols, rows };
}

function terminalWidth(stdout: Writable, env: Record<string, string | undefined>): number {
  if (typeof stdout.columns === "number" && Number.isFinite(stdout.columns) && stdout.columns > 0) {
    return Math.floor(stdout.columns);
  }
  const columns = env.COLUMNS ? Number(env.COLUMNS) : NaN;
  return Number.isFinite(columns) && columns > 0 ? Math.floor(columns) : 80;
}

function clampInt(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

function writeKittyImage({
  stdout,
  data,
  cols,
  rows,
  id,
}: {
  stdout: Writable;
  data: Uint8Array;
  cols: number;
  rows: number;
  id: number;
}): void {
  const encoded = Buffer.from(data).toString("base64");
  const chunkSize = 4096;
  for (let offset = 0; offset < encoded.length; offset += chunkSize) {
    const chunk = encoded.slice(offset, offset + chunkSize);
    const more = offset + chunkSize < encoded.length ? 1 : 0;
    const params = offset === 0
      ? `a=T,f=100,i=${id},m=${more},q=2,c=${cols},r=${rows},C=1`
      : `m=${more}`;
    stdout.write(`\u001b_G${params};${chunk}\u001b\\`);
  }
}

function writeItermImage({
  stdout,
  data,
  cols,
  rows,
  name,
}: {
  stdout: Writable;
  data: Uint8Array;
  cols: number;
  rows: number;
  name: string;
}): void {
  const encodedName = Buffer.from(name).toString("base64");
  const encodedData = Buffer.from(data).toString("base64");
  const args = [
    `name=${encodedName}`,
    `size=${data.byteLength}`,
    "inline=1",
    "preserveAspectRatio=1",
    `width=${cols}`,
    `height=${rows}`,
  ].join(";");
  stdout.write(`\u001b]1337;File=${args}:${encodedData}\u001b\\`);
}
