import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  codeChallenge,
  createProviderIdClient,
  newPkceVerifier,
  ProviderRejectedError,
  ProviderUnavailableError,
} from "./client";

const ISSUER = "https://members.hospital.example";
const SETTINGS = {
  issuer: ISSUER,
  clientId: "security-portal",
  clientSecret: "test-client-secret-not-real-0000000000",
  redirectUri: "https://portal.hospital.example/auth/provider-id/callback",
};
const NOW = new Date("2026-12-08T05:00:00Z");
const nowSeconds = NOW.getTime() / 1000;

const b64url = (value: Buffer | string) => Buffer.from(value).toString("base64url");

function keyPair(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" } };
}

function idToken(key: { kid: string; privateKey: KeyObject }, claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}) {
  const head = b64url(JSON.stringify({ alg: "ES256", kid: key.kid, typ: "JWT", ...header }));
  const body = b64url(
    JSON.stringify({
      iss: ISSUER,
      aud: SETTINGS.clientId,
      sub: "member-123",
      iat: nowSeconds,
      exp: nowSeconds + 300,
      nonce: "nonce-1",
      auth_time: nowSeconds - 60,
      name: "Synthetic Staff",
      preferred_username: "synthetic.staff",
      ...claims,
    }),
  );
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key: key.privateKey, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64url(signature)}`;
}

interface Call {
  url: string;
  init?: RequestInit;
}

function fakeIssuer(options: { token?: string | (() => string); tokenStatus?: number; jwks?: () => object[]; down?: boolean } = {}) {
  const calls: Call[] = [];
  const key = keyPair("k1");
  const jwks = options.jwks ?? (() => [key.jwk]);
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (options.down) throw new TypeError("fetch failed");
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url === `${ISSUER}/.well-known/openid-configuration`)
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/oidc/authorize`,
        token_endpoint: `${ISSUER}/oidc/token`,
        jwks_uri: `${ISSUER}/oidc/jwks`,
        id_token_signing_alg_values_supported: ["ES256"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url === `${ISSUER}/oidc/jwks`) return json({ keys: jwks() });
    if (url === `${ISSUER}/oidc/token`) {
      if (options.tokenStatus && options.tokenStatus !== 200) return json({ error: "invalid_grant" }, options.tokenStatus);
      const token = typeof options.token === "function" ? options.token() : options.token ?? idToken(key);
      return json({ id_token: token, token_type: "Bearer", expires_in: 300 });
    }
    return json({ error: "not_found" }, 404);
  };
  return { calls, key, fetcher: fetcher as typeof fetch };
}

const client = (fetcher: typeof fetch) => createProviderIdClient(SETTINGS, { fetch: fetcher, clock: () => NOW });

describe("PKCE", () => {
  it("makes a 43+ character verifier and its S256 challenge", () => {
    const verifier = newPkceVerifier();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    // Same value as the Membership Portal's check: base64url(SHA-256(verifier)) without padding.
    expect(codeChallenge("v".repeat(43))).toBe("7w_YNF9DSfIdPf_pRjSq646_kPr-2-o9NAl16JGghdM");
  });
});

