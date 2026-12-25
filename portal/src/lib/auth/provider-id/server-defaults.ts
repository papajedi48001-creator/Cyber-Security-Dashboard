// PROVIDER_ID_* values the server supplies (ADR 0021), named as in BackOffice so one host can hand both
// apps the same ministry client. NAME_FILE points at a file holding the value (a Docker secret).
// Read when the Portal starts; restart it after changing a value. The settings page wins field by field.
import { readFileSync } from "node:fs";
import type { ProviderIdServerDefaults } from "./settings";

type Env = Record<string, string | undefined>;

function read(env: Env, name: string, readFile: (path: string) => string): string | undefined {
  const direct = env[name]?.trim();
  if (direct) return direct;
  const path = env[`${name}_FILE`]?.trim();
  if (!path) return undefined;
  try {
    return readFile(path).trim() || undefined;
  } catch {
    // Never log the file's content; the settings page shows the value as missing.
    console.warn(`${name}_FILE cannot be read; Provider ID uses the settings page only`);
    return undefined;
  }
}

export function providerIdServerDefaults(
  env: Env = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): ProviderIdServerDefaults {
  const environment = env.PROVIDER_ID_ENV?.trim();
  return {
    environment: environment === "uat" || environment === "prd" ? environment : undefined,
    healthClientId: read(env, "PROVIDER_ID_HEALTH_CLIENT_ID", readFile),
    healthClientSecret: read(env, "PROVIDER_ID_HEALTH_CLIENT_SECRET", readFile),
    providerClientId: read(env, "PROVIDER_ID_CLIENT_ID", readFile),
    providerSecretKey: read(env, "PROVIDER_ID_SECRET_KEY", readFile),
  };
}
