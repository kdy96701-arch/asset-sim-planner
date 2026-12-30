// 개발용 정적 서버(의존성 없음): node scripts/serve.mjs [포트] [하위 경로]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.argv[2]) || 8080;
const base = `/${(process.argv[3] || '').replace(/^\/|\/$/g, '')}/`.replace('//', '/');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8' };

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith(base)) throw new Error('범위 밖');
    const rel = path.slice(base.length);
    const file = normalize(join(root, !rel || rel.endsWith('/') ? `${rel}index.html` : rel));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('범위 밖');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('찾을 수 없습니다');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${base}`));
