/**
 * Offline preview: `pnpm preview` → http://localhost:5174/game.html
 *
 * Runs the real API routes (src/server/routes/api.ts) inside Vite with
 * in-memory stand-ins for Devvit's Redis, Reddit and realtime services.
 * Useful helpers:
 *   /game.html?user=alice           play as another user
 *   /__preview/ghosts?n=20          make 20 demo ghosts walk (live collapses)
 *   /__preview/archive              simulate 5 past days for the Fossils tab
 *   /__preview/post?day=2026-11-14  pretend the post belongs to a past day
 */
import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { Hono } from 'hono';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const ROOT = here('../../');

type StubModule = typeof import('./server-stub');

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

const userFrom = (req: IncomingMessage): string => {
  const ref = req.headers.referer;
  if (ref) {
    const u = new URL(ref).searchParams.get('user');
    if (u) return u;
  }
  return 'preview_player';
};

const previewApi = () => ({
  name: 'footfall-preview-api',
  configureServer(server: ViteDevServer) {
    const load = async () => {
      const stub = (await server.ssrLoadModule(here('./server-stub.ts'))) as StubModule;
      return stub;
    };
    server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      try {
        if (url.pathname === '/__realtime') {
          const stub = await load();
          const channel = url.searchParams.get('channel');
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(': connected\n\n');
          const off = stub.onRealtime((ch, msg) => {
            if (ch === channel) res.write(`data: ${JSON.stringify(msg)}\n\n`);
          });
          req.on('close', () => off());
          return;
        }
        if (url.pathname.startsWith('/__preview/')) {
          const stub = await load();
          const runs = await server.ssrLoadModule(`${ROOT}src/server/core/runs.ts`);
          const roll = await server.ssrLoadModule(`${ROOT}src/server/core/rollover.ts`);
          const dates = await server.ssrLoadModule(`${ROOT}src/shared/core/dates.ts`);
          let out: unknown = null;
          if (url.pathname === '/__preview/ghosts')
            out = await runs.runGhosts(dates.dayKey(), Number(url.searchParams.get('n') ?? 10));
          if (url.pathname === '/__preview/archive') out = await roll.buildDemoArchive(5, 40);
          if (url.pathname === '/__preview/rollover') out = await roll.rollover();
          if (url.pathname === '/__preview/fossilize')
            out = await roll.fossilize(url.searchParams.get('day'));
          if (url.pathname === '/__preview/post') {
            const day = url.searchParams.get('day');
            stub.context.postData = day ? { day } : undefined;
            out = { postData: stub.context.postData };
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out ?? { ok: true }));
          return;
        }
        if (!url.pathname.startsWith('/api/')) return next();
        const stub = await load();
        stub.context.username = userFrom(req);
        const { api } = await server.ssrLoadModule(`${ROOT}src/server/routes/api.ts`);
        const app = new Hono();
        app.route('/api', api);
        const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readBody(req);
        const r = await app.fetch(
          new Request(url, {
            method: req.method ?? 'GET',
            headers: { 'content-type': 'application/json' },
            body,
          })
        );
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) {
        console.error(e);
        res.statusCode = 500;
        res.end(JSON.stringify({ status: 'error', message: String(e) }));
      }
    });
  },
});

export default defineConfig({
  root: `${ROOT}src/client`,
  plugins: [react(), previewApi()],
  resolve: {
    alias: {
      '@devvit/web/client': here('./client-stub.ts'),
      '@devvit/web/server': here('./server-stub.ts'),
    },
  },
  server: { port: 5174, strictPort: false },
});
