'use strict';
// Small search syntax, borrowed idea from desktop mail add-ons:
//   from:zhang  subject:报价  is:unread  is:starred  has:attachment  其余词全文匹配
// The leftover words still go to the server as IMAP TEXT search; the
// field filters run locally on whatever came back (also works offline
// on the cached list).
(function (root) {
  function parseQuery(q) {
    const out = { text: '', from: '', subject: '', unread: false, starred: false, attachment: false };
    const rest = [];
    for (const tok of String(q || '').split(/\s+/).filter(Boolean)) {
      const m = tok.match(/^(from|subject|is|has):(.+)$/i);
      if (!m) { rest.push(tok); continue; }
      const [, key, val] = m;
      if (key.toLowerCase() === 'from') out.from = val.toLowerCase();
      else if (key.toLowerCase() === 'subject') out.subject = val.toLowerCase();
      else if (key.toLowerCase() === 'is' && val.toLowerCase() === 'unread') out.unread = true;
      else if (key.toLowerCase() === 'is' && val.toLowerCase() === 'starred') out.starred = true;
      else if (key.toLowerCase() === 'has' && val.toLowerCase() === 'attachment') out.attachment = true;
      else rest.push(tok);
    }
    out.text = rest.join(' ');
    return out;
  }

  function matches(msg, f) {
    if (f.from && !(msg.from || '').toLowerCase().includes(f.from)) return false;
    if (f.subject && !(msg.subject || '').toLowerCase().includes(f.subject)) return false;
    if (f.unread && !msg.unread) return false;
    if (f.starred && !msg.starred) return false;
    if (f.attachment && !(msg.attachments && msg.attachments.length)) return false;
    if (f.text) {
      const hay = ((msg.from || '') + ' ' + (msg.subject || '') + ' ' + (msg.text || '')).toLowerCase();
      if (!f.text.toLowerCase().split(/\s+/).every(w => hay.includes(w))) return false;
    }
    return true;
  }

  root.CleanSearch = { parseQuery, matches };
  if (typeof module !== 'undefined') module.exports = root.CleanSearch;
})(typeof window !== 'undefined' ? window : globalThis);
