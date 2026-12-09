import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { httpsFetch } from "./client";

// A throwaway self-signed server stands in for a Membership Portal on an internal CA.
let server: Server;
let base: string;
let cert: string;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "pid-https-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
    "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"),
  ], { stdio: "ignore" });
  cert = readFileSync(join(dir, "c.pem"), "utf8");
  server = createServer({ key: readFileSync(join(dir, "k.pem")), cert }, (req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(req.url === "/missing" ? 404 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify({ method: req.method, auth: req.headers.authorization ?? null, body }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `https://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("httpsFetch", () => {
  it("trusts the configured CA and sends method, headers and body", async () => {
    const response = await httpsFetch(cert)(`${base}/oidc/token`, { method: "POST", headers: { authorization: "Basic abc" }, body: "a=1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ method: "POST", auth: "Basic abc", body: "a=1" });
    expect((await httpsFetch(cert)(`${base}/missing`)).status).toBe(404);
  });

  it("refuses a server whose certificate it does not trust, and plain http", async () => {
    await expect(httpsFetch(null)(`${base}/x`)).rejects.toThrow();
    await expect(httpsFetch(cert)("http://localhost/x")).rejects.toThrow();
  });
});
