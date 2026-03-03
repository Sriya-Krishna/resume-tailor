import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execFile } from 'child_process'
import { mkdtemp, writeFile, readFile, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'

function latexCompilePlugin() {
  return {
    name: 'latex-compile',
    configureServer(server) {
      server.middlewares.use('/api/compile-latex', async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Method not allowed' }))
          return
        }

        // Read request body
        let body = ''
        for await (const chunk of req) body += chunk
        let source
        try {
          source = JSON.parse(body).source
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Invalid JSON. Expected { "source": "..." }' }))
          return
        }

        if (!source) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Missing "source" field' }))
          return
        }

        let dir
        try {
          dir = await mkdtemp(join(tmpdir(), 'latex-'))
          const texPath = join(dir, 'input.tex')
          const pdfPath = join(dir, 'input.pdf')
          await writeFile(texPath, source, 'utf-8')

          // Run tectonic
          const pdf = await new Promise((resolve, reject) => {
            execFile(
              'tectonic',
              [texPath, '--outdir', dir, '-Z', 'continue-on-errors'],
              { timeout: 60000 },
              async (error, stdout, stderr) => {
                const log = (stdout || '') + (stderr || '')
                try {
                  const pdfData = await readFile(pdfPath)
                  resolve({ pdf: pdfData, log })
                } catch {
                  reject(new Error(log || (error ? error.message : 'Compilation produced no PDF')))
                }
              }
            )
          })

          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'X-Compile-Log': Buffer.from(pdf.log.slice(-500)).toString('base64'),
          })
          res.end(pdf.pdf)
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: err.message }))
        } finally {
          if (dir) rm(dir, { recursive: true, force: true }).catch(() => {})
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), latexCompilePlugin()],
  server: {
    allowedHosts: ['petticoated-annita-superactively.ngrok-free.dev'],
    proxy: {
      '/v1': 'http://localhost:1234',
    },
  },
})