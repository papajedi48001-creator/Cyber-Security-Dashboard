// A stand-in for MOPH ID and Provider ID (ADR 0021) for browser tests: /oauth/redirect signs the
// person straight in, then the three server-to-server requests BackOffice and the Portal make.
// Plain http on a fixed loopback port (PROVIDER_ID_HEALTH_URL / PROVIDER_ID_API_URL in e2e/env.ts).
// Synthetic account IDs and test-only secrets.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

export const FAKE_MOPH_ID_PORT = 3190;
export const FAKE_MOPH_ID_URL = `http://127.0.0.1:${FAKE_MOPH_ID_PORT}`;

export interface FakeMophId {
  healthClientId: string;
  healthClientSecret: string;
  providerClientId: string;
  providerSecretKey: string;
  /** The Provider ID account the next sign-in returns. */
  signInAs(accountId: string): void;
  close(): Promise<void>;
}

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => resolve(body));
  });

/** callbackBase: where /oauth/redirect sends the browser back; the e2e Portal runs on http://localhost, not PORTAL_BASE_URL. */
export async function startFakeMophId(callbackBase: string): Promise<FakeMophId> {
  const healthClientId = "e2e-health-client";
  const healthClientSecret = randomBytes(24).toString("base64url");
  const providerClientId = "e2e-provider-client";
  const providerSecretKey = randomBytes(24).toString("base64url");
  const codes = new Map<string, { accountId: string; redirectUri: string }>();
  const healthTokens = new Map<string, string>();
  const serviceTokens = new Map<string, string>();
  let accountId = "e2e-account-1";

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", FAKE_MOPH_ID_URL);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/oauth/redirect") {
      const q = url.searchParams;
      if (q.get("client_id") !== healthClientId || q.get("response_type") !== "code") return json(400, { message: "invalid client" });
      const code = randomBytes(24).toString("base64url");
      codes.set(code, { accountId, redirectUri: q.get("redirect_uri") ?? "" });
      const back = new URL("/login/provider-id/callback", callbackBase);
      back.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/api/v1/token" && req.method === "POST") {
      const form = new URLSearchParams(await readBody(req));
      if (form.get("client_id") !== healthClientId || form.get("client_secret") !== healthClientSecret)
        return json(401, { message: "invalid client" });
      const entry = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      if (!entry || form.get("grant_type") !== "authorization_code" || entry.redirectUri !== form.get("redirect_uri"))
        return json(400, { message: "invalid grant" });
      const token = randomBytes(24).toString("base64url");
      healthTokens.set(token, entry.accountId);
      return json(200, { status: "success", data: { access_token: token, token_type: "Bearer", expires_in: 300 } });
    }
    if (url.pathname === "/api/v1/services/token" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}") as Record<string, string>;
      if (body.client_id !== providerClientId || body.secret_key !== providerSecretKey) return json(401, { message: "invalid client" });
      const account = body.token_by === "Health ID" ? healthTokens.get(body.token ?? "") : undefined;
      healthTokens.delete(body.token ?? "");
      if (!account) return json(401, { message: "invalid token" });
      const token = randomBytes(24).toString("base64url");
      serviceTokens.set(token, account);
      return json(200, { status: 200, message: "OK", data: { access_token: token } });
    }
    if (url.pathname === "/api/v1/services/profile" && req.method === "GET") {
      const bearer = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      const account = serviceTokens.get(bearer);
      if (!account || req.headers["client-id"] !== providerClientId || req.headers["secret-key"] !== providerSecretKey)
        return json(401, { message: "unauthorized" });
      return json(200, {
        status: 200,
        data: { account_id: account, firstname_th: "E2E", lastname_th: "Member", hash_cid: "0".repeat(64), organization: [] },
      });
    }
    if (url.pathname === "/") return json(200, { status: "ok" });
    json(404, { message: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(FAKE_MOPH_ID_PORT, "127.0.0.1", resolve));
  return {
    healthClientId,
    healthClientSecret,
    providerClientId,
    providerSecretKey,
    signInAs: (id) => {
      accountId = id;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
