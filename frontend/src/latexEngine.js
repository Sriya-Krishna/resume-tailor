const COMPILE_URL = '/api/compile-latex';

export async function compileLaTeX(texSource) {
  const res = await fetch(COMPILE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: texSource }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return { pdf: undefined, status: 1, log: body.error || `HTTP ${res.status}` };
  }

  const pdfBuffer = await res.arrayBuffer();
  const log = atob(res.headers.get('X-Compile-Log') || '');

  return { pdf: new Uint8Array(pdfBuffer), status: 0, log };
}