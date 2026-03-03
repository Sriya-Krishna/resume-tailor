# Resume Tailor — Frontend

A browser-based tool that modifies `.docx` and `.tex` resumes to match job descriptions using a local LLM (LM Studio).

## Quick Start

```bash
npm install
npm run dev       # Dev server at http://localhost:5173
npm run build     # Production build to frontend/dist/
npm run preview   # Preview production build
```

## Features

- Load `.docx` or `.tex` resume files
- Paste a job description and extract missing keywords via LM Studio
- Add individual keywords or all at once to the Skills section
- Rewrite the Summary section to better match the job description
- For `.tex` files: in-browser PDF preview and PDF export via tectonic
- Edit mode for direct text editing
- Export as `.docx`, `.tex`, or `.pdf`
- Chrome extension support — auto-populates JD from any web page

## External Dependencies

- **LM Studio** at `http://localhost:1234` (OpenAI-compatible API) — required for keyword extraction and summary tailoring. App auto-detects the model on load. API calls use relative `/v1/` paths, proxied through Vite, so remote users don't need LM Studio on their machine.
- **tectonic** (`brew install tectonic`) — required for `.tex` PDF preview/export. The dev server exposes `POST /api/compile-latex` via Vite middleware.

## Sharing / Remote Access

All traffic routes through a single port (5173) — frontend assets, LM Studio API (proxied via `/v1/`), and LaTeX compilation. The static ngrok domain is already configured in `vite.config.js` and the Chrome extension.

To share:
```bash
ngrok http 5173
```

Remote users access the app and the host's LM Studio through the ngrok URL. They need nothing installed locally. The Chrome extension also routes through the ngrok URL, so remote users can install it and extract JDs directly into the shared app.

## Project Structure

```
src/
  App.jsx          # Main app (~780 lines) — all logic, no child components
  latexEngine.js   # Thin wrapper: POSTs to /api/compile-latex, returns { pdf, status, log }
  App.css          # Styles
  main.jsx         # React entry point
vite.config.js     # Includes latexCompilePlugin (tectonic middleware)
test-compile.mjs   # Manual test for the compile endpoint
```

## Architecture Notes

- `.docx` files are unzipped with **PizZip**, and `word/document.xml` is manipulated directly using `DOMParser`/`XMLSerializer` — preserving all original formatting.
- `.tex` files are loaded as plain text; section detection uses regex patterns instead of XML traversal.
- Three parallel state representations for `.docx`: `originalZip`, `docXml`, `docText`.
- Skills and Summary section detection use heuristics (see `CLAUDE.md` for details).
- Text edit sync (`syncTextToXml`) diffs lines on export to patch changed `<w:t>` nodes.