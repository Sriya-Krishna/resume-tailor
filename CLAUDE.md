# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Resume Tailor is a browser-based tool that modifies `.docx` and `.tex` resumes to match job descriptions using a local LLM (LM Studio). Users load a `.docx` or `.tex` file, paste a job description, and the app uses LM Studio to extract missing keywords and rewrite the summary section. For `.tex` files, PDF preview and export are available via **tectonic** (a self-contained TeX engine) running through a Vite dev server middleware.

## Commands

All commands run from `frontend/`:

```bash
npm run dev       # Dev server at http://localhost:5173
npm run build     # Production build to frontend/dist/
npm run preview   # Preview production build
npx eslint src/   # Lint (no npm script defined)
```

No test framework is configured.

## External Dependency

- **LM Studio** running at `http://localhost:1234` (OpenAI-compatible API). Without it, keyword extraction and summary tailoring are disabled. The app auto-detects the available model via `GET /v1/models` on mount. LM Studio API calls are proxied through the Vite dev server (`/v1/*` → `http://localhost:1234`) so remote users only need access to port 5173.
- **tectonic** (`brew install tectonic`) — required for `.tex` PDF preview and export. The Vite dev server exposes `POST /api/compile-latex` which shells out to tectonic. Without it, the "Preview PDF" and "Export PDF" buttons will fail with a clear error.

## Architecture

**Single-component React app** — all logic lives in `frontend/src/App.jsx` (~780 lines), with a helper module `frontend/src/latexEngine.js` for LaTeX compilation. No child components, no routing, no state management library.

### DOCX Manipulation (core design)

The `.docx` format is a ZIP of XML files. The app uses **PizZip** to unzip, then manipulates `word/document.xml` directly with the browser's `DOMParser`/`XMLSerializer`. This preserves all original formatting since only `<w:t>` (Word text) node content is changed.

Three parallel state representations are maintained:
- `originalZip` — raw PizZip object (cloned on export)
- `docXml` — current `word/document.xml` string (mutated on keyword add / summary rewrite)
- `docText` — plain text extracted from XML (displayed in UI, editable)

### Section Detection Heuristics

- **Skills**: Finds a `<w:t>` node containing "relevant skills", then scans ahead up to 20 nodes for the content node (length > 10, not a section heading). Keywords are appended there.
- **Summary**: Finds nodes containing "summary", "about", or "objective", then takes the first substantial text node (> 20 chars) after it. This node gets replaced with LLM-rewritten text.

These heuristics are brittle and assume standard resume section ordering. For `.tex` files, equivalent regex-based heuristics find `\section{Relevant Skills}` and `\section{Summary}` (or About/Objective) patterns.

### LaTeX Support

`.tex` files are loaded as plain text — `docXml` and `docText` both hold the raw LaTeX source (no XML parsing needed). Section detection uses regex patterns (`\section{...}`) instead of XML node traversal. For `.tex` files, `fileType` state is set to `'tex'`, which controls which manipulation functions and export logic are used.

### PDF Preview & Export (tectonic)

For `.tex` files, PDF preview and export use **tectonic** — a self-contained TeX engine that auto-downloads packages from its own CDN on first use. Compilation runs server-side via a Vite dev server middleware.

- **`frontend/vite.config.js`** defines a `latexCompilePlugin` that adds `POST /api/compile-latex` to the Vite dev server. It writes the LaTeX source to a temp dir, runs `tectonic` with `-Z continue-on-errors` (to produce a PDF even with non-fatal warnings), and returns the PDF binary. Temp dirs are cleaned up after each request.
- **`frontend/src/latexEngine.js`** is a thin wrapper that POSTs to `/api/compile-latex` and returns `{ pdf, status, log }`.
- **Preview** is on-demand — users click "Preview PDF" to compile. The compiled PDF is displayed in an `<iframe>` via a blob URL. Source changes (edits, keyword adds, summary rewrites) invalidate the PDF and auto-switch back to source view. Previous blob URLs are revoked to prevent memory leaks.
- **Export** — "Export PDF" button compiles and downloads the PDF via `saveAs`. Shown alongside "Export TEX" for `.tex` files.
- **Test**: `frontend/test-compile.mjs` — sends `resume.TEX` to the compile endpoint and validates the PDF response. Run with `node test-compile.mjs` while the dev server is running.

