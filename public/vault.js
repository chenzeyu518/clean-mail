'use strict';
// Encrypted local cache for the message list (headers only, never auth
// codes, never bodies). The AES key is generated on this device and kept
// non-extractable in IndexedDB, so a copy of localStorage alone is
// useless. It does not protect against someone holding the unlocked
// device — the native shell should move this to Keychain/Keystore +
// encrypted SQLite, see docs/ARCHITECTURE.md.
(function (root) {
  const subtle = root.crypto && root.crypto.subtle;

  async function encryptJSON(key, obj) {
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(obj));
    const buf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    return { iv: [...iv], data: [...new Uint8Array(buf)] };
  }
  async function decryptJSON(key, box) {
    const buf = await subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(box.iv) }, key, new Uint8Array(box.data));
    return JSON.parse(new TextDecoder().decode(buf));
  }
  async function makeKey() {
    return subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('cleanmail', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function kv(mode, fn) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function deviceKey() {
    let key = await kv('readonly', s => s.get('cache-key'));
    if (!key) {
      key = await makeKey();
      await kv('readwrite', s => s.put(key, 'cache-key'));
    }
    return key;
  }

  async function saveCache(name, obj) {
    if (!subtle || typeof indexedDB === 'undefined') return false;
    const box = await encryptJSON(await deviceKey(), { at: Date.now(), obj });
    await kv('readwrite', s => s.put(box, 'cache:' + name));
    return true;
  }
  async function loadCache(name) {
    if (!subtle || typeof indexedDB === 'undefined') return null;
    const box = await kv('readonly', s => s.get('cache:' + name));
    if (!box) return null;
    try { return await decryptJSON(await deviceKey(), box); } catch { return null; }
  }
  async function clearCache() {
    if (typeof indexedDB === 'undefined') return;
    const db = await idb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').clear();
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  }

  root.CleanVault = { encryptJSON, decryptJSON, makeKey, saveCache, loadCache, clearCache };
  if (typeof module !== 'undefined') module.exports = root.CleanVault;
})(typeof window !== 'undefined' ? window : globalThis);
