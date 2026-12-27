// Web Push Gateway — Misericordia di Marineo
// RFC 8291 (AES128GCM) + RFC 8292 (VAPID). Secrets stay on the Worker.
const te = new TextEncoder();
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function unb64(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw Error('Invalid base64url');
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
}

function concat(...xs) {
  const a = new Uint8Array(xs.reduce((n, x) => n + x.length, 0));
  let offset = 0;
  for (const x of xs) {
    a.set(x, offset);
    offset += x.length;
  }
  return a;
}

async function hkdf(ikm, salt, info, n) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, key, n * 8));
}

function endpointURL(s) {
  if (typeof s !== 'string' || s.length > 2048) throw Error('Invalid endpoint');
  const u = new URL(s);
  const h = u.hostname;
  const allowed = h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' ||
    h === 'web.push.apple.com' || h.endsWith('.push.apple.com');
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || !allowed)
    throw Error('Unsupported push provider');
  return u;
}

async function encrypt(subscription, payload) {
  const ua = unb64(subscription.keys.p256dh);
  const auth = unb64(subscription.keys.auth);
  if (ua.length !== 65 || ua[0] !== 4 || auth.length !== 16)
    throw Error('Invalid subscription keys');
  const algorithm = { name: 'ECDH', namedCurve: 'P-256' };
  const peer = await crypto.subtle.importKey('raw', ua, algorithm, false, []);
  const pair = /** @type {CryptoKeyPair} */ (
    await crypto.subtle.generateKey(algorithm, true, ['deriveBits']));
  const pub = new Uint8Array(/** @type {ArrayBuffer} */ (
    await crypto.subtle.exportKey('raw', pair.publicKey)));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    /** @type {any} */ ({ name: 'ECDH', public: peer }), pair.privateKey, 256));
  const ikm = await hkdf(shared, auth, concat(te.encode('WebPush: info\0'), ua, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, te.encode('Content-Encoding: nonce\0'), 12);
  const plain = concat(te.encode(JSON.stringify(payload)), new Uint8Array([2]));
  if (plain.length > 3993) throw Error('Payload too large');
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, key, plain));
  return concat(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, cipher);
}

async function vapid(env, aud) {
  const pub = unb64(env.VAPID_PUBLIC_KEY);
  const priv = unb64(env.VAPID_PRIVATE_KEY);
  if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32 ||
      !/^(?:https:\/\/|mailto:)/.test(env.VAPID_SUBJECT || ''))
    throw Error('Invalid VAPID configuration');
  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)),
    d: b64(priv), ext: true
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = b64(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(te.encode(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 3600, sub: env.VAPID_SUBJECT
  })));
  const jwt = header + '.' + claims;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(jwt));
  return 'vapid t=' + jwt + '.' + b64(sig) + ', k=' + env.VAPID_PUBLIC_KEY;
}

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function authorized(request, env) {
  if (!/^[a-f0-9]{64}$/i.test(env.PUSH_TOKEN || '')) return false;
  const a = await crypto.subtle.digest('SHA-256', te.encode(request.headers.get('Authorization') || ''));
  const b = await crypto.subtle.digest('SHA-256', te.encode('Bearer ' + env.PUSH_TOKEN));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/send')
      return json({ ok: false, error: 'Not found' }, 404);
    if (!await authorized(request, env))
      return json({ ok: false, error: 'Unauthorized' }, 401);

    let stage = 'request';
    try {
      const text = await request.text();
      if (text.length > 10000) return json({ ok: false, error: 'Request too large' }, 413);
      const { subscription, payload } = JSON.parse(text);
      stage = 'endpoint';
      const endpoint = endpointURL(subscription.endpoint);
      if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string')
        return json({ ok: false, error: 'Invalid payload' }, 400);
      const message = {
        title: payload.title.slice(0, 100),
        body: payload.body.slice(0, 500),
        tag: typeof payload.tag === 'string' ? payload.tag.slice(0, 80) : 'turni',
        tab: ['avvisi','radio'].includes(payload.tab) ? payload.tab : 'turni'
      };
      stage = 'encryption';
      const body = await encrypt(subscription, message);
      stage = 'vapid';
      const authorization = await vapid(env, endpoint.origin);
      stage = 'delivery';
      const result = await fetch(endpoint.href, {
        method: 'POST', redirect: 'manual',
        headers: {
          Authorization: authorization,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: message.tab === 'radio' ? '120' : '3600',
          Urgency: 'normal'
        },
        body
      });
      console.log('Web Push delivery:', endpoint.hostname, 'HTTP', result.status);
      return json({ ok: result.ok, status: result.status,
        expired: result.status === 404 || result.status === 410 });
    } catch (e) {
      console.error('Web Push error:', 'Stage:', stage, e.name);
      return json({ ok: false, error: 'Push gateway error', stage }, 400);
    }
  }
};
