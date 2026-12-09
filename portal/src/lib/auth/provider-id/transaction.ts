// The short-lived OAuth transaction of one Provider ID Sign-in, sealed into a cookie (ADR 0012).
// AES-256-GCM with a key derived from SESSION_SECRET, so the browser can neither read nor alter it.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export const TRANSACTION_COOKIE = "__Host-portal_provider_id";
export const TRANSACTION_MAX_AGE_SECONDS = 10 * 60;

export interface ProviderTransaction {
  state: string;
  nonce: string;
  verifier: string;
  purpose: "login" | "link";
  /** For linking: the session (SHA-256 of its token) that started it. The Strict session cookie is not sent on the callback. */
  sessionId?: string;
}

const deriveKey = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "portal provider-id transaction v1", 32));

export function sealTransaction(transaction: ProviderTransaction, secret: string, now: Date): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const body = JSON.stringify({ ...transaction, exp: now.getTime() + TRANSACTION_MAX_AGE_SECONDS * 1000 });
  const encrypted = Buffer.concat([cipher.update(body, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function openTransaction(sealed: string | undefined | null, secret: string, now: Date): ProviderTransaction | null {
  if (!sealed || sealed.length > 2048) return null;
  try {
    const bytes = Buffer.from(sealed, "base64url");
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const body = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
    if (typeof body.exp !== "number" || body.exp <= now.getTime()) return null;
    if (typeof body.state !== "string" || typeof body.nonce !== "string" || typeof body.verifier !== "string") return null;
    if (body.purpose !== "login" && body.purpose !== "link") return null;
    const transaction: ProviderTransaction = { state: body.state, nonce: body.nonce, verifier: body.verifier, purpose: body.purpose };
    if (typeof body.sessionId === "string") transaction.sessionId = body.sessionId;
    return transaction;
  } catch {
    return null;
  }
}
