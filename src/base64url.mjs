export function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let b64;
  if (typeof globalThis.btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    b64 = globalThis.btoa(bin);
  } else {
    b64 = Buffer.from(bytes).toString('base64');
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(b64url, maxLength) {
  if (typeof b64url !== 'string' || !b64url || b64url.length > maxLength || !/^[A-Za-z0-9\-_]+$/.test(b64url)) {
    return null;
  }
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  try {
    let bytes;
    if (typeof globalThis.atob === 'function') {
      const bin = globalThis.atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = Buffer.from(b64, 'base64');
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}
