// OpenID Connect client for Provider ID Sign-in through the Membership Portal (ADR 0012).
// The Membership Portal offers authorization code + PKCE S256, client_secret_basic at the
// token endpoint and ES256 ID tokens (radius-server ADR 0010, 0018). Token contents are never logged.
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { rootCertificates } from "node:tls";
import type { ActiveProviderId } from "./settings";

/** The issuer could not be reached or answered with a server error; the Local Account still works. */
export class ProviderUnavailableError extends Error {
  constructor(readonly reason: string) {
    super(`Provider ID is unavailable: ${reason}`);
    this.name = "ProviderUnavailableError";
  }
}

/** The issuer refused the code, or the ID token failed verification. */
export class ProviderRejectedError extends Error {
  constructor(readonly reason: string) {
    super(`Provider ID sign-in was rejected: ${reason}`);
    this.name = "ProviderRejectedError";
  }
}

export interface ProviderIdentityClaims {
  issuer: string;
  subject: string;
  /** Display claims, used only to fill an access request. */
  name?: string;
  username?: string;
}

export interface ProviderIdClient {
  authorizationUrl(input: { state: string; nonce: string; verifier: string }): Promise<string>;
  exchange(input: { code: string; verifier: string; nonce: string }): Promise<ProviderIdentityClaims>;
  /** For the settings page: reads discovery and the signing keys. Throws ProviderUnavailableError. */
  check(): Promise<{ keys: number }>;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const MAX_RESPONSE_BYTES = 256 * 1024;

/** A small https-only fetch that can trust the Membership Portal's internal CA besides the public roots. */
export function httpsFetch(caCertPem: string | null): Fetcher {
  const ca = caCertPem ? [...rootCertificates, caCertPem] : undefined;
  return (url, init = {}) =>
    new Promise((resolve, reject) => {
      const target = new URL(url);
      if (target.protocol !== "https:") return reject(new Error("https only"));
      const headers = Object.fromEntries(new Headers(init.headers).entries());
      const body = typeof init.body === "string" ? init.body : undefined;
      if (body) headers["content-length"] = String(Buffer.byteLength(body));
      const req = httpsRequest(target, { method: init.method ?? "GET", headers, ca, timeout: TIMEOUT_MS }, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) req.destroy(new Error("response too large"));
          else chunks.push(chunk);
        });
        res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 502 })));
        res.on("error", reject);
      });
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
      init.signal?.addEventListener("abort", () => req.destroy(new Error("aborted")));
      if (body) req.write(body);
      req.end();
    });
}

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

const TIMEOUT_MS = 5_000;
const CLOCK_SKEW_SECONDS = 60;
const DISCOVERY_TTL_MS = 60 * 60_000;

export const newPkceVerifier = () => randomBytes(32).toString("base64url");
export const codeChallenge = (verifier: string) => createHash("sha256").update(verifier, "ascii").digest("base64url");
export const newOpaqueValue = () => randomBytes(24).toString("base64url");

/**
 * A fixed error code (ENOTFOUND, ECONNREFUSED, UNABLE_TO_VERIFY_LEAF_SIGNATURE, ...) or "timeout",
 * never free text from the error, so the reason is safe to show and log.
 */
function failureCode(error: unknown): string | null {
  for (let current = error, depth = 0; current && typeof current === "object" && depth < 3; depth++) {
    const { code, name, message } = current as { code?: unknown; name?: unknown; message?: unknown };
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,63}$/.test(code)) return code;
    if (name === "TimeoutError" || message === "timeout") return "timeout";
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function decodeJson(segment: string): Record<string, unknown> {
  const value: unknown = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
  return value as Record<string, unknown>;
}

