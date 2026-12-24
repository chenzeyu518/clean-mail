// Pure-logic tests for the client helpers (risk / search / vault crypto).
// The browser files attach to globalThis and also export via module.exports
// when present; load them through vm so the same bytes run here.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

function load(file) {
  const ctx = vm.createContext({ console, crypto, TextEncoder, TextDecoder, module: { exports: {} } });
  vm.runInContext(readFileSync(new URL('../public/' + file, import.meta.url), 'utf8'), ctx);
  return ctx.module.exports;
}
const risk = load('risk.js');
const search = load('search.js');
const vault = load('vault.js');

// Risk: brand display name from a free mailbox + urgency = 可疑.
assert.equal(risk.senderRisk(
  { from: 'PayPal 安全中心 <notice@qq.com>', subject: '账户冻结，立即验证' }).level, '可疑');
assert.equal(risk.senderRisk(
  { from: '张三 <zhang@company.com>', subject: '报价单' }).level, '正常');
assert.equal(risk.senderRisk(
  { from: 'x <a@xn--pypal-4ve.com>', subject: 'hi' }).level, '关注');

// Search syntax.
const f = search.parseQuery('from:zhang is:unread 报价');
assert.equal(f.from, 'zhang'); assert.equal(f.unread, true); assert.equal(f.text, '报价');
assert.equal(search.matches(
  { from: 'Zhang <z@x.com>', subject: '报价单', unread: true }, f), true);
assert.equal(search.matches(
  { from: 'Li <l@x.com>', subject: '报价单', unread: true }, f), false);
assert.equal(search.matches(
  { from: 'Zhang <z@x.com>', subject: '报价单', unread: false }, f), false);

// Vault: round-trip, and ciphertext does not contain the plaintext.
const key = await vault.makeKey();
const box = await vault.encryptJSON(key, [{ subject: '秘密报价' }]);
assert.ok(!JSON.stringify(box).includes('秘密'));
assert.deepEqual(await vault.decryptJSON(key, box), [{ subject: '秘密报价' }]);
const other = await vault.makeKey();
await assert.rejects(vault.decryptJSON(other, box));

console.log('units test: PASS (risk/search/vault)');
