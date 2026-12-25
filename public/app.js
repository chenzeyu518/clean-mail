'use strict';
// Clean Mail client. Account addresses persist locally; auth codes never
// do — each connected account holds a session token in memory only, and
// the server keeps the code in RAM for 30 minutes. Several accounts can
// be connected at once and read as one merged inbox.
const $ = id => document.getElementById(id);
const demo = [
  { uid: 'd1', account: '演示', from: '示例 <demo@example.com>', subject: '欢迎使用清邮', date: '今天', unread: true, starred: false,
    text: '这是演示邮件。点右上角「＋账号」，用网易/QQ 授权码或 Gmail 接真实邮箱。\n\n界面就这么干净：没有广告，没有资讯流。', attachments: [] },
  { uid: 'd2', account: '演示', from: 'PayPal 安全中心 <notice@qq.com>', subject: '账户冻结，立即验证', date: '昨天', unread: false, starred: false,
    text: '演示：这封是故意做得像钓鱼信，列表上会挂「可疑」标记——判断在本地做，不联网。', attachments: [] },
  { uid: 'd3', account: '演示', from: '订单 <shop@example.com>', subject: '你的包裹已发货', date: '昨天', unread: false, starred: true,
    text: '演示：星标、置顶、搜索语法（from: / is:unread / is:starred）、多账号聚合都能点。', attachments: [] },
];
let accounts = JSON.parse(localStorage.getItem('cm-accounts') || '[]'); // [{provider,email}]
const sessions = new Map(); // email -> {provider, token}
let view = 'demo'; // 'demo' | 'all' | email
let messages = demo;
let pins = new Set(JSON.parse(localStorage.getItem('cm-pins') || '[]'));
let lastQuery = '';

function saveAccounts() { localStorage.setItem('cm-accounts', JSON.stringify(accounts)); }
function savePins() { localStorage.setItem('cm-pins', JSON.stringify([...pins])); }
function status(t) { $('status').textContent = t; }
function msgId(m) { return [m.account, m.folder || 'INBOX', m.uidValidity || '', m.uid].join('|'); }
function when(m) { const t = Date.parse(m.date); return Number.isNaN(t) ? 0 : t; }

// --- theme: system / light / dark ---
const THEMES = ['system', 'light', 'dark'];
let theme = localStorage.getItem('cm-theme') || 'system';
function applyTheme() {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  $('themeBtn').textContent = '主题·' + ({ system: '跟随', light: '浅色', dark: '深色' })[theme];
}
$('themeBtn').onclick = () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  localStorage.setItem('cm-theme', theme); applyTheme();
};

// --- provider auto-detect from the address ---
const DOMAIN_PROVIDER = {
  '163.com': 'netease', '126.com': 'netease126', 'yeah.net': 'yeah',
  'qq.com': 'qq', 'foxmail.com': 'foxmail', 'gmail.com': 'gmail', 'googlemail.com': 'gmail',
  'outlook.com': 'outlook', 'hotmail.com': 'outlook', 'live.com': 'outlook',
  'yahoo.com': 'yahoo', 'icloud.com': 'icloud', 'me.com': 'icloud', '139.com': 'mail139', 'aliyun.com': 'aliyunPersonal',
};
$('email').oninput = e => {
  const domain = e.target.value.trim().toLowerCase().split('@')[1] || '';
  const hit = DOMAIN_PROVIDER[domain];
  if (hit) { $('provider').value = hit; $('detectHint').textContent = '已认出：' + domain + '，服务器地址自动填好。'; }
  else if (domain) $('detectHint').textContent = '没认出 ' + domain + '，在上面手动选类型（企业邮多半是阿里云）。';
};