export function createProviderIdClient(
  settings: Omit<ActiveProviderId, "caCertPem" | "portalMfa"> & { caCertPem?: string | null },
  deps: { fetch?: Fetcher | typeof fetch; clock?: () => Date } = {},
): ProviderIdClient {
  const fetcher: Fetcher = deps.fetch ?? httpsFetch(settings.caCertPem ?? null);
  const clock = deps.clock ?? (() => new Date());
  let discovery: { value: Discovery; at: number } | undefined;
  let keys: Map<string, JsonWebKey> | undefined;

  async function request(url: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const code = failureCode(error);
      throw new ProviderUnavailableError(code ? `unreachable: ${code}` : "unreachable");
    }
  }

  async function readJson(response: Response): Promise<Record<string, unknown>> {
    try {
      const value: unknown = await response.json();
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // fall through
    }
    throw new ProviderUnavailableError("malformed response");
  }

  async function getDiscovery(): Promise<Discovery> {
    const now = clock().getTime();
    if (discovery && now - discovery.at < DISCOVERY_TTL_MS) return discovery.value;
    const response = await request(`${settings.issuer}/.well-known/openid-configuration`);
    if (!response.ok) throw new ProviderUnavailableError(`discovery ${response.status}`);
    const doc = await readJson(response);
    const endpoints = [doc.authorization_endpoint, doc.token_endpoint, doc.jwks_uri];
    if (doc.issuer !== settings.issuer || !endpoints.every((e) => typeof e === "string" && e.startsWith("https://")))
      throw new ProviderUnavailableError("discovery does not match the configured issuer");
    discovery = { value: doc as unknown as Discovery, at: now };
    return discovery.value;
  }

  async function loadKeys(): Promise<Map<string, JsonWebKey>> {
    const response = await request((await getDiscovery()).jwks_uri);
    if (!response.ok) throw new ProviderUnavailableError(`jwks ${response.status}`);
    const doc = await readJson(response);
    const map = new Map<string, JsonWebKey>();
    for (const key of Array.isArray(doc.keys) ? (doc.keys as JsonWebKey[]) : [])
      if (key && key.kty === "EC" && key.crv === "P-256" && typeof key.kid === "string") map.set(key.kid, key);
    keys = map;
    return map;
  }

  async function keyFor(kid: string): Promise<JsonWebKey | undefined> {
    const cached = keys?.get(kid);
    if (cached) return cached;
    return (await loadKeys()).get(kid);
  }

  async function verifyIdToken(token: string, nonce: string): Promise<ProviderIdentityClaims> {
    const [head, body, signature, ...rest] = token.split(".");
    if (head === undefined || body === undefined || signature === undefined || rest.length) throw new ProviderRejectedError("malformed id_token");
    let header: Record<string, unknown>;
    let claims: Record<string, unknown>;
    try {
      header = decodeJson(head);
      claims = decodeJson(body);
    } catch {
      throw new ProviderRejectedError("malformed id_token");
    }
    if (header.alg !== "ES256" || typeof header.kid !== "string") throw new ProviderRejectedError("unexpected algorithm");
    const jwk = await keyFor(header.kid);
    if (!jwk) throw new ProviderRejectedError("unknown signing key");
    let valid = false;
    try {
      valid = verify(
        "sha256",
        Buffer.from(`${head}.${body}`),
        { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      );
    } catch {
      valid = false;
    }
    if (!valid) throw new ProviderRejectedError("bad signature");

    const now = clock().getTime() / 1000;
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== settings.issuer) throw new ProviderRejectedError("issuer");
    if (!audience.includes(settings.clientId)) throw new ProviderRejectedError("audience");
    if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SECONDS < now) throw new ProviderRejectedError("expired");
    if (typeof claims.iat !== "number" || claims.iat - CLOCK_SKEW_SECONDS > now) throw new ProviderRejectedError("issued in the future");
    if (claims.nonce !== nonce) throw new ProviderRejectedError("nonce");
    if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) throw new ProviderRejectedError("subject");
    const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 255) : undefined);
    return { issuer: settings.issuer, subject: claims.sub, name: text(claims.name), username: text(claims.preferred_username) };
  }

  return {
    async check() {
      discovery = undefined;
      const found = await loadKeys();
      if (!found.size) throw new ProviderUnavailableError("no ES256 signing key");
      return { keys: found.size };
    },

    async authorizationUrl({ state, nonce, verifier }) {
      const url = new URL((await getDiscovery()).authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: settings.clientId,
        redirect_uri: settings.redirectUri,
        scope: "openid",
        state,
        nonce,
        code_challenge: codeChallenge(verifier),
        code_challenge_method: "S256",
      }).toString();
      return url.toString();
    },

    async exchange({ code, verifier, nonce }) {
      const { token_endpoint } = await getDiscovery();
      const basic = Buffer.from(`${settings.clientId}:${settings.clientSecret}`).toString("base64");
      const response = await request(token_endpoint, {
        method: "POST",
        headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: settings.redirectUri }).toString(),
      });
      if (response.status >= 500) throw new ProviderUnavailableError(`token ${response.status}`);
      if (!response.ok) throw new ProviderRejectedError(`token ${response.status}`);
      const body = await readJson(response);
      if (typeof body.id_token !== "string") throw new ProviderRejectedError("no id_token");
      return verifyIdToken(body.id_token, nonce);
    },
  };
}