### Text Edit Sync

When users edit resume text directly (Edit Mode), `docText` diverges from `docXml`. On export, `syncTextToXml` reconciles them by diffing lines and patching matched `<w:t>` nodes. Multi-run paragraphs (text split across multiple `<w:t>` nodes) can cause sync issues.

## Chrome Extension (`extension/`)

A Manifest V3 Chrome extension that extracts job descriptions from any web page and auto-populates the frontend.

### Flow
1. User clicks "Extract JD & Send" in the extension popup
2. `popup.js` extracts `document.body.innerText` from the active tab via `chrome.scripting.executeScript` (must happen in popup for `activeTab` permission — user-gesture context is lost if delegated to the service worker)
3. Page text is sent to `background.js` (service worker), which calls LM Studio (via the ngrok URL, proxied through Vite) to extract the clean JD (truncated to 8000 chars, max 2000 output tokens)
4. Service worker finds an existing frontend tab (ngrok URL) or opens a new one (waits for load + 500ms for React mount)
5. Extracted JD is injected into the frontend via `chrome.scripting.executeScript` with `world: 'MAIN'` → `window.postMessage` (must use MAIN world so the message reaches React's listener, not the isolated content script world)
6. `App.jsx` has a `useEffect` listener for messages with `type: 'RESUME_TAILOR_JD'` that sets `jobDescription` state

### Files
- `manifest.json` — permissions: `activeTab`, `scripting`, `tabs`; host_permissions for the ngrok domain and localhost:5173
- `popup.html` / `popup.js` — button UI with LM Studio connection indicator (green/red dot), loading/error/success states. Page text extraction happens here. LM Studio status check goes through the ngrok URL.
- `background.js` — service worker handling LLM call, tab management, and message injection to frontend. Both `LM_STUDIO_BASE` and `FRONTEND_URL` point to the ngrok domain (`petticoated-annita-superactively.ngrok-free.dev`); LM Studio calls are proxied through Vite (`/v1/*` → `localhost:1234`).

### Gotchas
- **`activeTab` scope**: Only valid in the popup's user-gesture context. Page text extraction must stay in `popup.js`, not `background.js`.
- **`world: 'MAIN'`**: Required on the `executeScript` that sends `postMessage` to the frontend, otherwise the message stays in Chrome's isolated content script world and React never sees it.
- **`tabs` permission**: Required for `chrome.tabs.query({ url })` to filter by URL. Without it, the query returns empty and always opens a new tab.

### Loading
Load unpacked at `chrome://extensions` → select the `extension/` directory.

## Secondary Backend (legacy)

`backend/server.js` is an Express server (port 5001) that reads/writes `~/Documents/resume.md` and exports to `.docx`. It is **not used by the current frontend** — it was an earlier approach replaced by the client-side PizZip method.

## Notes

- Keyword extraction and summary rewrite prompts are user-editable via the Settings panel (gear icon). Defaults are constants at the top of `App.jsx`.
- The Vite config has an ngrok hostname in `server.allowedHosts` for remote sharing. To expose the app: `ngrok http 5173`. All traffic (frontend, LM Studio API, LaTeX compile) flows through port 5173 — LM Studio calls use relative `/v1/` paths proxied by Vite.
- Root-level `package.json` and `main.py` are vestigial and not part of the active app.
- Tectonic auto-downloads TeX packages on first use (~2s first run, cached after). The `-Z continue-on-errors` flag ensures a PDF is produced even when there are non-fatal LaTeX warnings (e.g., `\uppercase` affecting color names in `\titleformat`).