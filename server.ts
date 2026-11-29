import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const EXPORTS_ROOT = path.resolve(process.cwd(), '3d map');

function sanitizeExportRelPath(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.length > 160) return null;
  if (trimmed.includes('..') || !/^[a-zA-Z0-9_ ./-]+$/.test(trimmed)) return null;
  if (!/\.(glb|gltf|json|md)$/i.test(trimmed)) return null;
  const resolved = path.resolve(EXPORTS_ROOT, trimmed);
  if (!resolved.startsWith(EXPORTS_ROOT + path.sep)) return null;
  return trimmed;
}

async function listExportFiles(dir: string, baseDir: string): Promise<Array<{ path: string; bytes: number }>> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const out: Array<{ path: string; bytes: number }> = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...(await listExportFiles(full, baseDir)));
      } else if (entry.isFile()) {
        const st = await fs.stat(full);
        out.push({ path: path.relative(baseDir, full).replace(/\\/g, '/'), bytes: st.size });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  } catch {
    return [];
  }
}

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'simulator',
      timestamp: Date.now(),
    });
  });

  app.get('/api/export-3d/status', async (_req, res) => {
    const files = await listExportFiles(EXPORTS_ROOT, EXPORTS_ROOT);
    res.json({
      ok: true,
      canWriteRepo: true,
      exportDir: '3d map',
      files,
    });
  });

  app.post(
    '/api/export-3d',
    express.raw({ type: 'application/octet-stream', limit: '250mb' }),
    async (req, res) => {
      try {
        const relPath = sanitizeExportRelPath(req.header('x-export-path'));
        if (!relPath) {
          return res.status(400).json({ error: 'Invalid X-Export-Path header' });
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? '');
        if (buf.length === 0) {
          return res.status(400).json({ error: 'Empty export payload' });
        }
        const targetFile = path.resolve(EXPORTS_ROOT, relPath);
        await fs.mkdir(path.dirname(targetFile), { recursive: true });
        await fs.writeFile(targetFile, buf);
        return res.json({
          ok: true,
          savedPath: `3d map/${relPath}`,
          bytes: buf.length,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save 3D export';
        return res.status(500).json({ error: msg });
      }
    },
  );

  const server = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-hmr-ws',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
              return code.replace(
                /const transport = normalizeModuleRunnerTransport\([\s\S]*?let willUnload = false;/,
                `const transport = normalizeModuleRunnerTransport({
  async connect() {},
  async disconnect() {},
  send() {},
});
let willUnload = false;`,
              );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex World Simulator server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
