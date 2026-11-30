// SPIKE DESCARTÁVEL — testa formatos, teclas e tela cheia na TV.
// Uso: node spike/spike-server.mjs <pasta-com-videos> [porta=8080]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(process.argv[2] || '.');
const port = Number(process.argv[3] || 8080);
const here = path.dirname(fileURLToPath(import.meta.url));
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime' };

function sendVideo(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { res.writeHead(404); return res.end(); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (!m) {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
    return fs.createReadStream(file).pipe(res);
  }
  const start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
  if (start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
  res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file, { start, end }).pipe(res);
}

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(path.join(here, 'tv-test.html')).pipe(res);
  }
  if (url === '/list') {
    const files = fs.readdirSync(dir, { recursive: true }).filter(f => MIME[path.extname(f).toLowerCase()]);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(files));
  }
  if (url.startsWith('/v/')) return sendVideo(req, res, path.join(dir, path.normalize(url.slice(3)).replace(/^(\.\.[\/\\])+/, '')));
  if (url === '/log' && req.method === 'POST') {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => { console.log(`[${req.socket.remoteAddress}] ${body}`); res.end('ok'); });
    return;
  }
  res.writeHead(404); res.end();
}).listen(port, () => {
  console.log(`Pasta: ${dir}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`Abra na TV: http://${a.address}:${port}`);
});
