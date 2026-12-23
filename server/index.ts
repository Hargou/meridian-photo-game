import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { reverseRemote, searchRemote } from './geocode';
import { Game, normalizeCode } from './engine';
import { GameError } from './errors';
import { decodeImage, toCleanJpeg } from './image';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self' ws: wss:",
  "font-src 'self'",
  "worker-src 'self' blob:",
].join('; ');

function security(res: http.ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  security(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function sendError(res: http.ServerResponse, error: unknown) {
  if (res.headersSent || res.writableEnded) return;
  const status = error instanceof GameError ? error.status : 500;
  const message = error instanceof GameError ? error.message : 'Something went wrong.';
  if (!(error instanceof GameError)) console.error(error);
  sendJson(res, status, { error: message });
}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let overflow = false;
    req.on('data', (chunk: Buffer) => {
      if (overflow) return;
      size += chunk.length;
      if (size > limit) {
        overflow = true;
        chunks.length = 0;
        reject(new GameError(413, 'That upload is too large.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req: http.IncomingMessage, limit = 64_000): Promise<Record<string, unknown>> {
  const raw = await readBody(req, limit);
  if (!raw.length) return {};
  try {
    const value = JSON.parse(raw.toString('utf8')) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new GameError(400, 'That request was not valid.');
    }
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof GameError) throw error;
    throw new GameError(400, 'That request was not valid.');
  }
}

function bearer(req: http.IncomingMessage): string {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+([a-f0-9]{32,80})$/i);
  if (!match) throw new GameError(401, 'Missing session.');
  return match[1];
}

function safeFile(urlPath: string): string | null {
  let decoded = urlPath;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const target = path.normalize(path.join(DIST, decoded));
  const root = path.normalize(DIST + path.sep);
  if (target !== path.normalize(DIST) && !target.startsWith(root)) return null;
  return target;
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  const wanted = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = safeFile(wanted);
  if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
    const ext = path.extname(file).toLowerCase();
    const body = fs.readFileSync(file);
    security(res);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': wanted.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  if (path.extname(wanted)) {
    sendJson(res, 404, { error: 'Not found.' });
    return;
  }
  const index = path.join(DIST, 'index.html');
  if (!fs.existsSync(index)) {
    sendJson(res, 503, { error: 'The game is not built yet. Run npm run build.' });
    return;
  }
  const body = fs.readFileSync(index);
  security(res);
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse, game: Game) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    const body = await readJson(req);
    sendJson(res, 200, game.createRoom(String(body.name ?? ''), body.settings != null ? { settings: body.settings } : undefined));
    return;
  }
  if (url.pathname === '/api/rooms/join' && req.method === 'POST') {
    const body = await readJson(req);
    sendJson(res, 200, game.join(body.code, String(body.name ?? '')));
    return;
  }
  if (url.pathname === '/api/demo' && req.method === 'POST') {
    const body = await readJson(req);
    sendJson(res, 200, game.createDemo(String(body.name ?? 'Guest')));
    return;
  }
  if (url.pathname === '/api/geocode' && req.method === 'GET') {
    const results = await searchRemote(url.searchParams.get('q') || '');
    sendJson(res, 200, { results });
    return;
  }
  if (url.pathname === '/api/reverse' && req.method === 'GET') {
    const lat = Number(url.searchParams.get('lat'));
    const lng = Number(url.searchParams.get('lng'));
    const name = await reverseRemote(lat, lng);
    sendJson(res, 200, { name });
    return;
  }

  const photoPost = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,6})\/photos$/);
  if (photoPost && req.method === 'POST') {
    const token = bearer(req);
    const body = await readJson(req, 14_000_000);
    const image = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    const clean = await toCleanJpeg(decodeImage(image));
    const photo = game.addPhoto(normalizeCode(photoPost[1]), token, clean, body.meta, body.confirmNullIsland === true);
    sendJson(res, 200, { photo });
    return;
  }
  const photoOne = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,6})\/photos\/([a-f0-9]+)$/i);
  if (photoOne && req.method === 'PATCH') {
    const token = bearer(req);
    const body = await readJson(req);
    const photo = game.updatePhoto(normalizeCode(photoOne[1]), token, photoOne[2], body.meta, body.confirmNullIsland === true);
    sendJson(res, 200, { photo });
    return;
  }
  if (photoOne && req.method === 'DELETE') {
    game.removePhoto(normalizeCode(photoOne[1]), bearer(req), photoOne[2]);
    sendJson(res, 200, { ok: true });
    return;
  }

  const image = url.pathname.match(/^\/api\/photos\/([a-f0-9]+)$/i);
  if (image && req.method === 'GET') {
    const buffer = game.readPhoto(image[1], url.searchParams.get('t') || '');
    if (!buffer) {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }
    security(res);
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': buffer.length,
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Not found.' });
    return;
  }
  serveStatic(req, res, url);
}

export interface RunningServer {
  port: number;
  game: Game;
  close: () => Promise<void>;
}

export async function startServer(port = 0): Promise<RunningServer> {
  const game = new Game();
  const server = http.createServer((req, res) => {
    void handle(req, res, game).catch((error) => sendError(res, error));
  });
  server.requestTimeout = 60_000;
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

  wss.on('connection', (socket: WebSocket) => {
    let bound: { roomCode: string; playerId: string } | null = null;
    let alive = true;
    socket.on('pong', () => {
      alive = true;
    });
    const ping = setInterval(() => {
      if (!alive) {
        socket.terminate();
        return;
      }
      alive = false;
      if (socket.readyState === 1) socket.ping();
    }, 20_000);
    ping.unref?.();
    socket.on('message', (data) => {
      let message: Record<string, unknown>;
      try {
        const parsed = JSON.parse(data.toString()) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'error', message: 'That message was not valid.' }));
          return;
        }
        message = parsed as Record<string, unknown>;
      } catch {
        if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'error', message: 'That message was not valid.' }));
        return;
      }
      try {
        if (!bound) {
          if (message.type !== 'hello') return;
          const player = game.register(message.code, String(message.token ?? ''), socket);
          bound = { roomCode: player.roomCode, playerId: player.id };
          return;
        }
        game.handle(bound.roomCode, bound.playerId, message);
      } catch (error) {
        const text = error instanceof GameError ? error.message : 'Something went wrong.';
        if (!(error instanceof GameError)) console.error(error);
        if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'error', message: text }));
        if (!bound) socket.close(4000, 'unauthorized');
      }
    });
    socket.on('close', () => {
      clearInterval(ping);
      if (bound) game.unregister(bound.roomCode, bound.playerId, socket);
    });
    socket.on('error', () => {
      socket.close();
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, '0.0.0.0', () => resolve());
  });
  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  return {
    port: boundPort,
    game,
    close: () =>
      new Promise((resolve, reject) => {
        game.dispose();
        for (const client of wss.clients) client.close();
        wss.close();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

const invoked = process.argv[1]?.replace(/\\/g, '/').endsWith('server/index.ts');
if (invoked && process.env.MERIDIAN_NO_LISTEN !== '1') {
  const port = Number(process.env.PORT) || 8787;
  startServer(port)
    .then(({ port: bound }) => {
      console.log(`Meridian running at http://localhost:${bound}`);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
