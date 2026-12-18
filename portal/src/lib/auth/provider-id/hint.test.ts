import { describe, expect, it } from "vitest";
import { unavailableHint } from "./hint";

describe("unavailableHint", () => {
  it("points the admin at the right fix for each failure", () => {
    expect(unavailableHint("unreachable: ENOTFOUND")).toContain("DNS");
    expect(unavailableHint("unreachable: EAI_AGAIN")).toContain("DNS");
    expect(unavailableHint("unreachable: ECONNREFUSED")).toContain("firewall");
    expect(unavailableHint("unreachable: timeout")).toContain("firewall");
    expect(unavailableHint("unreachable: UNABLE_TO_VERIFY_LEAF_SIGNATURE")).toContain("ใบรับรอง CA");
    expect(unavailableHint("unreachable: CERT_HAS_EXPIRED")).toContain("หมดอายุ");
    expect(unavailableHint("discovery 403")).toContain("allow");
    expect(unavailableHint("discovery does not match the configured issuer")).toContain("ที่อยู่ portal");
  });

  it("falls back to the full checklist", () => {
    expect(unavailableHint("unreachable")).toContain("DNS");
  });
});
