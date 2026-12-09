// A stand-in for the hospital Membership Portal's OpenID Provider (radius-server ADR 0010/0018)
// for browser tests: discovery, authorize (signs the member straight in), token and JWKS, over
// https with a throwaway self-signed certificate. Synthetic member IDs only.
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface FakeMembershipPortal {
  issuer: string;
  caCertPem: string;
  clientId: string;
  clientSecret: string;
  /** The member the next authorize request signs in as. */
  signInAs(memberId: string): void;
  /** Where authorize sends the browser back; the e2e Portal runs on http://localhost, not PORTAL_BASE_URL. */
  callbackBase: string;
  close(): Promise<void>;
}

export async function startFakeMembershipPortal(callbackBase: string): Promise<FakeMembershipPortal> {
  const dir = mkdtempSync(join(tmpdir(), "fake-membership-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
    "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"),
  ], { stdio: "ignore" });
  const caCertPem = readFileSync(join(dir, "c.pem"), "utf8");
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "e2e", alg: "ES256", use: "sig" };
  const clientId = "security-portal";
  const clientSecret = randomBytes(36).toString("base64url");
  const codes = new Map<string, { memberId: string; nonce: string; challenge: string; redirectUri: string }>();
  let memberId = "e2e-member-1";
  let issuer = "";

  const server: Server = createServer({ key: readFileSync(join(dir, "k.pem")), cert: caCertPem }, (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/.well-known/openid-configuration")
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/oidc/authorize`,
        token_endpoint: `${issuer}/oidc/token`,
        jwks_uri: `${issuer}/oidc/jwks`,
        id_token_signing_alg_values_supported: ["ES256"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
      });
    if (url.pathname === "/oidc/jwks") return json(200, { keys: [jwk] });
    if (url.pathname === "/oidc/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== clientId || q.get("code_challenge_method") !== "S256") return json(400, { error: "invalid_request" });
      const code = randomBytes(24).toString("base64url");
      codes.set(code, { memberId, nonce: q.get("nonce") ?? "", challenge: q.get("code_challenge") ?? "", redirectUri: q.get("redirect_uri") ?? "" });
      const back = new URL("/login/provider-id/callback", callbackBase);
      back.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString();
      res.writeHead(303, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/oidc/token" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const expected = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
        if (req.headers.authorization !== expected) return json(401, { error: "invalid_client" });
        const form = new URLSearchParams(body);
        const entry = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
        if (!entry || entry.challenge !== challenge || entry.redirectUri !== form.get("redirect_uri")) return json(400, { error: "invalid_grant" });
        const now = Math.floor(Date.now() / 1000);
        const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
        const signing = `${b64({ alg: "ES256", kid: "e2e", typ: "JWT" })}.${b64({
          iss: issuer, aud: clientId, sub: entry.memberId, iat: now, exp: now + 300, nonce: entry.nonce, auth_time: now, name: "E2E Member",
        })}`;
        const signature = sign("sha256", Buffer.from(signing), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
        json(200, { id_token: `${signing}.${signature}`, token_type: "Bearer", expires_in: 300 });
      });
      return;
    }
    json(404, { error: "not_found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `https://localhost:${(server.address() as AddressInfo).port}`;
  return {
    issuer,
    caCertPem,
    clientId,
    clientSecret,
    callbackBase,
    signInAs: (id) => {
      memberId = id;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
