#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { makeTextPdf } from "../test/fixtures/text-pdf.mjs";
import { passwordProtectedPdf } from "../test/fixtures/password-protected.mjs";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const root = process.cwd();
const temp = mkdtempSync(join(tmpdir(), "clawpdf-package-e2e-"));
const npmCli = findNpmCli();

try {
  runNpm(["pack", "--ignore-scripts", "--pack-destination", temp], { cwd: root, stdio: "pipe" });
  const tarball = readdirSync(temp).find((entry) => entry.endsWith(".tgz"));
  if (!tarball) {
    throw new Error("npm pack did not produce a tarball");
  }

  const appDir = join(temp, "app");
  mkdirSync(appDir);
  runNpm(["install", "--ignore-scripts", "--no-audit", "--no-fund", join(temp, tarball)], {
    cwd: appDir,
    stdio: "pipe",
  });

  const installedPackage = join(appDir, "node_modules", "clawpdf");
  const installedManifest = JSON.parse(readFileSync(join(installedPackage, "package.json"), "utf8"));
  assert(installedManifest.engines?.node === ">=22", "packed package must require Node.js 22 or newer");
  assert(installedManifest.bin?.clawpdf === "dist/cli.js", "packed package must expose the clawpdf CLI");
  assert(
    existsSync(join(installedPackage, "dist", "vendor", "pdfium.esm.d.ts")),
    "packed package is missing the PDFium declaration",
  );

  const installedFiles = readdirSync(join(installedPackage, "dist"), { recursive: true });
  assert(!installedFiles.some((file) => file.endsWith(".map")), "packed package includes source maps");

  const consumerSource = join(appDir, "consumer.ts");
  const consumerConfig = join(appDir, "tsconfig.json");
  writeFileSync(
    consumerSource,
    [
      'import { createEngine, encodePng, openPdf, type EncodePngOptions, type PdfEngine } from "clawpdf";',
      "",
      "export async function loadEngine(): Promise<PdfEngine> {",
      "  return createEngine();",
      "}",
      "",
      "export function encode(rgba: Uint8Array, options: EncodePngOptions) {",
      "  const stored: Uint8Array = encodePng(rgba, { ...options, compress: false });",
      "  const compressed: Promise<Uint8Array> = encodePng(rgba, { width: options.width, height: options.height });",
      "  return { stored, compressed, selected: encodePng(rgba, options) };",
      "}",
      "",
      "export function loadRemote(url: URL, signal: AbortSignal) {",
      "  return openPdf(url, { fetchTimeoutMs: 10_000, fetchMaxBytes: 10_000_000, signal });",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    consumerConfig,
    JSON.stringify(
      {
        compilerOptions: {
          lib: ["ES2022", "DOM", "ESNext.Disposable"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          noEmit: true,
          skipLibCheck: false,
          strict: true,
          target: "ES2022",
        },
        files: ["consumer.ts"],
      },
      null,
      2,
    ),
  );
  execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "--project", consumerConfig], {
    cwd: appDir,
    stdio: "pipe",
  });

  const pdfPath = join(temp, "report.pdf");
  writeFileSync(pdfPath, makeTextPdf("CLI package smoke"));
  const cli = join(installedPackage, "dist", "cli.js");
  const bin = join(appDir, "node_modules", ".bin", process.platform === "win32" ? "clawpdf.cmd" : "clawpdf");
  assert(existsSync(bin), "npm install did not create the clawpdf executable");

  const text = runNpm(["exec", "--offline", "--", "clawpdf", pdfPath], { cwd: appDir, encoding: "utf8" });
  assert(text.includes("CLI package smoke"), "text extraction output did not include PDF text");
  const renderHelp = runCli(cli, ["render", "--help"], { encoding: "utf8" });
  assert(renderHelp.includes("clawpdf render"), "render help did not print command help");
  assert(renderHelp.includes("--fetch-max-bytes"), "help did not document the HTTP body budget");
  await testRemoteInputs(installedPackage, cli);
  assert.throws(
    () => runCli(cli, [pdfPath, "--json", "--inline", "auto"], { encoding: "utf8", stdio: "pipe" }),
    { status: 2 },
    "inline JSON conflict did not fail as invalid usage",
  );

  const json = JSON.parse(runCli(cli, [pdfPath, "--json"], { encoding: "utf8" }));
  assert(json.text.includes("CLI package smoke"), "JSON output did not include PDF text");

  const pageSelection = JSON.parse(runCli(cli, ["-", "--pages", "2,1-1000000000", "--max-pages", "3", "--mode", "text", "--json"], {
    input: makeTextPdf(["First page", "Second page", "Third page"]),
    encoding: "utf8",
  }));
  assert(pageSelection.pagesProcessed.join(",") === "2,1,3", "overlapping ranges consumed the unique page budget");
  assert(pageSelection.text.includes("Third page"), "selected third page text was omitted");
  assert.throws(
    () => runCli(cli, [pdfPath, "--pages", "1-1000000000", "--max-pages", "100001"], { encoding: "utf8", stdio: "pipe" }),
    { status: 2 },
    "oversized page range did not fail as invalid usage",
  );

  const imageJson = JSON.parse(runCli(cli, [pdfPath, "--mode", "images", "--json"], { encoding: "utf8" }));
  assert(imageJson.images[0]?.base64, "JSON image output did not include base64 PNG data");

  const imageDir = join(temp, "images");
  runCli(cli, [pdfPath, "--mode", "images", "--output-dir", imageDir], { encoding: "utf8" });
  assert(readFileSync(join(imageDir, "page-1.png")).subarray(0, 8).equals(pngSignature), "output-dir PNG is invalid");

  const png = runCli(cli, ["render", pdfPath, "--page", "1"]);
  assert(png.subarray(0, 8).equals(pngSignature), "render output is not a PNG");
  const renderedPage = join(temp, "rendered.png");
  assert.equal(runCli(cli, ["render", pdfPath, "--page", "1", "-o", renderedPage]).length, 0);
  assert.deepEqual(readFileSync(renderedPage), png);
  for (const args of [
    [pdfPath, "-o", renderedPage],
    ["extract", pdfPath, "--page", "1"],
    ["render", pdfPath, "--page", "1", "--pages", "2"],
    ["render", pdfPath, "--page", "1", "--max-pages", "2"],
    ["render", pdfPath, "--page", "1", "--mode", "images"],
    ["render", pdfPath, "--page", "1", "--min-text-chars", "1"],
    ["render", pdfPath, "--page", "1", "--max-text-chars", "1"],
    ["extract", ""],
    ["render", "  ", "--page", "1"],
    ["extract", pdfPath, "--fetch-max-bytes", " "],
    ["render", pdfPath, "--page", "1", "--fetch-max-bytes", ""],
    ["extract", pdfPath, "--password-file", " "],
    ["extract", pdfPath, "--password", ""],
    ["extract", pdfPath, "--pages", "", "--pages", "1"],
    ["extract", pdfPath, "--outdir", "  "],
    ["render", pdfPath, "--page", "1", "-o", "  "],
    ["render", pdfPath, "--page", "1", "--outdir", imageDir],
    ["render", pdfPath, "--page", "1", "--output", ""],
    ["extract", pdfPath, "--output-dir", ""],
    ["render", pdfPath, "--page", "1", "--json"],
    ["render", pdfPath, "--page", "1", "--plain"],
    ["render", pdfPath, "--page", "1", "--max-dimension", "32", "--password-file", join(temp, "missing-password")],
  ]) {
    assert.throws(
      () => runCli(cli, args, { input: readFileSync(pdfPath), stdio: "pipe", encoding: "utf8", cwd: temp }),
      { status: 2, stdout: "" },
      `invalid CLI options: ${args.slice(1).join(" ")}`,
    );
  }

  for (const args of [["render", pdfPath, "--page", "1"], [pdfPath, "--mode", "images"]]) {
    const inlineArgs = [cli, ...args, "--inline", "auto"];
    const normal = await promisify(execFile)(process.execPath, inlineArgs);
    assert(normal.stderr.includes("Inline images unavailable"), "missing inline fallback diagnostic");
    const quiet = await promisify(execFile)(process.execPath, [...inlineArgs, "--quiet"]);
    assert(quiet.stderr === "", "--quiet printed an inline fallback diagnostic");
  }

  const passwordPdfPath = join(temp, "secret.pdf");
  writeFileSync(passwordPdfPath, passwordProtectedPdf());
  const secret = runCli(cli, [passwordPdfPath, "--password", "secret"], { encoding: "utf8" });
  assert(secret.includes("Secret ClawPDF"), "password-protected extraction failed");
  const passwordPath = join(temp, "password.txt");
  writeFileSync(passwordPath, "secret\n");
  const secretFromFile = runCli(cli, [passwordPdfPath, "--password-file", passwordPath], { encoding: "utf8" });
  assert(secretFromFile.includes("Secret ClawPDF"), "password-file extraction failed");

  const stdinText = runCli(cli, ["-"], { input: readFileSync(pdfPath), encoding: "utf8" });
  assert(stdinText.includes("CLI package smoke"), "stdin extraction failed");
  await testRemoteFailureCleanup(installedPackage, cli);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

function findNpmCli() {
  let current = dirname(realpathSync(process.execPath));
  while (true) {
    for (const candidate of [
      join(current, "node_modules", "npm", "bin", "npm-cli.js"),
      join(current, "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    ]) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Could not find npm CLI next to ${process.execPath}`);
    }
    current = parent;
  }
}

async function testRemoteFailureCleanup(installedPackage, cli) {
  const { openPdf, PdfFormatError } = await import(pathToFileURL(join(installedPackage, "dist", "index.js")).href);
  const { main } = await import(pathToFileURL(cli).href);
  const closed = new Set();
  const server = createServer((request, response) => {
    response.on("close", () => closed.add(request.url));
    response.writeHead(503, { "Content-Type": "application/pdf" });
    response.write("unread error body");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ["/library", "/cli-extract", "/cli-render"]) {
      if (path === "/library") {
        await assert.rejects(openPdf(`${base}${path}`).then((pdf) => pdf.destroy()),
          (error) => error instanceof PdfFormatError && error.message.includes("503"));
      } else {
        const args = path === "/cli-render" ? ["render", "--page", "1"] : ["extract"];
        assert(await main([...args, `${base}${path}`]) === 3, "CLI HTTP error lost its input-error exit code");
      }
      await waitForClose(closed, path);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testRemoteInputs(installedPackage, cli) {
  const { openPdf, extractPdf, releaseExtractEngine, PdfBudgetError } = await import(
    pathToFileURL(join(installedPackage, "dist", "index.js")).href
  );
  const bytes = makeTextPdf("Remote package smoke");
  const largeBytes = makeTextPdf("Large remote package smoke", { paddingBytes: 100_000_000 });
  assert(largeBytes.length > 100_000_000, "large HTTP fixture must exceed 100 MB");
  const closed = new Set();
  const server = createServer((request, response) => {
    response.on("close", () => closed.add(request.url));
    if (request.url === "/declared" || request.url === "/declared-unsafe") {
      response.writeHead(200, { "Content-Length": request.url === "/declared" ? "100000001" : "9007199254740992" });
      response.flushHeaders();
    } else if (request.url === "/chunked") {
      response.write(bytes);
    } else if (request.url === "/large") {
      response.writeHead(200, { "Content-Length": largeBytes.length });
      response.end(largeBytes);
    } else {
      response.writeHead(200, { "Content-Length": bytes.length });
      response.end(bytes);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const run = async (args) => {
    try {
      const result = await promisify(execFile)(process.execPath, [cli, ...args], { encoding: "buffer", timeout: 10_000 });
      return { ...result, code: 0 };
    } catch (error) {
      if (typeof error.code !== "number") throw error;
      return error;
    }
  };
  try {
    for (const options of [{}, { fetchMaxBytes: 0 }]) {
      const pdf = await openPdf(`${url}/large`, options);
      try {
        assert(pdf.text().includes("Large remote package smoke"), "uncapped library read over 100 MB failed");
      } finally {
        pdf.destroy();
      }
    }
    await assert.rejects(openPdf(`${url}/large`, { fetchMaxBytes: 100_000_000 }).then((pdf) => pdf.destroy()),
      (error) => error instanceof PdfBudgetError && error.limit === "fetchMaxBytes");
    for (const invalid of ["-1", "1.5", "Infinity", "9007199254740992", "nope"]) {
      const result = await run([`${url}/ok`, "--fetch-max-bytes", invalid]);
      assert(result.code === 2, "invalid HTTP budget did not return usage error");
    }
    for (const command of [["extract"], ["render", "--page", "1"]]) {
      const capped = await run([...command, `${url}/ok`, "--fetch-max-bytes", "32"]);
      assert(capped.code === 5 && capped.stderr.includes("fetch budget"), "CLI did not enforce HTTP budget");
      for (const budget of [String(bytes.length), "0"]) {
        const result = await run([...command, `${url}/ok`, "--fetch-max-bytes", budget]);
        assert(result.code === 0, "CLI did not forward the HTTP budget override");
        assert(command[0] === "render"
          ? result.stdout.subarray(0, 8).equals(pngSignature)
          : result.stdout.includes("Remote package smoke"), "remote CLI output was invalid");
      }
      const declaredCap = await run([...command, `${url}/declared`, "--fetch-max-bytes", "100000000"]);
      assert(declaredCap.code === 5, "CLI did not reject an oversized declared length with an explicit budget");
      const large = await run([...command, `${url}/large`]);
      assert(large.code === 0, "CLI capped a PDF over 100 MB by default");
      assert(command[0] === "render"
        ? large.stdout.subarray(0, 8).equals(pngSignature)
        : large.stdout.includes("Large remote package smoke"), "large remote CLI output was invalid");
      const largeCapped = await run([...command, `${url}/large`, "--fetch-max-bytes", "100000000"]);
      assert(largeCapped.code === 5 && largeCapped.stderr.includes("fetch budget"),
        "explicit CLI budget did not reject a PDF over 100 MB");
    }
    for (const path of ["/declared", "/declared-unsafe", "/chunked"]) {
      closed.delete(path);
      await assert.rejects(openPdf(`${url}${path}`, { fetchMaxBytes: 32 }).then((pdf) => pdf.destroy()), PdfBudgetError);
      await waitForClose(closed, path);
    }
    const result = await extractPdf(`${url}/ok`, { fetchMaxBytes: bytes.length });
    assert(result.text.includes("Remote package smoke"), "packaged library HTTP extraction failed");
    console.log(`Large HTTP proof: ${largeBytes.length} bytes accepted by default and rejected with an explicit 100 MB budget in the library and CLI`);
    console.log("Remote package proof: CLI extract/render limits, overrides, PNG/text output, library reads, and rejected-body cleanup passed");
  } finally {
    await releaseExtractEngine();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function waitForClose(closed, path) {
  const deadline = Date.now() + 2_000;
  while (!closed.has(path) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert(closed.has(path), `rejected response ${path} kept downloading`);
}

function runNpm(args, options = {}) {
  return execFileSync(process.execPath, [npmCli, ...args], options);
}

function runCli(cli, args, options = {}) {
  return execFileSync(process.execPath, [cli, ...args], options);
}
