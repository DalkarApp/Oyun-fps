// Oyun sunucusu: statik dosyaları sunar ve WebSocket (/ws) üzerinden oyuncuların konum, sohbet,
// atış ve isabet mesajlarını diğer oyunculara iletir.
// Kullanım: npm install && npm start  → http://localhost:8080
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || 8080;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/api/ping') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('acikdunya-ok'); return; }
    if (path === '/') path = '/index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT) || file.includes('node_modules') || file.includes(`${ROOT}/.git`)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('Bulunamadı'); }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
let nextId = 1;
const clients = new Map();

function broadcast(msg, except) {
  const s = JSON.stringify(msg);
  for (const [ws] of clients) if (ws !== except && ws.readyState === 1) ws.send(s);
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const clean = (s, n) => String(s ?? '').replace(/[<>]/g, '').slice(0, n);

wss.on('connection', (ws) => {
  const c = { id: nextId++, name: 'Oyuncu' + nextId, last: null, msgs: 0 };
  clients.set(ws, c);
  ws.send(JSON.stringify({ t: 'welcome', id: c.id }));
  // mevcut oyuncuları yeni gelene gönder
  for (const [, o] of clients) if (o !== c && o.last) ws.send(JSON.stringify(o.last));
  const rate = setInterval(() => { c.msgs = 0; }, 1000);
  ws.on('message', (raw) => {
    if (++c.msgs > 60) return; // saniyede en fazla 60 mesaj
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    switch (m.t) {
      case 'hello': c.name = clean(m.name, 20) || c.name; broadcast({ t: 'join', id: c.id, name: c.name }, ws); break;
      case 'state':
        c.last = { t: 'state', id: c.id, name: c.name, x: num(m.x), y: num(m.y), z: num(m.z), yaw: num(m.yaw), v: m.v ? clean(m.v, 12) : null, vc: num(m.vc), hp: num(m.hp) };
        broadcast(c.last, ws); break;
      case 'chat': broadcast({ t: 'chat', id: c.id, name: c.name, text: clean(m.text, 200) }, ws); break;
      case 'shot': broadcast({ t: 'shot', id: c.id, x: num(m.x), y: num(m.y), z: num(m.z), kind: clean(m.kind, 10) }, ws); break;
      case 'hit': broadcast({ t: 'hit', id: c.id, name: c.name, target: num(m.target), dmg: Math.min(100, Math.max(0, num(m.dmg))) }, ws); break;
    }
  });
  ws.on('close', () => { clearInterval(rate); clients.delete(ws); broadcast({ t: 'leave', id: c.id }); });
});

server.listen(PORT, () => console.log(`Açık Dünya sunucusu çalışıyor: http://localhost:${PORT}`));
