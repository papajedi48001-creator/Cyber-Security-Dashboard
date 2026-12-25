// Provider ID Login straight against the Ministry of Public Health (ADR 0021), the way BackOffice
// and the hospital membership portal do it: MOPH ID authorization code → MOPH ID token →
// Provider ID service token → Provider ID profile. Only account_id and the Thai name are kept;
// hash_cid, organizations and positions are dropped here. Token contents are never logged.
import {
  ProviderRejectedError,
  ProviderUnavailableError,
  type ProviderIdClient,
  type ProviderIdentityClaims,
} from "./client";

export type MophEnvironment = "prd" | "uat";

/** The ministry's addresses per environment; links are kept per Provider ID address, so prd and uat never mix. */
export const MOPH_ENDPOINTS: Record<MophEnvironment, { healthUrl: string; apiUrl: string }> = {
  prd: { healthUrl: "https://moph.id.th", apiUrl: "https://provider.id.th" },
  uat: { healthUrl: "https://uat-moph.id.th", apiUrl: "https://uat-provider.id.th" },
};

export interface MophClientSettings {
  healthUrl: string;
  apiUrl: string;
  healthClientId: string;
  healthClientSecret: string;
  providerClientId: string;
  providerSecretKey: string;
  redirectUri: string;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 10_000;
/** ExternalIdentity.subject is VARCHAR(64). */
const MAX_SUBJECT = 64;

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** Both services may wrap results as { status, message, data: {...} }. */
function unwrap(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ProviderUnavailableError("malformed response");
  const outer = body as Record<string, unknown>;
  const inner = outer.data;
  return inner && typeof inner === "object" && !Array.isArray(inner) ? (inner as Record<string, unknown>) : outer;
}

function accessToken(body: Record<string, unknown>, step: string): string {
  const token = text(body.access_token);
  if (!token) throw new ProviderUnavailableError(`${step}: no access_token`);
  return token;
}

export function createMophProviderIdClient(settings: MophClientSettings, deps: { fetch?: Fetcher } = {}): ProviderIdClient {
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));

  /** A 4xx is the person's code, token or account being refused; anything else that is not a JSON success is the service being down. */
  async function call(step: string, url: string, init: RequestInit): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ProviderUnavailableError(`${step}: unreachable`);
    }
    if (response.status >= 400 && response.status < 500) throw new ProviderRejectedError(`${step} ${response.status}`);
    if (!response.ok) throw new ProviderUnavailableError(`${step} ${response.status}`);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ProviderUnavailableError(`${step}: malformed response`);
    }
    return unwrap(body);
  }

  async function reachable(url: string): Promise<void> {
    try {
      // Any HTTP answer means DNS, routing and TLS work; the status does not matter here.
      await fetcher(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ProviderUnavailableError(`${new URL(url).host} unreachable`);
    }
  }

  return {
    async authorizationUrl({ state }) {
      // MOPH ID takes neither nonce nor PKCE; state alone ties the callback to the sealed transaction cookie.
      const url = new URL("/oauth/redirect", settings.healthUrl);
      url.search = new URLSearchParams({
        client_id: settings.healthClientId,
        redirect_uri: settings.redirectUri,
        response_type: "code",
        state,
      }).toString();
      return url.toString();
    },

    async exchange({ code }): Promise<ProviderIdentityClaims> {
      const health = await call("moph-id token", `${settings.healthUrl}/api/v1/token`, {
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
      const service = await call("provider-id token", `${settings.apiUrl}/api/v1/services/token`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: settings.providerClientId,
          secret_key: settings.providerSecretKey,
          token_by: "Health ID",
          token: accessToken(health, "moph-id token"),
        }),
      });
      const profile = await call("provider-id profile", `${settings.apiUrl}/api/v1/services/profile`, {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken(service, "provider-id token")}`,
          "client-id": settings.providerClientId,
          "secret-key": settings.providerSecretKey,
          accept: "application/json",
        },
      });
      const subject = profile.account_id === undefined || profile.account_id === null ? undefined : text(String(profile.account_id));
      if (!subject || subject.length > MAX_SUBJECT) throw new ProviderRejectedError("subject");
      const name = [text(profile.firstname_th), text(profile.lastname_th)].filter(Boolean).join(" ");
      return { issuer: settings.apiUrl, subject, name: name ? name.slice(0, 120) : undefined };
    },

    async check() {
      await reachable(settings.healthUrl);
      await reachable(settings.apiUrl);
      return { keys: 0 };
    },
  };
}
