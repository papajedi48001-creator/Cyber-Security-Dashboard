import { describe, expect, it } from "vitest";
import { createProviderIdClient, ProviderRejectedError, ProviderUnavailableError } from "./client";

// Synthetic values only; the hosts stand in for MOPH ID and Provider ID (ADR 0021).
const SETTINGS = {
  healthUrl: "https://health.example",
  apiUrl: "https://provider.example",
  healthClientId: "health-client",
  healthClientSecret: "health-secret-not-real",
  providerClientId: "provider-client",
  providerSecretKey: "provider-secret-not-real",
  redirectUri: "https://portal.hospital.example/login/provider-id/callback",
};

interface Call {
  url: string;
  init?: RequestInit;
}

type Answer = { status?: number; body?: unknown; raw?: string } | Error;

function fakeMinistry(answers: Partial<Record<"health" | "service" | "profile", Answer>> = {}) {
  const calls: Call[] = [];
  const reply = (answer: Answer | undefined, fallback: unknown) => {
    if (answer instanceof Error) throw answer;
    const status = answer?.status ?? 200;
    const body = answer?.raw ?? JSON.stringify(answer?.body ?? fallback);
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  };
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === `${SETTINGS.healthUrl}/api/v1/token`) return reply(answers.health, { access_token: "health-token", token_type: "Bearer" });
    if (url === `${SETTINGS.apiUrl}/api/v1/services/token`)
      return reply(answers.service, { status: 200, message: "OK", data: { access_token: "service-token" } });
    if (url === `${SETTINGS.apiUrl}/api/v1/services/profile`)
      return reply(answers.profile, {
        status: 200,
        data: { account_id: "acc-0001", firstname_th: "ทดสอบ", lastname_th: "ระบบ", hash_cid: "a".repeat(64), organization: [{ hcode: "00000" }] },
      });
    return new Response("{}", { status: 404 });
  };
  return { calls, fetcher: fetcher as typeof fetch };
}

const client = (fetcher: typeof fetch) => createProviderIdClient(SETTINGS, { fetch: fetcher });

describe("Provider ID client (MOPH ID + Provider ID, ADR 0021)", () => {
  it("sends the browser to MOPH ID with the client, the callback and the state", async () => {
    const url = new URL(await client(fakeMinistry().fetcher).authorizationUrl({ state: "s1" }));
    expect(`${url.origin}${url.pathname}`).toBe(`${SETTINGS.healthUrl}/oauth/redirect`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: SETTINGS.healthClientId,
      redirect_uri: SETTINGS.redirectUri,
      response_type: "code",
      state: "s1",
    });
  });

  it("exchanges the code through MOPH ID and Provider ID and keeps only account_id and the Thai name", async () => {
    const { fetcher, calls } = fakeMinistry();
    const identity = await client(fetcher).exchange({ code: "code-1" });
    expect(identity).toEqual({ issuer: SETTINGS.apiUrl, subject: "acc-0001", name: "ทดสอบ ระบบ" });

    const [health, service, profile] = calls as [Call, Call, Call];
    expect(health.init?.method).toBe("POST");
    expect(new Headers(health.init?.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(String(health.init?.body)))).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      redirect_uri: SETTINGS.redirectUri,
      client_id: SETTINGS.healthClientId,
      client_secret: SETTINGS.healthClientSecret,
    });
    expect(service.init?.method).toBe("POST");
    expect(JSON.parse(String(service.init?.body))).toEqual({
      client_id: SETTINGS.providerClientId,
      secret_key: SETTINGS.providerSecretKey,
      token_by: "Health ID",
      token: "health-token",
    });
    expect(profile.init?.method).toBe("GET");
    const headers = new Headers(profile.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer service-token");
    expect(headers.get("client-id")).toBe(SETTINGS.providerClientId);
    expect(headers.get("secret-key")).toBe(SETTINGS.providerSecretKey);
    // Never follows a redirect to somewhere else with the secrets.
    for (const call of calls) expect(call.init?.redirect).toBe("error");
  });

  it("accepts answers that are not wrapped in data, and a profile without a name", async () => {
    const { fetcher } = fakeMinistry({ service: { body: { access_token: "service-token" } }, profile: { body: { account_id: " acc-0002 " } } });
    expect(await client(fetcher).exchange({ code: "c" })).toEqual({ issuer: SETTINGS.apiUrl, subject: "acc-0002", name: undefined });
  });

  it.each([
    ["MOPH ID refuses the code", { health: { status: 400, body: { error: "invalid_grant" } } }],
    ["Provider ID refuses the token", { service: { status: 401, body: { message: "Unauthorized" } } }],
    ["the profile is refused", { profile: { status: 403, body: {} } }],
    ["the profile has no account_id", { profile: { body: { data: { firstname_th: "ทดสอบ" } } } }],
  ])("rejects when %s", async (_label, answers) => {
    await expect(client(fakeMinistry(answers).fetcher).exchange({ code: "c" })).rejects.toBeInstanceOf(ProviderRejectedError);
  });

  it.each([
    ["MOPH ID is down", { health: { status: 502, body: {} } }, "health 502"],
    ["Provider ID answers HTML", { service: { raw: "<html>maintenance</html>" } }, "service malformed response"],
    ["the service token has no access_token", { service: { body: { data: {} } } }, "service malformed response"],
  ])("is unavailable when %s", async (_label, answers, reason) => {
    const error = await client(fakeMinistry(answers).fetcher).exchange({ code: "c" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect((error as ProviderUnavailableError).reason).toBe(reason);
  });

  it("names a fixed network error code, never free text", async () => {
    const dns = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND moph.id.th"), { code: "ENOTFOUND" }) });
    const error = await client(fakeMinistry({ health: dns }).fetcher).exchange({ code: "c" }).catch((e: unknown) => e);
    expect((error as ProviderUnavailableError).reason).toBe("unreachable: ENOTFOUND");

    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const late = await client(fakeMinistry({ profile: timeout }).fetcher).exchange({ code: "c" }).catch((e: unknown) => e);
    expect((late as ProviderUnavailableError).reason).toBe("unreachable: timeout");
  });

  it("checks that both MOPH ID and Provider ID answer, whatever the status", async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(String(url));
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    await expect(client(fetcher).check()).resolves.toEqual({ reached: [SETTINGS.healthUrl, SETTINGS.apiUrl] });
    expect(calls).toEqual([`${SETTINGS.healthUrl}/`, `${SETTINGS.apiUrl}/`]);

    const down = (async (url: string) => {
      if (String(url).startsWith(SETTINGS.apiUrl)) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } });
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const error = await client(down).check().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect((error as ProviderUnavailableError).reason).toBe("unreachable: ETIMEDOUT");
    expect((error as ProviderUnavailableError).host).toBe(SETTINGS.apiUrl);
  });
});
