/**
 * Test: LaTeX compilation via the Vite dev server /api/compile-latex endpoint.
 *
 * Usage:
 *   1. Start the dev server:  npm run dev
 *   2. Run this test:         node test-compile.mjs
 *
 * It sends the resume.TEX to the compile endpoint, checks for a valid PDF response,
 * and saves it to /tmp/test-output.pdf for manual inspection.
 */

import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const COMPILE_URL = 'http://localhost:5173/api/compile-latex';

async function test() {
  // Load the resume
  const texPath = resolve(__dirname, '..', 'resume.TEX');
  let texSource;
  try {
    texSource = readFileSync(texPath, 'utf-8');
  } catch {
    console.error('FAIL: Could not read', texPath);
    process.exit(1);
  }
  console.log(`Loaded ${texPath} (${texSource.length} chars)`);

  // Send to compile endpoint
  console.log(`POST ${COMPILE_URL} ...`);
  const start = Date.now();
  let res;
  try {
    res = await fetch(COMPILE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: texSource }),
    });
  } catch (err) {
    console.error('FAIL: Could not reach dev server. Is it running? (npm run dev)');
    console.error(err.message);
    process.exit(1);
  }
  const elapsed = Date.now() - start;

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    console.error(`FAIL: HTTP ${res.status} (${elapsed}ms)`);
    console.error('Error:', body.error || 'unknown');
    if (body.log) console.error('Log (last 500 chars):', body.log.slice(-500));
    process.exit(1);
  }

  const pdf = Buffer.from(await res.arrayBuffer());
  console.log(`OK: Received PDF (${pdf.length} bytes, ${elapsed}ms)`);

  // Validate it's actually a PDF
  const header = pdf.slice(0, 5).toString();
  if (header !== '%PDF-') {
    console.error('FAIL: Response is not a valid PDF (header:', header, ')');
    process.exit(1);
  }

  // Save for inspection
  const outPath = '/tmp/test-output.pdf';
  writeFileSync(outPath, pdf);
  console.log(`Saved to ${outPath}`);
  console.log('PASS');
}

test();