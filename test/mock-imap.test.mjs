// Runs the real IMAP client against a fake server on an ephemeral port
// (993 is privileged and CI runners may refuse to bind it).
// Needs a self-signed cert: see test/run.sh. Client skips verify only here
// via NODE_TLS_REJECT_UNAUTHORIZED=0 set by run.sh.
import tls from 'node:tls';
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
import { openMailbox, closeMailbox, listMessages, readMessage, unseenCount, setFlag, markAllSeen } from '../server/imap.mjs';

const RAW = [
  'From: =?UTF-8?B?' + Buffer.from('张三').toString('base64') + '?= <zhang@example.com>',
  'Subject: =?UTF-8?B?' + Buffer.from('报价单').toString('base64') + '?=',
  'Date: Thu, 24 Dec 2026 20:00:00 +0800',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="bb"',
  '',
  '--bb',
  'Content-Type: text/plain; charset=utf-8',
  '',
  '附件是报价，请查收。',
  '--bb',
  'Content-Type: application/octet-stream; name="quote.txt"',
  'Content-Transfer-Encoding: base64',
  'Content-Disposition: attachment; filename="quote.txt"',
  '',
  Buffer.from('price: 100').toString('base64'),
  '--bb--',
  '',
].join('\r\n');
const HEAD = RAW.split('\r\n\r\n')[0] + '\r\n\r\n';

const server = tls.createServer(
  { key: readFileSync(new URL('./key.pem', import.meta.url)),
    cert: readFileSync(new URL('./cert.pem', import.meta.url)) },
  sock => {
    sock.write('* OK mock ready\r\n');
    let buf = '';
    sock.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const [tag, ...rest] = line.split(' '); const cmd = rest.join(' ');
        if (cmd.startsWith('LOGIN')) sock.write(`${tag} OK logged in\r\n`);
        else if (cmd.startsWith('ID')) sock.write(`* ID ("name" "mock")\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('SELECT')) sock.write(`* 1 EXISTS\r\n* OK [UIDVALIDITY 777] UIDs valid\r\n${tag} OK selected\r\n`);
        else if (cmd.startsWith('UID SEARCH UNSEEN')) sock.write(`* SEARCH 42\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('SEARCH UNSEEN')) sock.write(`* SEARCH 1\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('SEARCH')) sock.write(`* SEARCH 1\r\n${tag} OK\r\n`);
        else if (cmd.includes('HEADER.FIELDS'))
          sock.write(`* 1 FETCH (UID 42 FLAGS () INTERNALDATE "24-Dec-2026" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {${Buffer.byteLength(HEAD)}}\r\n${HEAD})\r\n${tag} OK\r\n`);
        else if (cmd.includes('BODY.PEEK[]'))
          sock.write(`* 1 FETCH (UID 42 BODY[] {${Buffer.byteLength(RAW)}}\r\n${RAW})\r\n${tag} OK\r\n`);
        else if (cmd.startsWith('UID STORE')) sock.write(`${tag} OK\r\n`);
        else if (cmd.startsWith('LOGOUT')) { sock.write(`* BYE\r\n${tag} OK\r\n`); sock.end(); }
        else sock.write(`${tag} OK\r\n`);
      }
    });
  });

await new Promise(r => server.listen(0, '127.0.0.1', r));
try {
  const box = await openMailbox({ provider: 'netease', host: '127.0.0.1', email: 'a@163.com', authCode: 'test-code', port: server.address().port });
  const list = await listMessages(box, {});
  assert.equal(list.total, 1);
  assert.equal(list.messages[0].uid, '42');
  assert.match(list.messages[0].from, /张三/);
  assert.equal(list.messages[0].subject, '报价单');
  assert.equal(list.messages[0].unread, true);
  const msg = await readMessage(box, '42');
  assert.match(msg.text, /附件是报价/);
  assert.equal(msg.attachments.length, 1);
  assert.equal(Buffer.from(msg.attachments[0].data, 'base64').toString(), 'price: 100');
  assert.equal(list.uidValidity, '777');
  assert.equal(await unseenCount(box), 1);
  await setFlag(box, '42', 'star', true);
  assert.deepEqual(await markAllSeen(box), { marked: 1 });
  await assert.rejects(setFlag(box, '42', 'bogus', true));
  await closeMailbox(box);
  console.log('mock IMAP test: PASS (login/list/read/attachment/unseen/flag/read-all)');
} finally { server.close(); }
