// Minimal IMAP over TLS. Enough for list/read/search; no external deps.
import tls from 'node:tls';

// Provider table: adding a mailbox type is one row here plus one in
// smtp.mjs. Personal Outlook/Hotmail no longer accept password IMAP;
// those rows only work for work/school accounts until OAuth lands.
const HOSTS = {
  netease: 'imap.163.com',
  netease126: 'imap.126.com',
  yeah: 'imap.yeah.net',
  qq: 'imap.qq.com',
  foxmail: 'imap.qq.com',
  exmail: 'imap.exmail.qq.com',
  gmail: 'imap.gmail.com',
  outlook: 'outlook.office365.com',
  yahoo: 'imap.mail.yahoo.com',
  icloud: 'imap.mail.me.com',
  mail139: 'imap.139.com',
  aliyun: 'imap.qiye.aliyun.com',
  aliyunPersonal: 'imap.aliyun.com',
};

export function imapHost(provider, custom) {
  return custom || HOSTS[provider] || null;
}

function q(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

class Conn {
  constructor(sock) {
    this.sock = sock; this.buf = Buffer.alloc(0); this.waiters = [];
    sock.on('data', d => { this.buf = Buffer.concat([this.buf, d]); this.pump(); });
    sock.on('error', e => { this.err = e; this.pump(); });
    sock.on('close', () => { this.closed = true; this.pump(); });
  }
  pump() {
    while (this.waiters.length) {
      const w = this.waiters[0];
      const got = w.try(this.buf);
      if (got === null) {
        if (this.err || this.closed) { this.waiters.shift(); w.reject(this.err || new Error('连接已断开')); continue; }
        return;
      }
      this.buf = this.buf.subarray(got.consumed);
      this.waiters.shift(); w.resolve(got.value);
    }
  }
  readLine() {
    return new Promise((resolve, reject) => { this.waiters.push({
      resolve, reject,
      try(buf) {
        const i = buf.indexOf('\r\n');
        if (i < 0) return null;
        return { consumed: i + 2, value: buf.subarray(0, i).toString('utf8') };
      },
    }); this.pump(); });
  }
  readBytes(n) {
    return new Promise((resolve, reject) => { this.waiters.push({
      resolve, reject,
      try(buf) {
        if (buf.length < n) return null;
        return { consumed: n, value: Buffer.from(buf.subarray(0, n)) };
      },
    }); this.pump(); });
  }
  send(line) { this.sock.write(line + '\r\n'); }
}

let seq = 0;
async function command(conn, cmd) {
  const tag = 'a' + (++seq);
  conn.send(tag + ' ' + cmd);
  const lines = []; const literals = [];
  for (;;) {
    const line = await conn.readLine();
    const m = line.match(/\{(\d+)\}$/);
    if (m) {
      const data = await conn.readBytes(Number(m[1]));
      literals.push(data);
      lines.push(line);
      continue;
    }
    if (line.startsWith(tag + ' ')) {
      if (!line.startsWith(tag + ' OK')) throw new Error(line.slice(tag.length + 1));
      return { lines, literals };
    }
    lines.push(line);
  }
}

export async function openMailbox({ provider, host, email, authCode, port = 993 }) {
  const h = imapHost(provider, host);
  if (!h) throw new Error('未知邮箱服务商');
  const sock = tls.connect(port, h, { servername: h });
  sock.setTimeout(20000, () => sock.destroy(new Error('连接超时')));
  const conn = new Conn(sock);
  await conn.readLine(); // greeting
  await command(conn, `LOGIN ${q(email)} ${q(authCode)}`);
  // NetEase/QQ reject "unsafe login" without a client ID.
  try { await command(conn, 'ID ("name" "CleanMail" "version" "1.0" "vendor" "CleanMail")'); } catch {}
  return { conn, sock };
}

export async function closeMailbox(box) {
  try { await command(box.conn, 'LOGOUT'); } catch {}
  box.sock.destroy();
}

function decodeWord(s = '') {
  return s.replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g, (_, cs, enc, txt) => {
    try {
      const bytes = enc.toLowerCase() === 'b'
        ? Buffer.from(txt, 'base64')
        : Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (__, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
      return new TextDecoder(cs).decode(bytes);
    } catch { return txt; }
  }).trim();
}

function parseHeaders(raw) {
  const head = raw.split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
  const get = name => {
    const m = head.match(new RegExp('^' + name + ':\\s*(.*)$', 'im'));
    return m ? decodeWord(m[1]) : '';
  };
  return { from: get('From'), subject: get('Subject') || '(无主题)', date: get('Date') };
}

async function select(box, folder) {
  const r = await command(box.conn, `SELECT ${q(folder)}`);
  const m = r.lines.join(' ').match(/UIDVALIDITY (\d+)/);
  return m ? m[1] : '';
}

export async function listMessages(box, { folder = 'INBOX', limit = 30, query = '' } = {}) {
  const uidValidity = await select(box, folder);
  const criteria = query ? `TEXT ${q(query)}` : 'ALL';
  const found = await command(box.conn, `SEARCH ${criteria}`);
  const ids = (found.lines.find(l => l.startsWith('* SEARCH')) || '').split(/\s+/).slice(2).map(Number).filter(Boolean);
  const page = ids.slice(-limit).reverse();
  const out = [];
  for (const id of page) {
    const r = await command(box.conn,
      `FETCH ${id} (UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`);
    const meta = r.lines.join(' ');
    const uid = (meta.match(/UID (\d+)/) || [])[1] || String(id);
    const head = parseHeaders(r.literals[0]?.toString('utf8') || '');
    out.push({ uid, ...head, unread: !/\\Seen/.test(meta), starred: /\\Flagged/.test(meta) });
  }
  // uidValidity + uid is the stable identity of a message in a folder;
  // the client builds its local id from account/folder/uidValidity/uid.
  return { total: ids.length, uidValidity, messages: out };
}

function decodeBody(raw) {
  const splitAt = raw.search(/\r?\n\r?\n/);
  const head = splitAt >= 0 ? raw.slice(0, splitAt) : '';
  let body = splitAt >= 0 ? raw.slice(splitAt).replace(/^\r?\n\r?\n/, '') : raw;
  const boundary = (head.match(/boundary="?([^";\r\n]+)"?/i) || [])[1];
  const attachments = [];
  if (boundary) {
    const parts = body.split('--' + boundary);
    let text = '';
    for (const part of parts) {
      const pSplit = part.search(/\r?\n\r?\n/);
      if (pSplit < 0) continue;
      const pHead = part.slice(0, pSplit);
      const pBody = part.slice(pSplit).replace(/^\r?\n\r?\n/, '').replace(/\r?\n--$/, '');
      const fname = (pHead.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)/i) || [])[1];
      const enc = (pHead.match(/Content-Transfer-Encoding:\s*(\S+)/i) || [])[1]?.toLowerCase();
      const charset = (pHead.match(/charset="?([^";\s]+)/i) || [])[1] || 'utf-8';
      const bytes = enc === 'base64'
        ? Buffer.from(pBody.replace(/\s/g, ''), 'base64')
        : Buffer.from(pBody, 'latin1');
      if (fname) {
        if (bytes.length <= 8 * 1024 * 1024)
          attachments.push({ name: decodeURIComponent(decodeWord(fname.trim())), size: bytes.length, data: bytes.toString('base64') });
      } else if (/text\/plain/i.test(pHead) && !text) {
        let t = enc === 'quoted-printable'
          ? Buffer.from(pBody.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
          : bytes;
        try { text = new TextDecoder(charset).decode(t); } catch { text = t.toString('utf8'); }
      }
    }
    return { text: text.trim(), attachments };
  }
  const enc = (head.match(/Content-Transfer-Encoding:\s*(\S+)/i) || [])[1]?.toLowerCase();
  if (enc === 'base64') body = Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8');
  return { text: body.replace(/<[^>]+>/g, ' ').trim(), attachments };
}

