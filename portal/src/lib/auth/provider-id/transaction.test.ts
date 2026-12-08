import { describe, expect, it } from "vitest";
import { openTransaction, sealTransaction, type ProviderTransaction } from "./transaction";

const SECRET = "s".repeat(48);
const NOW = new Date("2026-12-08T05:00:00Z");
const TX: ProviderTransaction = { state: "state-1", nonce: "nonce-1", verifier: "v".repeat(43), purpose: "login" };

describe("Provider ID transaction cookie", () => {
  it("round-trips and hides its contents", () => {
    const sealed = sealTransaction(TX, SECRET, NOW);
    expect(sealed).not.toContain("state-1");
    expect(Buffer.from(sealed, "base64url").toString("latin1")).not.toContain("nonce-1");
    expect(openTransaction(sealed, SECRET, NOW)).toEqual(TX);
  });

  it("keeps the session it links to", () => {
    const link: ProviderTransaction = { ...TX, purpose: "link", sessionId: "a".repeat(64) };
    expect(openTransaction(sealTransaction(link, SECRET, NOW), SECRET, NOW)).toEqual(link);
  });

  it("refuses a tampered, foreign or expired cookie", () => {
    const sealed = sealTransaction(TX, SECRET, NOW);
    const bytes = Buffer.from(sealed, "base64url");
    bytes[bytes.length - 1]! ^= 1;
    expect(openTransaction(bytes.toString("base64url"), SECRET, NOW)).toBeNull();
    expect(openTransaction(sealed, "t".repeat(48), NOW)).toBeNull();
    expect(openTransaction(sealed, SECRET, new Date(NOW.getTime() + 11 * 60_000))).toBeNull();
    expect(openTransaction("", SECRET, NOW)).toBeNull();
    expect(openTransaction("garbage", SECRET, NOW)).toBeNull();
  });
});
