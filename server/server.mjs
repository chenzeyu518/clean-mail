// Clean Mail local server. Credentials live in RAM only, keyed by a
// random session token; nothing is written to disk or logged.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openMailbox, closeMailbox, listMessages, readMessage, unseenCount, setFlag, markAllSeen } from './imap.mjs';
import { sendMail } from './smtp.mjs';

const ROOT = new URL('../public/', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 4173);
const sessions = new Map(); // token -> {provider,email,authCode,expires}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.json': 'application/json' };

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
async function body(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 12 * 1024 * 1024) throw new Error('内容太大'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
function session(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const s = sessions.get(token);
  if (!s || s.expires < Date.now()) { sessions.delete(token); return null; }
  s.expires = Date.now() + 30 * 60 * 1000;
  return s;
}
async function withBox(s, fn) {
  const box = await openMailbox(s);
  try { return await fn(box); } finally { await closeMailbox(box); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/connect' && req.method === 'POST') {
      const { provider, email, authCode, host, smtpHost } = await body(req);
      if (!provider || !email || !authCode) return json(res, 400, { error: '缺账号或授权码' });
      const cred = { provider, email, authCode, host, smtpHost };
      await withBox(cred, box => unseenCount(box)); // prove login works before issuing token
      const token = randomBytes(24).toString('hex');
      sessions.set(token, { ...cred, expires: Date.now() + 30 * 60 * 1000 });
      return json(res, 200, { token, email });
    }
    if (url.pathname.startsWith('/api/')) {
      const s = session(req);
      if (!s) return json(res, 401, { error: '会话过期，请重新连接' });
      if (url.pathname === '/api/messages')
        return json(res, 200, await withBox(s, box => listMessages(box, {
          folder: url.searchParams.get('folder') || 'INBOX',
          query: url.searchParams.get('q') || '',
          limit: Math.min(50, Number(url.searchParams.get('limit') || 30)),
        })));
      if (url.pathname === '/api/message')
        return json(res, 200, await withBox(s, box =>
          readMessage(box, url.searchParams.get('uid'), url.searchParams.get('folder') || 'INBOX')));
      if (url.pathname === '/api/unseen')
        return json(res, 200, { unseen: await withBox(s, box => unseenCount(box)) });
      if (url.pathname === '/api/flag' && req.method === 'POST') {
        const m = await body(req);
        return json(res, 200, await withBox(s, box =>
          setFlag(box, m.uid, m.flag, !!m.on, m.folder || 'INBOX')));
      }
      if (url.pathname === '/api/read-all' && req.method === 'POST') {
        const m = await body(req).catch(() => ({}));
        return json(res, 200, await withBox(s, box => markAllSeen(box, m.folder || 'INBOX')));
      }
      if (url.pathname === '/api/send' && req.method === 'POST') {
        const m = await body(req);
        if (!m.to) return json(res, 400, { error: '缺收件人' });
        return json(res, 200, await sendMail({ ...m, provider: s.provider, email: s.email, authCode: s.authCode, smtpHost: s.smtpHost }));
      }
      if (url.pathname === '/api/logout' && req.method === 'POST') {
        sessions.delete((req.headers.authorization || '').replace(/^Bearer /, ''));
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: '没有这个接口' });
    }
    const path = normalize(join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (url.pathname.startsWith('/api/')) return json(res, 502, { error: String(e.message || e).slice(0, 200) });
    res.writeHead(404); res.end('not found');
  }
});
server.listen(PORT, () => console.log(`Clean Mail: http://localhost:${PORT}`));
