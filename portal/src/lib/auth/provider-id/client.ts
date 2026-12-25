// Provider ID Login straight against the ministry, as BackOffice does (ADR 0021):
// MOPH ID authorization code → MOPH ID token → Provider ID service token → Provider ID profile.
// Only account_id and the Thai name leave this file. Codes, tokens, secrets and hash_cid are never logged.

/** A ministry service could not be reached or answered nonsense; the Local Account still works. */
export class ProviderUnavailableError extends Error {
  constructor(
    /** A fixed reason such as "health 502" or "unreachable: ENOTFOUND", safe to log and show. */
    readonly reason: string,
    /** The base URL that failed, for the settings page's connection test. */
    readonly host?: string,
  ) {
    super(`Provider ID is unavailable: ${reason}`);
    this.name = "ProviderUnavailableError";
  }
}

/** MOPH ID or Provider ID refused the code, the token or the account. */
export class ProviderRejectedError extends Error {
  constructor(readonly reason: string) {
    super(`Provider ID sign-in was rejected: ${reason}`);
    this.name = "ProviderRejectedError";
  }
}

export interface ProviderIdentityClaims {
  /** The Provider ID base URL; it names the environment (prd or uat). */
  issuer: string;
  /** Provider ID account_id. */
  subject: string;
  /** Thai first and last name, used only to fill an access request. */
  name?: string;
  username?: string;
}

/** MOPH ID (health) and Provider ID (api) base URLs plus both clients; the redirect URI is registered on the MOPH ID client. */
export interface ProviderIdConnection {
  healthUrl: string;
  apiUrl: string;
  healthClientId: string;
  healthClientSecret: string;
  providerClientId: string;
  providerSecretKey: string;
  redirectUri: string;
}

export interface ProviderIdClient {
  authorizationUrl(input: { state: string }): Promise<string>;
  exchange(input: { code: string }): Promise<ProviderIdentityClaims>;
  /** For the settings page: both hosts answer over https. Throws ProviderUnavailableError. */
  check(): Promise<{ reached: string[] }>;
}

const TIMEOUT_MS = 10_000;

/**
 * A fixed error code (ENOTFOUND, ECONNREFUSED, UNABLE_TO_VERIFY_LEAF_SIGNATURE, ...) or "timeout",
 * never free text from the error, so the reason is safe to show and log.
 */
function failureCode(error: unknown): string | null {
  for (let current = error, depth = 0; current && typeof current === "object" && depth < 4; depth++) {
    const { code, name } = current as { code?: unknown; name?: unknown };
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,63}$/.test(code)) return code;
    if (name === "TimeoutError" || name === "AbortError") return "timeout";
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** Both services may wrap results as { status, message, data: {...} }. */
function unwrap(body: Record<string, unknown>): Record<string, unknown> {
  const inner = body.data;
  return inner && typeof inner === "object" && !Array.isArray(inner) ? (inner as Record<string, unknown>) : body;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export function createProviderIdClient(settings: ProviderIdConnection, deps: { fetch?: typeof fetch } = {}): ProviderIdClient {
  const fetcher = deps.fetch ?? fetch;

  async function send(url: string, host: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const code = failureCode(error);
      throw new ProviderUnavailableError(code ? `unreachable: ${code}` : "unreachable", host);
    }
  }

  /** A 4xx is the person's code, token or account being refused; anything else that is not a JSON success is the service being unavailable. */
  async function call(step: "health" | "service" | "profile", url: string, host: string, init: RequestInit): Promise<Record<string, unknown>> {
    const response = await send(url, host, init);
    if (response.status >= 400 && response.status < 500) throw new ProviderRejectedError(`${step} ${response.status}`);
    if (!response.ok) throw new ProviderUnavailableError(`${step} ${response.status}`, host);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ProviderUnavailableError(`${step} malformed response`, host);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ProviderUnavailableError(`${step} malformed response`, host);
    return unwrap(body as Record<string, unknown>);
  }

  function accessToken(step: "health" | "service", body: Record<string, unknown>, host: string): string {
    const token = text(body.access_token);
    if (!token) throw new ProviderUnavailableError(`${step} malformed response`, host);
    return token;
  }

  return {
    async authorizationUrl({ state }) {
      const url = new URL("/oauth/redirect", settings.healthUrl);
      url.search = new URLSearchParams({
        client_id: settings.healthClientId,
        redirect_uri: settings.redirectUri,
        response_type: "code",
        state,
      }).toString();
      return url.toString();
    },

    async exchange({ code }) {
      const health = await call("health", `${settings.healthUrl}/api/v1/token`, settings.healthUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: settings.redirectUri,
          client_id: settings.healthClientId,
          client_secret: settings.healthClientSecret,
        }).toString(),
      });
      const service = await call("service", `${settings.apiUrl}/api/v1/services/token`, settings.apiUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: settings.providerClientId,
          secret_key: settings.providerSecretKey,
          token_by: "Health ID",
          token: accessToken("health", health, settings.healthUrl),
        }),
      });
      const profile = await call("profile", `${settings.apiUrl}/api/v1/services/profile`, settings.apiUrl, {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken("service", service, settings.apiUrl)}`,
          "client-id": settings.providerClientId,
          "secret-key": settings.providerSecretKey,
          accept: "application/json",
        },
      });
      const subject = text(profile.account_id);
      if (!subject || subject.length > 64) throw new ProviderRejectedError("profile without account_id");
      const name = [text(profile.firstname_th), text(profile.lastname_th)].filter(Boolean).join(" ");
      // hash_cid, organizations and positions are dropped here (ADR 0021).
      return { issuer: settings.apiUrl, subject, name: name ? name.slice(0, 255) : undefined };
    },

    async check() {
      const reached: string[] = [];
      for (const host of [settings.healthUrl, settings.apiUrl]) {
        // Any HTTP answer proves DNS, the route and TLS; the status does not matter here.
        await send(`${host}/`, host, { method: "GET" });
        reached.push(host);
      }
      return { reached };
    },
  };
}