function renderAccounts() {
  const nav = $('accounts'); nav.innerHTML = '';
  const add = (label, key, onclick, connected) => {
    const b = document.createElement('button');
    b.textContent = label + (connected ? ' ●' : '');
    if (connected) b.title = '已连接';
    b.className = view === key ? 'on' : '';
    b.onclick = onclick; nav.append(b);
  };
  add('演示收件箱', 'demo', () => { view = 'demo'; messages = demo; renderAll(); status('演示数据。'); });
  if (accounts.length > 1)
    add('全部收件箱', 'all', () => { view = 'all'; renderAccounts(); loadMessages(lastQuery); },
      [...sessions.keys()].length > 0);
  for (const a of accounts)
    add(a.email, a.email, () => {
      if (sessions.has(a.email)) { view = a.email; renderAccounts(); loadMessages(lastQuery); }
      else reconnect(a);
    }, sessions.has(a.email));
  const clear = document.createElement('button');
  clear.textContent = '清除本地缓存';
  clear.onclick = async () => { await CleanVault.clearCache(); pins.clear(); savePins(); status('本地缓存和置顶已清。'); renderList(); };
  nav.append(clear);
}

function sorted(list) {
  return [...list].sort((a, b) =>
    (pins.has(msgId(b)) - pins.has(msgId(a))) || (when(b) - when(a)));
}

function renderList() {
  const ul = $('messages'); ul.innerHTML = '';
  for (const m of sorted(messages)) {
    const li = document.createElement('li');
    if (m.unread) li.className = 'unread';
    const risk = CleanRisk.senderRisk(m);
    li.innerHTML = '<div class="rowbtns"><button data-act="pin" title="置顶（只在本机）">📌</button>' +
      '<button data-act="star" title="星标（同步到邮箱）">★</button></div>' +
      '<div class="from"></div><div class="subj"></div><div class="date"></div>';
    li.querySelector('.from').textContent = m.from;
    if (risk.level !== '正常') {
      const badge = document.createElement('span');
      badge.className = 'badge ' + risk.level; badge.textContent = risk.level;
      badge.title = risk.reasons.join('；');
      li.querySelector('.from').append(badge);
    }
    li.querySelector('.subj').textContent = m.subject;
    li.querySelector('.date').textContent =
      (view === 'all' ? m.account + ' · ' : '') + (m.date || '');
    const [pinBtn, starBtn] = li.querySelectorAll('.rowbtns button');
    pinBtn.className = pins.has(msgId(m)) ? 'on' : '';
    starBtn.className = m.starred ? 'on' : '';
    pinBtn.onclick = ev => {
      ev.stopPropagation();
      pins.has(msgId(m)) ? pins.delete(msgId(m)) : pins.add(msgId(m));
      savePins(); renderList();
    };
    starBtn.onclick = ev => { ev.stopPropagation(); toggleStar(m); };
    li.onclick = () => openMessage(m);
    ul.append(li);
  }
  if (!messages.length) ul.innerHTML = '<li class="empty">没有邮件。</li>';
}
function renderAll() { renderAccounts(); renderList(); }

async function api(path, opts = {}, token) {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('请求失败 ' + r.status));
  return data;
}

async function fetchAccount(email, filter) {
  const s = sessions.get(email);
  const data = await api('/api/messages?limit=30' +
    (filter.text ? '&q=' + encodeURIComponent(filter.text) : ''), {}, s.token);
  const list = (data.messages||[]).map(m => ({ ...m, account: email, uidValidity: data.uidValidity }));
  CleanVault.saveCache(email, list).catch(() => {});
  return { list, total: data.total };
}

