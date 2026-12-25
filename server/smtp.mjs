// SMTP over TLS (465) with AUTH LOGIN. Attachments as base64 parts.
import tls from 'node:tls';

const HOSTS = {
  netease: 'smtp.163.com', netease126: 'smtp.126.com', yeah: 'smtp.yeah.net',
  qq: 'smtp.qq.com', foxmail: 'smtp.qq.com', exmail: 'smtp.exmail.qq.com', gmail: 'smtp.gmail.com',
  outlook: 'smtp.office365.com', yahoo: 'smtp.mail.yahoo.com',
  icloud: 'smtp.mail.me.com', mail139: 'smtp.139.com', aliyun: 'smtp.qiye.aliyun.com', aliyunPersonal: 'smtp.aliyun.com',
};

export function sendMail({ provider, smtpHost, email, authCode, to, subject, text, attachments = [] }) {
  const h = smtpHost || HOSTS[provider];
  if (!h) return Promise.reject(new Error('未知邮箱服务商'));
  return new Promise((resolve, reject) => {
    const sock = tls.connect(465, h, { servername: h });
    sock.setTimeout(20000, () => sock.destroy(new Error('发送超时')));
    let buf = ''; const queue = [];
    const steps = [
      null, // greeting
      'EHLO cleanmail.local',
      'AUTH LOGIN',
      Buffer.from(email).toString('base64'),
      Buffer.from(authCode).toString('base64'),
      `MAIL FROM:<${email}>`,
      `RCPT TO:<${to}>`,
      'DATA',
      buildMessage({ email, to, subject, text, attachments }) + '\r\n.',
      'QUIT',
    ];
    let i = 0;
    sock.on('data', d => {
      buf += d.toString('utf8');
      const lines = buf.split('\r\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!/^\d{3} /.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (code >= 400) { sock.destroy(); return reject(new Error(line)); }
        i++;
        if (i >= steps.length) { sock.end(); return resolve({ ok: true }); }
        if (steps[i]) sock.write(steps[i] + '\r\n');
      }
    });
    sock.on('error', reject);
  });
}

function encSubject(s) {
  return /^[\x00-\x7f]*$/.test(s) ? s : '=?UTF-8?B?' + Buffer.from(s).toString('base64') + '?=';
}

function buildMessage({ email, to, subject, text, attachments }) {
  const head = [
    `From: <${email}>`, `To: <${to}>`, `Subject: ${encSubject(subject || '')}`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0',
  ];
  if (!attachments.length) {
    return [...head, 'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64', '',
      Buffer.from(text || '').toString('base64').replace(/(.{76})/g, '$1\r\n')].join('\r\n');
  }
  const b = 'cm' + Date.now().toString(36);
  const parts = [
    `--${b}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(text || '').toString('base64'),
  ];
  for (const a of attachments) {
    parts.push(`--${b}`, `Content-Type: application/octet-stream; name="${a.name}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${a.name}"`, '',
      String(a.data).replace(/(.{76})/g, '$1\r\n'));
  }
  parts.push(`--${b}--`);
  return [...head, `Content-Type: multipart/mixed; boundary="${b}"`, '', ...parts].join('\r\n');
}