export async function readMessage(box, uid, folder = 'INBOX') {
  await command(box.conn, `SELECT ${q(folder)}`);
  const r = await command(box.conn, `UID FETCH ${Number(uid)} (BODY.PEEK[])`);
  const raw = r.literals[0]?.toString('latin1') || '';
  const head = parseHeaders(Buffer.from(raw, 'latin1').toString('utf8'));
  const { text, attachments } = decodeBody(raw);
  try { await command(box.conn, `UID STORE ${Number(uid)} +FLAGS (\\Seen)`); } catch {}
  return { uid: String(uid), ...head, text, attachments };
}

export async function unseenCount(box, folder = 'INBOX') {
  await select(box, folder);
  const r = await command(box.conn, 'SEARCH UNSEEN');
  const line = r.lines.find(l => l.startsWith('* SEARCH')) || '';
  return line.split(/\s+/).slice(2).filter(Boolean).length;
}

const FLAG_NAMES = { star: '\\Flagged', seen: '\\Seen' };

export async function setFlag(box, uid, flag, on, folder = 'INBOX') {
  const name = FLAG_NAMES[flag];
  if (!name || !Number(uid)) throw new Error('参数不对');
  await select(box, folder);
  await command(box.conn, `UID STORE ${Number(uid)} ${on ? '+' : '-'}FLAGS (${name})`);
  return { ok: true };
}

export async function markAllSeen(box, folder = 'INBOX') {
  await select(box, folder);
  const r = await command(box.conn, 'UID SEARCH UNSEEN');
  const line = r.lines.find(l => l.startsWith('* SEARCH')) || '';
  const uids = line.split(/\s+/).slice(2).filter(Boolean);
  if (uids.length)
    await command(box.conn, `UID STORE ${uids.join(',')} +FLAGS (\\Seen)`);
  return { marked: uids.length };
}
