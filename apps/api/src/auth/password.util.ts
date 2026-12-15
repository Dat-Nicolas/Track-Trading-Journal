import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const SCRYPT_KEYLEN = 64;
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export const SESSION_COOKIE_NAME = 'tdt_session';

export interface SessionTokenPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = scryptSync(password, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || 'tdt-local-dev-secret-change-in-production-2026';
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf-8');
}

export function signSessionToken(user: { id: string; email: string }, ttlSeconds = TOKEN_TTL_SECONDS): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      iat: now,
      exp: now + ttlSeconds,
    } satisfies SessionTokenPayload),
  );
  const signingInput = `${header}.${payload}`;
  const sig = base64UrlEncode(createHmac('sha256', getJwtSecret()).update(signingInput).digest());
  return `${signingInput}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;

  const expectedSig = base64UrlEncode(
    createHmac('sha256', getJwtSecret()).update(`${header}.${payload}`).digest(),
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as Partial<SessionTokenPayload>;
    if (!parsed.sub || !parsed.email || typeof parsed.exp !== 'number') return null;
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed as SessionTokenPayload;
  } catch {
    return null;
  }
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const raw of pairs) {
    const eqIdx = raw.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = raw.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(raw.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function extractBearerOrCookieToken(headers: {
  authorization?: string;
  cookie?: string;
}): string | null {
  const auth = headers.authorization?.trim();
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim() || null;
  }
  return extractCookieValue(headers.cookie, SESSION_COOKIE_NAME);
}

export function signOAuthState(ttlSeconds = 600): string {
  const payload = base64UrlEncode(
    JSON.stringify({
      nonce: randomBytes(12).toString('hex'),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    }),
  );
  const sig = base64UrlEncode(
    createHmac('sha256', getJwtSecret()).update(`oauth_state.${payload}`).digest(),
  );
  return `${payload}.${sig}`;
}

export function verifyOAuthState(state: string | null | undefined): boolean {
  if (!state || typeof state !== 'string') return false;
  const parts = state.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = base64UrlEncode(
    createHmac('sha256', getJwtSecret()).update(`oauth_state.${payload}`).digest(),
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