async function loadMessages(q = '') {
  lastQuery = q;
  const filter = CleanSearch.parseQuery(q);
  if (view === 'demo') {
    messages = demo.filter(m => CleanSearch.matches(m, filter));
    renderList(); return;
  }
  const targets = view === 'all' ? [...sessions.keys()] : [view];
  if (!targets.length) { status('先连接账号。'); return; }
  status('正在拉邮件…');
  const settled = await Promise.allSettled(targets.map(e => fetchAccount(e, filter)));
  let merged = [], notes = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      merged.push(...r.value.list);
      notes.push(targets[i] + ' 共 ' + r.value.total + ' 封');
    } else notes.push(targets[i] + ' 拉取失败：' + r.reason.message);
  });
  if (!merged.length && settled.every(r => r.status === 'rejected')) {
    // Offline or sessions expired: fall back to the encrypted cache.
    for (const e of targets) {
      const cached = await CleanVault.loadCache(e).catch(() => null);
      if (cached) merged.push(...cached.obj);
    }
    if (merged.length) notes.push('显示的是本地加密缓存，可能不是最新');
  }
  messages = merged.filter(m => CleanSearch.matches(m, filter));
  status(notes.join(' · '));
  renderList();
}

async function toggleStar(m) {
  const on = !m.starred;
  if (view === 'demo' || !sessions.has(m.account)) { m.starred = on; renderList(); return; }
  try {
    await api('/api/flag', { method: 'POST',
      body: JSON.stringify({ uid: m.uid, flag: 'star', on }) }, sessions.get(m.account).token);
    m.starred = on; renderList();
  } catch (e) { status('星标失败：' + e.message); }
}

$('readAll').onclick = async () => {
  if (view === 'demo') { demo.forEach(m => m.unread = false); renderList(); return; }
  const targets = view === 'all' ? [...sessions.keys()] : [view];
  let marked = 0;
  for (const e of targets) {
    if (!sessions.has(e)) continue;
    try {
      const r = await api('/api/read-all', { method: 'POST', body: '{}' }, sessions.get(e).token);
      marked += r.marked;
    } catch (err) { status(e + ' 标已读失败：' + err.message); }
  }
  messages.forEach(m => m.unread = false);
  status('已标 ' + marked + ' 封为已读。');
  renderList();
};

async function openMessage(m) {
  const reader = $('reader');
  if (view === 'demo' || !sessions.has(m.account)) return show(m, m);
  reader.innerHTML = '<p class="empty">正在打开…</p>';
  try {
    const full = await api('/api/message?uid=' + encodeURIComponent(m.uid), {},
      sessions.get(m.account).token);
    m.unread = false; renderList();
    show({ ...m, ...full }, m);
  } catch (e) { reader.textContent = '打开失败：' + e.message; }
}
function show(m, head) {
  const reader = $('reader');
  reader.innerHTML = '<h2></h2><div class="meta"></div><div class="risk" hidden></div><div class="body"></div><div class="atts"></div>';
  reader.querySelector('h2').textContent = m.subject;
  reader.querySelector('.meta').textContent =
    m.from + ' · ' + (m.date || '') + (head.account ? ' · 收件账号 ' + head.account : '');
  const risk = CleanRisk.senderRisk(head);
  if (risk.level !== '正常') {
    const box = reader.querySelector('.risk');
    box.hidden = false;
    box.textContent = '本地发件人提示（' + risk.level + '）：' + risk.reasons.join('；') +
      '。别点里面的链接，先去官网核对。';
  }
  reader.querySelector('.body').textContent = m.text || '(空)';
  const atts = reader.querySelector('.atts');
  for (const a of m.attachments || []) {
    const link = document.createElement('a');
    link.textContent = '⬇ ' + a.name + ' (' + Math.round(a.size / 1024) + ' KB)';
    link.href = 'data:application/octet-stream;base64,' + a.data;
    link.download = a.name; link.style.display = 'block'; link.style.marginTop = '8px';
    atts.append(link);
  }
}

function reconnect(a) {
  $('provider').value = a.provider; $('email').value = a.email; $('authCode').value = '';
  $('accountDlg').showModal();
  status('输入 ' + a.email + ' 的授权码重新连接（不保存）。');
}

