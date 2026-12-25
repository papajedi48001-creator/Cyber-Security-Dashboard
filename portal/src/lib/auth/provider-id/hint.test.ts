import { describe, expect, it } from "vitest";
import { unavailableHint } from "./hint";

describe("unavailableHint", () => {
  it.each([
    ["unreachable: ENOTFOUND", /DNS/],
    ["unreachable: EAI_AGAIN", /DNS/],
    ["unreachable: ETIMEDOUT", /firewall/],
    ["unreachable: timeout", /firewall/],
    ["unreachable: ECONNREFUSED", /firewall/],
    ["unreachable: UNABLE_TO_VERIFY_LEAF_SIGNATURE", /ใบรับรอง/],
    ["unreachable: SELF_SIGNED_CERT_IN_CHAIN", /ใบรับรอง/],
    ["health 502", /กระทรวง/],
    ["unreachable", /DNS, firewall/],
  ])("explains %s", (reason, hint) => {
    expect(unavailableHint(reason)).toMatch(hint);
  });
});
