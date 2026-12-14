// Repwell rest alert server.
//
// The app sends: its push subscription and the time the rest ends. At that time the
// server sends an empty Web Push (no payload, so no message encryption is needed) and
// the app's service worker shows "Rest is over". Nothing about workouts is sent here.
//
// One Durable Object ("hub") keeps the VAPID key pair, which it makes on first use, and
// the pending alerts, using a Durable Object alarm to wake at the next due time.

import { DurableObject } from 'cloudflare:workers';

interface Env {
  HUB: DurableObjectNamespace<Hub>;
}

interface Pending {
  device: string;
  endpoint: string;
  at: number;
}

const ALLOWED_ORIGINS = ['https://estoney7.github.io', 'http://localhost:4173', 'http://localhost:5173'];
const MAX_AHEAD_MS = 2 * 3600 * 1000;
const MAX_PENDING = 200;

function cors(origin: string | null): Record<string, string> {
  const ok = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': ok,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req.headers.get('Origin'));
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const hub = env.HUB.get(env.HUB.idFromName('hub'));
    try {
      if (req.method === 'GET' && url.pathname === '/key') return json({ publicKey: await hub.publicKey() }, 200, h);
      if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'repwell-push' }, 200, h);
      if (req.method === 'POST' && (url.pathname === '/schedule' || url.pathname === '/cancel' || url.pathname === '/test')) {
        const body = (await req.json()) as { device?: string; endpoint?: string; at?: number };
        const device = typeof body.device === 'string' ? body.device.slice(0, 64) : '';
        if (!device) return json({ error: 'device missing' }, 400, h);
        if (url.pathname === '/cancel') {
          await hub.cancel(device);
          return json({ ok: true }, 200, h);
        }
        const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
        if (!isPushEndpoint(endpoint)) return json({ error: 'bad endpoint' }, 400, h);
        if (url.pathname === '/test') {
          const status = await hub.sendNow(endpoint);
          return json({ ok: status >= 200 && status < 300, status }, 200, h);
        }
        const at = Number(body.at);
        if (!Number.isFinite(at) || at < Date.now() - 60_000 || at > Date.now() + MAX_AHEAD_MS) return json({ error: 'bad time' }, 400, h);
        await hub.schedule({ device, endpoint, at });
        return json({ ok: true }, 200, h);
      }
      return json({ error: 'not found' }, 404, h);
    } catch (e) {
      return json({ error: String(e) }, 500, h);
    }
  }
};

/** Only real push services: Apple, Google, Mozilla, Microsoft. */
export function isPushEndpoint(s: string): boolean {
  try {
    const u = new URL(s);
    return (
      u.protocol === 'https:' &&
      /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

export class Hub extends DurableObject<Env> {
  private async keys(): Promise<{ publicKey: string; privateJwk: JsonWebKey }> {
    const stored = await this.ctx.storage.get<{ publicKey: string; privateJwk: JsonWebKey }>('vapid');
    if (stored) return stored;
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
    const privateJwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
    const keys = { publicKey: b64url(new Uint8Array(raw)), privateJwk };
    await this.ctx.storage.put('vapid', keys);
    return keys;
  }

  async publicKey(): Promise<string> {
    return (await this.keys()).publicKey;
  }

  private async pending(): Promise<Pending[]> {
    return (await this.ctx.storage.get<Pending[]>('pending')) ?? [];
  }

  private async save(list: Pending[]) {
    await this.ctx.storage.put('pending', list);
    if (list.length) await this.ctx.storage.setAlarm(Math.min(...list.map((p) => p.at)));
    else await this.ctx.storage.deleteAlarm();
  }

  /** One pending alert per device: a new rest replaces the old one. */
  async schedule(p: Pending) {
    const list = (await this.pending()).filter((x) => x.device !== p.device);
    list.push(p);
    list.sort((a, b) => a.at - b.at);
    await this.save(list.slice(-MAX_PENDING));
  }

  async cancel(device: string) {
    await this.save((await this.pending()).filter((x) => x.device !== device));
  }

  async sendNow(endpoint: string): Promise<number> {
    return sendPush(endpoint, await this.keys());
  }

  async alarm() {
    const now = Date.now();
    const list = await this.pending();
    const due = list.filter((p) => p.at <= now + 500);
    const keys = await this.keys();
    await Promise.all(due.map((p) => sendPush(p.endpoint, keys).catch(() => 0)));
    await this.save(list.filter((p) => p.at > now + 500));
  }
}

/** Sends an empty push with VAPID authentication (RFC 8292). */
export async function sendPush(endpoint: string, keys: { publicKey: string; privateJwk: JsonWebKey }): Promise<number> {
  const aud = new URL(endpoint).origin;
  const jwt = await vapidJwt(aud, keys.privateJwk);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
      TTL: '120',
      Urgency: 'high',
      'Content-Length': '0'
    }
  });
  return res.status;
}

export async function vapidJwt(aud: string, privateJwk: JsonWebKey): Promise<string> {
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://estoney7.github.io/Repwell/' })));
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  // WebCrypto returns the raw r||s signature that JWT ES256 expects.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(new Uint8Array(sig))}`;
}

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
