# Changelog

## Unreleased

- Wait seven days before Dependabot proposes routine GitHub Actions updates.

## 0.3.6 - 2026-12-22

**Highlights:** The CLI now rejects `extract --page 1`, which could return every page. Use `extract --pages 1` to get just the first page.

- Reject blank CLI inputs and flag values before reading stdin, disabling a download limit or writing unintended paths. Reject `extract --page` and extraction-only flags on `render` instead of silently ignoring them.
- Wait for the documentation upload to finish before GitHub Pages starts deployment.

## 0.3.5 - 2026-12-21

**Highlights:** Fallback PNGs keep their full size when rounded dimensions fit the budget. The npm package drops broken declaration maps, and CI uses security-patched Node.js runtimes.

- Keep the full fallback PNG size and report no truncation when fractional dimensions round up within the image budget.
- Omit declaration maps that point to unpublished TypeScript sources. Keep the CLI, browser and adapter types and the bundled PDFium runtime.
- Update Node.js in CI, including the Node 26 security fix for CVE-2026-143945, and use the project's pnpm version across build and release checks.

Thanks to @vincentkoc for the package fix (#63) and @joshavant for the Node 26 update (#64).

## 0.3.4 - 2026-12-05

**Highlights:** More accurate PDF rendering and timestamps, stricter CLI validation, and security-patched CI runtimes.

- Direct page rendering now respects exact pixel budgets at integral output sizes, including Letter pages at 150 DPI.
- Restore creation and modification timestamps for PDFs with `Z00'00'` or `Z00'00` UTC suffixes, including macOS Preview exports. Thanks @brianmcguire and @trackoor. (#33, #34)
- Allow `encodePng` to accept a runtime compression setting in TypeScript while preserving the return types of literal options.
- Count unique CLI page selections toward `--max-pages` when ranges overlap.
- Reject the extraction-only `--max-dimension` option before reading render input or a password file.
- Reject `--json` and `--plain` on the render command before writing PNG bytes.
- Report a usage error for an empty output path or an output destination that belongs to the other CLI command.
- Honor `--quiet` when an extraction or render cannot display inline images in the terminal.
- Keep wrapped option descriptions inside their list items on the documentation site.
- Refresh compatible test tooling, align Node typings with the Node.js 22 runtime minimum, and add a validation-only release dry run.
- Fixed false image truncation reports caused by floating-point rounding at exact pixel sizes, including Letter pages at 150 DPI. Thanks @SebTardif.
- Updated development dependencies and pnpm within their current major versions, retaining the 48-hour release cooldown and Node.js 22 runtime minimum.
- Run CI and release validation on Node.js versions that reject compromised certificate-authority keys.

## 0.3.3 - 2026-10-01

- Fixed image extraction to report truncation when rounded pixel dimensions force a smaller image to fit the budget.
- Fixed PDF metadata dates to honor timezone offsets, preserve years below 100, and omit invalid dates instead of silently rolling them over.

## 0.3.2 - 2026-09-05

**Highlights:** Remote PDF loading now combines reliable HTTP connection cleanup with opt-in download size budgets.

- Cancelled unread HTTP error responses so failed library and CLI reads release their connections.
- Added an opt-in HTTP(S) download size budget via `fetchMaxBytes` and `--fetch-max-bytes`; downloads remain unlimited by default. Thanks @SebTardif.
- Fixed docs-heading sanitization, removed Windows shell interpolation from package checks, and restricted CI token permissions. Thanks @vincentkoc.
- Updated development dependencies, including Vitest 5, Node.js type definitions, and pnpm; refreshed CI and Pages actions, including deployment polling backoff.

## 0.3.1

- Added portable, cancellable 30-second deadlines for complete remote PDF reads. Thanks @SebTardif.
- Fixed the npm package to include the PDFium declaration required by TypeScript consumers.
- Required Node.js 22 or newer for the npm package, matching the maintained CI matrix.
- Updated the vendored PDFium WebAssembly runtime from release `7623` to `7902`.
- Fixed PDFium form-page cleanup when form rendering fails. Thanks @SebTardif.
- Fixed extraction bookkeeping to use planned render dimensions instead of reparsing generated PNG bytes. Thanks @SebTardif.
- Reworked the README as a concise entry point to the CLI, library, and reference documentation.

## 0.3.0

- Added a zero-dependency `clawpdf` CLI for text extraction, JSON output, stdin input, page rendering, and password-protected PDFs.
- Added inline terminal PNG rendering for CLI image output with Kitty, Ghostty, Konsole, WezTerm, and iTerm-compatible terminals.
- Added syntax highlighting and polished copy buttons to the documentation site code blocks.
- Expanded README usage examples and fixed copy-pasteable docs snippets.
- Restyled the GitHub Pages documentation site with a gogcli-like docs shell, home hero, search, page heroes, and canonical custom-domain URLs.

## 0.2.0

- Redesigned the public API around `createEngine`, `openPdf`, `extractPdf`, one-based pages, typed errors, raw PNG bytes, and opt-in adapters.
- Added Node path, URL, and `Blob` input normalization.
- Added browser and adapter package exports.
- Refactored PDFium lifetime handling so engine disposal closes open documents and top-level extraction can release its shared engine.
- Added validation for render and extraction limits before PDFium allocation.
- Fixed explicit `pages` extraction so the default page cap no longer truncates the list.
- Increased the PDFium form-fill info buffer used for form rendering.
- Added password support to the top-level extraction helper.
- Added a maximum rendered image dimension cap for extraction fallback.
- Added broader PDF extraction, rendering, password, error, PNG, and CI coverage.
- Added a GitHub Pages documentation site with one `docs/*.md` page per feature.
- Removed external comparison references from the public README and docs.

## 0.1.0

- Added zero-runtime-dependency PDFium WebAssembly bindings for Node and browsers.
- Added packaged `pdfium-lib` release `7623` loader with SHA-256 provenance.
- Added PDF loading from `Uint8Array` and `ArrayBuffer`, including password support.
- Added page count, per-page text extraction, and multi-page text extraction.
- Added RGBA page rendering with scale, size override, transparent background, and form rendering options.
- Added sync PNG encoding for rendered pages with no native canvas dependency.
- Added compressed PNG rendering and text-first extraction fallback for multimodal model input.
- Added top-level `extractPdfContent(...)` helper for OpenClaw-style text-first PDF handling.
- Added deterministic package shape with no runtime dependencies, native addons, postinstall scripts, or canvas dependency.
- Added PDFium refresh script with archive and WASM hash verification.
- Added CI, TypeScript declarations, tests, README usage docs, third-party notices, and benchmark snapshot.
