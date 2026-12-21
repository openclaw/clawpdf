---
title: Package Shape
description: Runtime dependency and npm package layout.
---

# Package Shape

ClawPDF has no runtime dependencies, native addons or postinstall scripts.
The package includes the compiled JavaScript and declarations under `dist/`
alongside the PDFium runtime, license and documentation.

Entry points and bundled assets include the following files.

- `dist/cli.js`
- `dist/cli.d.ts`
- `dist/index.js`
- `dist/index.d.ts`
- `dist/browser.js`
- `dist/browser.d.ts`
- `dist/adapters/index.js`
- `dist/adapters/index.d.ts`
- `dist/vendor/pdfium.esm.d.ts`
- `dist/vendor/pdfium.esm.js`
- `dist/vendor/pdfium.esm.wasm`
- `CHANGELOG.md`
- `LICENSE`
- `README.md`
- `THIRD_PARTY_NOTICES.md`

The docs site is built into `site/` for GitHub Pages and is not included in the
npm package.
