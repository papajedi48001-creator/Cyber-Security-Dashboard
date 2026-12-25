import { describe, expect, it } from "vitest";
import { providerIdServerDefaults } from "./server-defaults";

describe("PROVIDER_ID_* server defaults", () => {
  it("reads values directly or from *_FILE, like BackOffice", () => {
    const files: Record<string, string> = { "/run/secrets/health": "health-secret\n", "/run/secrets/key": "provider-key\n" };
    const defaults = providerIdServerDefaults(
      {
        PROVIDER_ID_ENV: "uat",
        PROVIDER_ID_HEALTH_CLIENT_ID: "health-client",
        PROVIDER_ID_HEALTH_CLIENT_SECRET_FILE: "/run/secrets/health",
        PROVIDER_ID_CLIENT_ID: "provider-client",
        PROVIDER_ID_SECRET_KEY_FILE: "/run/secrets/key",
      },
      (path) => {
        const value = files[path];
        if (value === undefined) throw new Error("ENOENT");
        return value;
      },
    );
    expect(defaults).toEqual({
      environment: "uat",
      healthClientId: "health-client",
      healthClientSecret: "health-secret",
      providerClientId: "provider-client",
      providerSecretKey: "provider-key",
    });
  });

  it("leaves a value out when it is missing or its file cannot be read", () => {
    const defaults = providerIdServerDefaults({ PROVIDER_ID_ENV: "nonsense", PROVIDER_ID_SECRET_KEY_FILE: "/missing" }, () => {
      throw new Error("ENOENT");
    });
    expect(defaults).toEqual({
      environment: undefined,
      healthClientId: undefined,
      healthClientSecret: undefined,
      providerClientId: undefined,
      providerSecretKey: undefined,
    });
  });
});