$('addAccount').onclick = () => {
  $('gmailHint').textContent = 'Gmail 用应用专用密码连接（先开两步验证）；OAuth 登录还没做完。Outlook 微软已停用密码登录，暂时接不了。';
  $('accountDlg').showModal();
};
$('connectBtn').onclick = async ev => {
  ev.preventDefault();
  const provider = $('provider').value, email = $('email').value.trim(), authCode = $('authCode').value;
  if (!email || !authCode) return;
  status('正在连接 ' + email + '…');
  try {
    const { token } = await api('/api/connect',
      { method: 'POST', body: JSON.stringify({ provider, email, authCode }) });
    sessions.set(email, { provider, token });
    if (!accounts.some(a => a.email === email)) { accounts.push({ provider, email }); saveAccounts(); }
    $('authCode').value = '';
    $('accountDlg').close();
    view = sessions.size > 1 ? 'all' : email;
    renderAccounts(); loadMessages(lastQuery); pollUnseen();
    flushOutbox();
  } catch (e) { status('连接失败：' + e.message); }
};

let searchTimer;
$('search').oninput = e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadMessages(e.target.value.trim()), 400);
};

// --- compose + offline outbox (text only; attachments need a live send) ---
function outbox() { return JSON.parse(localStorage.getItem('cm-outbox') || '[]'); }
function saveOutbox(list) { localStorage.setItem('cm-outbox', JSON.stringify(list)); }
async function flushOutbox() {
  const queue = outbox(); if (!queue.length) return;
  const left = [];
  for (const item of queue) {
    const s = sessions.get(item.from);
    if (!s) { left.push(item); continue; }
    try {
      await api('/api/send', { method: 'POST', body: JSON.stringify(item) }, s.token);
      status('离线队列里的一封已发出：' + (item.subject || '(无主题)'));
    } catch { left.push(item); }
  }
  saveOutbox(left);
}
$('composeBtn').onclick = () => {
  const sel = $('fromAccount'); sel.innerHTML = '';
  for (const email of sessions.keys()) {
    const o = document.createElement('option'); o.value = email; o.textContent = email; sel.append(o);
  }
  if (view !== 'all' && view !== 'demo' && sessions.has(view)) sel.value = view;
  const queued = outbox().length;
  $('outboxHint').textContent = queued ? '离线队列里还有 ' + queued + ' 封没发，连接对应账号后自动重试。' : '';
  $('composeDlg').showModal();
};
$('sendBtn').onclick = async ev => {
  ev.preventDefault();
  const from = $('fromAccount').value;
  if (!from || !sessions.has(from)) { status('先连接一个真实账号再发信。'); $('composeDlg').close(); return; }
  const mail = { from, to: $('to').value.trim(), subject: $('subject').value, text: $('text').value };
  const attachments = [];
  for (const f of $('files').files) {
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = ''; buf.forEach(b => bin += String.fromCharCode(b));
    attachments.push({ name: f.name, data: btoa(bin) });
  }
  status('正在发送…');
  try {
    await api('/api/send', { method: 'POST', body: JSON.stringify({ ...mail, attachments }) },
      sessions.get(from).token);
    status('已发送。'); $('composeDlg').close();
  } catch (e) {
    if (attachments.length) { status('发送失败：' + e.message + '（带附件不进离线队列）'); return; }
    saveOutbox([...outbox(), mail]);
    status('没发出去，已存离线队列，连接恢复后自动重试。');
    $('composeDlg').close();
  }
};

// New-mail nudge while the app is open, across every connected account.
// Real background push needs APNs/FCM relay — see docs/RELEASE.md.
const lastUnseen = new Map();
let polling = false;
async function pollUnseen() {
  if (polling) return; polling = true;
  for (const [email, s] of sessions) {
    try {
      const { unseen } = await api('/api/unseen', {}, s.token);
      if (lastUnseen.has(email) && unseen > lastUnseen.get(email) &&
          'Notification' in window && Notification.permission === 'granted')
        new Notification('清邮', { body: email + ' 有 ' + unseen + ' 封未读邮件' });
      lastUnseen.set(email, unseen);
    } catch {}
  }
  polling = false;
  if (sessions.size) setTimeout(pollUnseen, 60000);
}
if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
applyTheme();
renderAll();
