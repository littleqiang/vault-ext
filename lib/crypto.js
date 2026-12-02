// PBKDF2 + AES-GCM 封装。只在 service worker 中使用，页面与内容脚本永远拿不到主密钥。

const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITER = 310000;

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function b64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function unb64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

export async function deriveKey(password, salt, iterations = PBKDF2_ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function exportRawKey(key) {
  return b64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importRawKey(raw) {
  return crypto.subtle.importKey('raw', unb64(raw), { name: 'AES-GCM' }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptJSON(key, obj) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(obj))
  );
  return { iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}

export async function decryptJSON(key, blob) {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(blob.iv) },
    key,
    unb64(blob.ct)
  );
  return JSON.parse(dec.decode(pt));
}
