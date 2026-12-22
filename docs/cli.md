---
title: CLI
description: Extract PDF text and render PNG pages from shell scripts.
---

# CLI

The npm package includes a `clawpdf` command for shell and agent workflows.

```bash
npm install clawpdf
```

## Extract Text

```bash
clawpdf report.pdf
cat report.pdf | clawpdf -
```

The default command is shorthand for `clawpdf extract` and prints extracted text
to stdout. Diagnostics and errors go to stderr.
To save the text, redirect stdout with `clawpdf report.pdf > report.txt`.

## JSON Output

```bash
clawpdf report.pdf --json
clawpdf extract report.pdf --mode both --pages 1,3-5 --json
```

JSON output uses a stable shape:

```json
{
  "text": "...",
  "pagesProcessed": [1],
  "truncated": { "text": false, "images": false },
  "images": [
    {
      "page": 1,
      "width": 800,
      "height": 1000,
      "mimeType": "image/png",
      "base64": "..."
    }
  ]
}
```

## Render One Page

```bash
clawpdf render report.pdf --page 1 > page.png
clawpdf render report.pdf --page 1 -o page.png
clawpdf render report.pdf --page 1 --inline auto
```

Rendering writes PNG bytes to stdout unless `-o, --output` is provided.
Give `--output` a file path. Use `extract --output-dir` to save multiple page images.
Use `extract` for `--json` or `--plain` output.
Use `--inline auto|kitty|iterm|none` to render the page in supported terminals
instead of writing binary PNG bytes to stdout.

## Input and page selection

Use `--pages` for extraction, even for a single page. Rendering requires `--page` and rejects extraction-only flags. An explicit blank input or flag value exits with code 2 before reading or writing files. Pass `-` or omit the input to read piped data. Use `--fetch-max-bytes 0` to specify an unlimited download. Use `--password-file` for a literal whitespace-only password.

## Common Flags

- `--mode auto|text|images|both` selects extraction behavior.
- `--pages 1,3-5` selects one-based pages for extraction in first-seen order. Repeated pages count once toward `--max-pages`.
- `--max-pages`, `--max-text-chars`, and `--min-text-chars` set extraction limits. The CLI caps extraction at 20 pages unless `--max-pages` is set, and rejects `--max-pages` above 100,000. It stops expanding ranges at the selected limit.
- `--dpi` or `--scale` controls image size.
- `--max-pixels` limits the total pixels for fallback images or the size of a single render. Only extraction accepts `--max-dimension`.
- `--forms` and `--no-forms` control form rendering.
- `--password <value>` or `--password-file <path>` opens encrypted PDFs.
- `--fetch-max-bytes <n>` opts into an HTTP(S) response-body budget for extraction and rendering (default: `0`, unlimited). Use a positive safe integer to limit downloads, or `0` to disable the cap. Local files and stdin are unaffected.
- `--output-dir <dir>` writes extracted fallback images as `page-N.png`.
- `--inline auto|kitty|iterm|none` renders extracted or rendered PNGs inline in supported terminals. It is not supported with `--json`.
- `-q, --quiet` suppresses the message when the terminal cannot display inline images. Errors still go to stderr.

## Exit Codes

- `0`: success.
- `1`: runtime extraction or rendering failure.
- `2`: invalid usage or flags.
- `3`: input could not be read or parsed as a PDF.
- `4`: password is missing or incorrect.
- `5`: render, extraction, or HTTP fetch budget exceeded.
