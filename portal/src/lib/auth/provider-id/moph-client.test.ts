import { describe, expect, it } from "vitest";
import { ProviderRejectedError, ProviderUnavailableError } from "./client";
import { createMophProviderIdClient, MOPH_ENDPOINTS } from "./moph-client";

const SETTINGS = {
  ...MOPH_ENDPOINTS.uat,
  healthClientId: "health-client",
  healthClientSecret: "health-secret",
  providerClientId: "provider-client",
  providerSecretKey: "provider-key",
  redirectUri: "https://portal.hospital.example/login/provider-id/callback",
};

type Call = { url: string; init?: RequestInit };

function fakeMinistry(overrides: Partial<Record<"health" | "service" | "profile", () => Response>> = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/api/v1/token")) return overrides.health?.() ?? json({ access_token: "moph-token" });
    if (url.endsWith("/api/v1/services/token")) return overrides.service?.() ?? json({ status: 200, data: { access_token: "provider-token" } });
    if (url.endsWith("/api/v1/services/profile"))
      return (
        overrides.profile?.() ??
        json({ data: { account_id: "1234567890", firstname_th: "สมชาย", lastname_th: "ทดสอบ", hash_cid: "a".repeat(64), organization: [{ hcode: "00000" }] } })
      );
    return new Response("not found", { status: 404 });
  };
  return { calls, client: createMophProviderIdClient(SETTINGS, { fetch }) };
}

describe("MOPH Provider ID client", () => {
  it("sends the browser to MOPH ID with the client, the redirect URI and the state", async () => {
    const { client } = fakeMinistry();
    const url = new URL(await client.authorizationUrl({ state: "s1", nonce: "n", verifier: "v" }));
    expect(url.origin + url.pathname).toBe("https://uat-moph.id.th/oauth/redirect");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "health-client",
      redirect_uri: SETTINGS.redirectUri,
      response_type: "code",
      state: "s1",
    });
  });

  it("exchanges the code through MOPH ID and Provider ID and keeps only the account and the name", async () => {
    const { client, calls } = fakeMinistry();
    const claims = await client.exchange({ code: "c1", verifier: "v", nonce: "n" });
    expect(claims).toEqual({ issuer: "https://uat-provider.id.th", subject: "1234567890", name: "สมชาย ทดสอบ" });
    expect(JSON.stringify(claims)).not.toContain("a".repeat(64));
    expect(calls.map((c) => c.url)).toEqual([
      "https://uat-moph.id.th/api/v1/token",
      "https://uat-provider.id.th/api/v1/services/token",
      "https://uat-provider.id.th/api/v1/services/profile",
    ]);
    const tokenBody = new URLSearchParams(String(calls[0]!.init?.body));
    expect(Object.fromEntries(tokenBody)).toMatchObject({ grant_type: "authorization_code", code: "c1", client_secret: "health-secret" });
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({
      client_id: "provider-client",
      secret_key: "provider-key",
      token_by: "Health ID",
      token: "moph-token",
    });
    expect(new Headers(calls[2]!.init?.headers).get("authorization")).toBe("Bearer provider-token");
  });

  it("treats a refused code as rejected and a server error as unavailable", async () => {
    await expect(fakeMinistry({ health: () => new Response("{}", { status: 400 }) }).client.exchange({ code: "c", verifier: "", nonce: "" })).rejects.toBeInstanceOf(
      ProviderRejectedError,
    );
    await expect(fakeMinistry({ service: () => new Response("down", { status: 502 }) }).client.exchange({ code: "c", verifier: "", nonce: "" })).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(fakeMinistry({ profile: () => new Response("not json", { status: 200 }) }).client.exchange({ code: "c", verifier: "", nonce: "" })).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
  });

  it("refuses a profile without an account_id", async () => {
    const { client } = fakeMinistry({ profile: () => new Response(JSON.stringify({ data: { firstname_th: "x" } }), { status: 200 }) });
    await expect(client.exchange({ code: "c", verifier: "", nonce: "" })).rejects.toBeInstanceOf(ProviderRejectedError);
  });

  it("checks that both ministry services answer", async () => {
    const { client } = fakeMinistry();
    await expect(client.check()).resolves.toEqual({ keys: 0 });
    const down = createMophProviderIdClient(SETTINGS, {
      fetch: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    await expect(down.check()).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});
