import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type BinaryLike,
} from "node:crypto";
import type { NextRequest } from "next/server";

export const SESSION_COOKIE = "synapse_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

const SCRYPT_KEYLEN = 64;

function scryptAsync(password: BinaryLike, salt: BinaryLike, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Constant-time string comparison that does not leak length. */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Produce `scrypt:<saltHex>:<hashHex>` for OWNER_PASSWORD_HASH. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, SCRYPT_KEYLEN);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.trim().split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, hashHex] = parts;
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) return false;
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length === 0) return false;
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Check owner credentials against OWNER_USERNAME / OWNER_PASSWORD_HASH. */
export async function verifyOwnerCredentials(username: string, password: string): Promise<boolean> {
  const ownerUsername = process.env.OWNER_USERNAME;
  const ownerHash = process.env.OWNER_PASSWORD_HASH;
  if (!ownerUsername || !ownerHash) {
    throw new Error("Owner auth is not configured: set OWNER_USERNAME and OWNER_PASSWORD_HASH.");
  }
  // Always run scrypt so a wrong username costs the same time as a wrong password.
  const passwordOk = await verifyPassword(password, ownerHash);
  const usernameOk = safeEqual(username, ownerUsername);
  return usernameOk && passwordOk;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is missing or too short (need at least 16 characters).");
  }
  return secret;
}

function sign(payload: string): string {
  return createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
}

type SessionPayload = { u: string; exp: number };

/** Token format: base64url(JSON {u, exp}) + "." + base64url(HMAC-SHA256). */
export function createSessionToken(username: string, maxAgeSeconds = SESSION_MAX_AGE_SECONDS): string {
  const payload: SessionPayload = {
    u: username,
    exp: Math.floor(Date.now() / 1000) + maxAgeSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

/** Returns the username for a valid, unexpired token, otherwise null. */
export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);

  const expected = Buffer.from(sign(encoded));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (typeof payload.u !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    const ownerUsername = process.env.OWNER_USERNAME;
    if (ownerUsername && payload.u !== ownerUsername) return null;
    return payload.u;
  } catch {
    return null;
  }
}

/**
 * Public demo mode: when SYNAPSE_PUBLIC_DEMO=1 the dashboard is open to
 * anyone with the link, no login. Off by default; only enable on a demo
 * deployment with throwaway data, never on a private instance.
 */
export function isPublicDemo(): boolean {
  return process.env.SYNAPSE_PUBLIC_DEMO === "1";
}

/** Username of the logged-in owner, or null. Never throws. */
export function getOwner(req: NextRequest): string | null {
  if (isPublicDemo()) return process.env.OWNER_USERNAME ?? "demo";
  // Read the cookie outside try/catch: Next uses a thrown signal here to opt the
  // route out of prerendering, and that must not be swallowed.
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  try {
    return verifySessionToken(token);
  } catch (err) {
    console.error("[auth] session check failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** True when the request carries a valid owner session cookie. */
export function requireOwner(req: NextRequest): boolean {
  return getOwner(req) !== null;
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE_SECONDS,
};
