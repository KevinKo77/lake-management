/** Canonical JSON (sorted keys, no whitespace) and SHA-256 (Web Crypto: same result in Node ≥ 19 and browsers). */
export const canonical = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v));
export async function sha256(text) {
  const b = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