describe("Provider ID client", () => {
  it("builds the authorization URL from discovery with state, nonce and PKCE", async () => {
    const { fetcher } = fakeIssuer();
    const url = new URL(await client(fetcher).authorizationUrl({ state: "s1", nonce: "n1", verifier: "v".repeat(43) }));
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/oidc/authorize`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: SETTINGS.clientId,
      redirect_uri: SETTINGS.redirectUri,
      scope: "openid",
      state: "s1",
      nonce: "n1",
      code_challenge: codeChallenge("v".repeat(43)),
      code_challenge_method: "S256",
    });
  });

  it("exchanges the code with client_secret_basic and returns the verified identity", async () => {
    const { fetcher, calls } = fakeIssuer();
    // fakeIssuer signs with the key it publishes.
    const identity = await client(fetcher).exchange({ code: "code-1", verifier: "v".repeat(43), nonce: "nonce-1" });
    expect(identity).toEqual({ issuer: ISSUER, subject: "member-123", name: "Synthetic Staff", username: "synthetic.staff" });
    const tokenCall = calls.find((c) => c.url.endsWith("/oidc/token"))!;
    expect(tokenCall.init?.method).toBe("POST");
    const headers = new Headers(tokenCall.init?.headers);
    expect(headers.get("authorization")).toBe(`Basic ${Buffer.from(`${SETTINGS.clientId}:${SETTINGS.clientSecret}`).toString("base64")}`);
    expect(Object.fromEntries(new URLSearchParams(String(tokenCall.init?.body)))).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      code_verifier: "v".repeat(43),
      redirect_uri: SETTINGS.redirectUri,
    });
  });

  it.each([
    ["another issuer", { iss: "https://evil.example" }],
    ["another audience", { aud: "backoffice" }],
    ["a different nonce", { nonce: "nonce-2" }],
    ["an expired token", { exp: nowSeconds - 120 }],
    ["a token issued in the future", { iat: nowSeconds + 600 }],
    ["no subject", { sub: "" }],
  ])("refuses %s", async (_label, claims) => {
    const signer = keyPair("k1");
    const { fetcher } = fakeIssuer({ token: () => idToken(signer, claims), jwks: () => [signer.jwk] });
    await expect(client(fetcher).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(
      ProviderRejectedError,
    );
  });

  it("accepts an audience list that contains the client", async () => {
    const signer = keyPair("k1");
    const { fetcher } = fakeIssuer({ token: () => idToken(signer, { aud: [SETTINGS.clientId] }), jwks: () => [signer.jwk] });
    await expect(client(fetcher).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).resolves.toMatchObject({
      subject: "member-123",
    });
  });

  it("refuses a bad signature and any algorithm other than ES256", async () => {
    const signer = keyPair("k1");
    const published = keyPair("k1");
    const forged = fakeIssuer({ token: () => idToken(signer), jwks: () => [published.jwk] }).fetcher;
    await expect(client(forged).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(
      ProviderRejectedError,
    );
    const none = fakeIssuer({ token: () => `${b64url('{"alg":"none","kid":"k1"}')}.${b64url('{"sub":"x"}')}.` }).fetcher;
    await expect(client(none).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(
      ProviderRejectedError,
    );
  });

  it("fetches the keys again once when the token names an unknown kid", async () => {
    const oldKey = keyPair("old");
    const newKey = keyPair("new");
    let rotated = false;
    const { fetcher, calls } = fakeIssuer({ token: () => idToken(newKey), jwks: () => (rotated ? [newKey.jwk] : [oldKey.jwk]) });
    const c = client(fetcher);
    await c.authorizationUrl({ state: "s", nonce: "n", verifier: "v".repeat(43) });
    // Prime the key cache with the old key, then rotate.
    await expect(c.exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(ProviderRejectedError);
    rotated = true;
    await expect(c.exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).resolves.toMatchObject({ subject: "member-123" });
    expect(calls.filter((call) => call.url.endsWith("/oidc/jwks")).length).toBeGreaterThanOrEqual(2);
  });

  it("reports a refused code as rejected and an unreachable issuer as unavailable", async () => {
    const refused = fakeIssuer({ tokenStatus: 400 }).fetcher;
    await expect(client(refused).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(
      ProviderRejectedError,
    );
    const down = fakeIssuer({ down: true }).fetcher;
    await expect(client(down).authorizationUrl({ state: "s", nonce: "n", verifier: "v".repeat(43) })).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    const busy = fakeIssuer({ tokenStatus: 503 }).fetcher;
    await expect(client(busy).exchange({ code: "c", verifier: "v".repeat(43), nonce: "nonce-1" })).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
  });

  it("refuses a discovery document for another issuer", async () => {
    const { fetcher } = fakeIssuer();
    const wrong = createProviderIdClient({ ...SETTINGS, issuer: "https://members.hospital.example/other" }, { fetch: async (url: string | URL | Request, init?: RequestInit) => {
      const response = await fetcher(String(url).replace("/other", ""), init);
      return response;
    }, clock: () => NOW });
    await expect(wrong.authorizationUrl({ state: "s", nonce: "n", verifier: "v".repeat(43) })).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe("unavailable reasons", () => {
  const failing = (error: unknown) => async () => {
    throw error;
  };
  const reasonOf = async (error: unknown) => {
    try {
      await client(failing(error)).check();
    } catch (caught) {
      return (caught as ProviderUnavailableError).reason;
    }
    throw new Error("expected a failure");
  };

  it("names the network or certificate error code so the admin can fix the right thing", async () => {
    expect(await reasonOf(Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" }))).toBe("unreachable: ENOTFOUND");
    expect(await reasonOf(new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }) }))).toBe(
      "unreachable: UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    );
    expect(await reasonOf(new Error("timeout"))).toBe("unreachable: timeout");
    expect(await reasonOf(new DOMException("signal timed out", "TimeoutError"))).toBe("unreachable: timeout");
  });

  it("never copies free text from the error into the reason", async () => {
    expect(await reasonOf(new Error("secret-ish text https://x/?a=b"))).toBe("unreachable");
    expect(await reasonOf(Object.assign(new Error("x"), { code: "bad code with spaces" }))).toBe("unreachable");
  });
});

describe("connection check", () => {
  it("reads discovery and counts the signing keys", async () => {
    const { fetcher } = fakeIssuer();
    expect(await client(fetcher).check()).toEqual({ keys: 1 });
  });

  it("reports an issuer without keys or unreachable as unavailable", async () => {
    await expect(client(fakeIssuer({ jwks: () => [] }).fetcher).check()).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(client(fakeIssuer({ down: true }).fetcher).check()).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});
