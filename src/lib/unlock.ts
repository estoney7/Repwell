/**
 * Locked programs: a program file encrypted with an unlock code, so it can sit on the
 * public site without being readable. AES-GCM 256 with a key derived from the code by
 * PBKDF2-SHA256. Codes are normalised (case, spaces and dashes ignored) so they are easy to type.
 */
export interface LockedFile {
  format: 'repwell-locked';
  v: 1;
  name: string;
  iter: number;
  salt: string;
  iv: string;
  data: string;
}

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function normaliseCode(code: string) {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function key(code: string, salt: Uint8Array<ArrayBuffer>, iter: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normaliseCode(code)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lock(name: string, text: string, code: string, iter = 250000): Promise<LockedFile> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(code, salt, iter), enc.encode(text)));
  let data = '';
  for (let i = 0; i < ct.length; i += 0x8000) data += String.fromCharCode(...ct.subarray(i, i + 0x8000));
  return { format: 'repwell-locked', v: 1, name, iter, salt: b64(salt), iv: b64(iv), data: btoa(data) };
}

export class WrongCode extends Error {}

export async function unlock(file: LockedFile, code: string): Promise<string> {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, await key(code, unb64(file.salt), file.iter), unb64(file.data));
    return new TextDecoder().decode(pt);
  } catch {
    throw new WrongCode('That code did not work. Check the spelling and try again.');
  }
}

/** Locked programs shipped with the site. */
export const LOCKED_PROGRAMS = ['programs/program-1.json'];
