import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config";

const SECRET = "s".repeat(48);
const VALID_ENV = {
  DATABASE_URL: "mysql://portal:secret-db-password@127.0.0.1:3306/portal",
  SESSION_SECRET: SECRET,
  TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAZUH_INDEXER_URL: "https://192.0.2.20:9200",
  WAZUH_DASHBOARD_URL: "https://192.0.2.20",
  WAZUH_INDEXER_USERNAME: "svc-portal",
  WAZUH_INDEXER_PASSWORD: "secret-wazuh-password",
  TRUSTED_NETWORKS: "192.0.2.0/24, 198.51.100.0/24",
  PORTAL_BASE_URL: "https://portal.hospital.example",
};

function expectConfigError(env: Record<string, string | undefined>, variable: string) {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toContain(variable);
    return error as ConfigError;
  }
  throw new Error(`expected ConfigError for ${variable}`);
}

describe("loadConfig", () => {
  it("leaves the Provider ID hosts to the environment setting unless a test overrides them", () => {
    expect(loadConfig(VALID_ENV).providerIdEndpoints).toEqual({});
    expect(
      loadConfig({ ...VALID_ENV, PROVIDER_ID_HEALTH_URL: "http://127.0.0.1:3190/", PROVIDER_ID_API_URL: "https://provider.test.example" })
        .providerIdEndpoints,
    ).toEqual({ healthUrl: "http://127.0.0.1:3190", apiUrl: "https://provider.test.example" });
    // Only https, or plain http to this machine (the browser tests' fake ministry).
    expectConfigError({ ...VALID_ENV, PROVIDER_ID_HEALTH_URL: "http://moph.example" }, "PROVIDER_ID_HEALTH_URL");
    expectConfigError({ ...VALID_ENV, PROVIDER_ID_API_URL: "ftp://127.0.0.1" }, "PROVIDER_ID_API_URL");
  });

  it("parses a complete configuration", () => {
    const config = loadConfig(VALID_ENV);
    expect(config.wazuh.indexerUrl).toBe("https://192.0.2.20:9200");
    expect(config.wazuh.pollIntervalSeconds).toBe(60);
    expect(config.trustedNetworks).toEqual(["192.0.2.0/24", "198.51.100.0/24"]);
    expect(config.totpEncryptionKey).toHaveLength(32);
    expect(config.timeZone).toBe("Asia/Bangkok");
  });

  it.each([
    "DATABASE_URL",
    "SESSION_SECRET",
    "TOTP_ENCRYPTION_KEY",
    "WAZUH_INDEXER_URL",
    "WAZUH_DASHBOARD_URL",
    "WAZUH_INDEXER_USERNAME",
    "WAZUH_INDEXER_PASSWORD",
    "TRUSTED_NETWORKS",
    "PORTAL_BASE_URL",
  ])("fails when %s is missing", (variable) => {
    expectConfigError({ ...VALID_ENV, [variable]: undefined }, variable);
  });

  it("reports every problem at once", () => {
    const error = expectConfigError({}, "DATABASE_URL");
    expect(error.variables.length).toBeGreaterThanOrEqual(8);
  });

  it("never echoes secret values in the error message", () => {
    const error = expectConfigError(
      { ...VALID_ENV, SESSION_SECRET: "short-secret-value", WAZUH_INDEXER_URL: "http://secret-wazuh-password@x" },
      "SESSION_SECRET",
    );
    expect(error.message).not.toContain("short-secret-value");
    expect(error.message).not.toContain("secret-wazuh-password");
    expect(error.message).not.toContain("secret-db-password");
  });

  it("requires a long session secret", () => {
    expectConfigError({ ...VALID_ENV, SESSION_SECRET: "too-short" }, "SESSION_SECRET");
  });

  it("requires a 32-byte TOTP encryption key", () => {
    expectConfigError({ ...VALID_ENV, TOTP_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }, "TOTP_ENCRYPTION_KEY");
    expectConfigError({ ...VALID_ENV, SETTINGS_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }, "SETTINGS_ENCRYPTION_KEY");
  });

  it("requires HTTPS for the Wazuh Indexer and the Portal", () => {
    expectConfigError({ ...VALID_ENV, WAZUH_INDEXER_URL: "http://192.0.2.20:9200" }, "WAZUH_INDEXER_URL");
    expectConfigError({ ...VALID_ENV, PORTAL_BASE_URL: "http://portal" }, "PORTAL_BASE_URL");
  });

  it("rejects trusted networks that open the Portal to everyone", () => {
    expectConfigError({ ...VALID_ENV, TRUSTED_NETWORKS: "0.0.0.0/0" }, "TRUSTED_NETWORKS");
    expectConfigError({ ...VALID_ENV, TRUSTED_NETWORKS: "not-a-network" }, "TRUSTED_NETWORKS");
  });

  it("caps the Wazuh poll interval so P1 targets hold", () => {
    expect(loadConfig({ ...VALID_ENV, WAZUH_POLL_INTERVAL_SECONDS: "30" }).wazuh.pollIntervalSeconds).toBe(30);
    expectConfigError({ ...VALID_ENV, WAZUH_POLL_INTERVAL_SECONDS: "300" }, "WAZUH_POLL_INTERVAL_SECONDS");
  });

  it("configures notification channels only when complete", () => {
    expect(loadConfig(VALID_ENV).notifications).toEqual({ email: undefined, line: undefined });
    const config = loadConfig({
      ...VALID_ENV,
      SMTP_HOST: "smtp.hospital.example",
      SMTP_FROM: "soc@hospital.example",
      NOTIFY_EMAIL_TO: "a@hospital.example, b@hospital.example",
      LINE_CHANNEL_ACCESS_TOKEN: "line-token",
      LINE_TO: "Cgroup",
    });
    expect(config.notifications.email).toMatchObject({ port: 587, to: ["a@hospital.example", "b@hospital.example"] });
    expect(config.notifications.line).toEqual({ accessToken: "line-token", to: "Cgroup" });
    expectConfigError({ ...VALID_ENV, SMTP_HOST: "smtp", SMTP_FROM: "soc@h" }, "NOTIFY_EMAIL_TO");
    expectConfigError({ ...VALID_ENV, LINE_CHANNEL_ACCESS_TOKEN: "t" }, "LINE_TO");
    expectConfigError({ ...VALID_ENV, SMTP_HOST: "smtp", SMTP_FROM: "s@h", NOTIFY_EMAIL_TO: "a@h", SMTP_USER: "u" }, "SMTP_PASSWORD");
  });

  it("enables the backup evidence inbox only with an absolute path", () => {
    expect(loadConfig(VALID_ENV).backupEvidenceInbox).toBeUndefined();
    expect(loadConfig({ ...VALID_ENV, BACKUP_EVIDENCE_INBOX: "/var/spool/portal/backup-evidence" }).backupEvidenceInbox).toBe(
      "/var/spool/portal/backup-evidence",
    );
    expectConfigError({ ...VALID_ENV, BACKUP_EVIDENCE_INBOX: "relative/inbox" }, "BACKUP_EVIDENCE_INBOX");
  });

  it("reads GDCC backup files only from absolute paths, and needs the status for requests", () => {
    expect(loadConfig(VALID_ENV).gdccFiles).toBeUndefined();
    expect(loadConfig({ ...VALID_ENV, GDCC_FILES_STATUS_PATH: "/var/lib/portal/gdcc-files/status.json" }).gdccFiles).toEqual({
      statusPath: "/var/lib/portal/gdcc-files/status.json",
    });
    expect(
      loadConfig({ ...VALID_ENV, GDCC_FILES_STATUS_PATH: "/var/lib/portal/gdcc-files/status.json", GDCC_FILES_REQUESTS_OUTBOX: "/var/spool/portal/gdcc-requests" })
        .gdccFiles,
    ).toEqual({ statusPath: "/var/lib/portal/gdcc-files/status.json", requestsOutbox: "/var/spool/portal/gdcc-requests" });
    expectConfigError({ ...VALID_ENV, GDCC_FILES_STATUS_PATH: "status.json" }, "GDCC_FILES_STATUS_PATH");
    expectConfigError({ ...VALID_ENV, GDCC_FILES_REQUESTS_OUTBOX: "/var/spool/portal/gdcc-requests" }, "GDCC_FILES_STATUS_PATH");
  });

  it("shows sftp download commands only with a user@host restore destination", () => {
    const base = { ...VALID_ENV, GDCC_FILES_STATUS_PATH: "/var/lib/portal/gdcc-files/status.json" };
    expect(loadConfig(base).gdccFiles?.restoreDestination).toBeUndefined();
    expect(loadConfig({ ...base, GDCC_RESTORE_DESTINATION: "hosxp-restore@gdcc.example" }).gdccFiles?.restoreDestination).toBe(
      "hosxp-restore@gdcc.example",
    );
    expectConfigError({ ...base, GDCC_RESTORE_DESTINATION: "gdcc.example; rm" }, "GDCC_RESTORE_DESTINATION");
    expectConfigError({ ...VALID_ENV, GDCC_RESTORE_DESTINATION: "hosxp-restore@gdcc.example" }, "GDCC_FILES_STATUS_PATH");
  });

  it("enables replica monitoring only with a mysql URL and never echoes it", () => {
    expect(loadConfig(VALID_ENV).replicaMonitorUrl).toBeUndefined();
    const url = "mysql://portal-monitor:secret-monitor-password@198.51.100.40:3306/";
    expect(loadConfig({ ...VALID_ENV, PORTAL_REPLICA_MONITOR_URL: url }).replicaMonitorUrl).toBe(url);
    const error = expectConfigError({ ...VALID_ENV, PORTAL_REPLICA_MONITOR_URL: "https://secret-monitor-password@x" }, "PORTAL_REPLICA_MONITOR_URL");
    expect(error.message).not.toContain("secret-monitor-password");
  });

  it("reads replica connection names for multi-source replication", () => {
    const url = "mysql://portal-monitor:x@198.51.100.40:3306/";
    expect(loadConfig(VALID_ENV).replicaConnections).toEqual({ portalConnection: "" });
    expect(
      loadConfig({ ...VALID_ENV, PORTAL_REPLICA_MONITOR_URL: url, PORTAL_REPLICA_CONNECTION: "portal", HOSXP_REPLICA_CONNECTION: "hosxp" })
        .replicaConnections,
    ).toEqual({ portalConnection: "portal", hosxpConnection: "hosxp" });
    expectConfigError({ ...VALID_ENV, PORTAL_REPLICA_MONITOR_URL: url, HOSXP_REPLICA_CONNECTION: "hos xp;" }, "HOSXP_REPLICA_CONNECTION");
    expectConfigError({ ...VALID_ENV, HOSXP_REPLICA_CONNECTION: "hosxp" }, "PORTAL_REPLICA_MONITOR_URL");
  });

  it("turns off the Portal replica check when PORTAL_REPLICA_CONNECTION is off", () => {
    const url = "mysql://portal-monitor:x@198.51.100.40:3306/";
    for (const off of ["off", "OFF", " off "])
      expect(
        loadConfig({ ...VALID_ENV, PORTAL_REPLICA_MONITOR_URL: url, PORTAL_REPLICA_CONNECTION: off, HOSXP_REPLICA_CONNECTION: "hosxp" })
          .replicaConnections,
      ).toEqual({ portalConnection: null, hosxpConnection: "hosxp" });
  });

  it("configures the Cloudflare connector only with a valid zone", () => {
    expect(loadConfig(VALID_ENV).cloudflare).toBeUndefined();
    const zone = "0123456789abcdef0123456789abcdef";
    expect(loadConfig({ ...VALID_ENV, CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ZONE_ID: zone }).cloudflare).toEqual({ apiToken: "t", zoneId: zone });
    expectConfigError({ ...VALID_ENV, CLOUDFLARE_API_TOKEN: "t" }, "CLOUDFLARE_ZONE_ID");
    expectConfigError({ ...VALID_ENV, CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ZONE_ID: "example.com" }, "CLOUDFLARE_ZONE_ID");
  });
});

describe("settings encryption key", () => {
  it("is optional and parsed when set", () => {
    expect(loadConfig(VALID_ENV).settingsEncryptionKey).toBeNull();
    expect(loadConfig({ ...VALID_ENV, SETTINGS_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64") }).settingsEncryptionKey?.length).toBe(32);
  });

  it("reads an optional Replica Reporter token and rejects a short one without echoing it", () => {
    expect(loadConfig(VALID_ENV).replicaReportToken).toBeUndefined();
    const token = "a".repeat(64);
    expect(loadConfig({ ...VALID_ENV, REPLICA_REPORT_TOKEN: token }).replicaReportToken).toBe(token);
    expect(() => loadConfig({ ...VALID_ENV, REPLICA_REPORT_TOKEN: "short-secret" })).toThrow(/REPLICA_REPORT_TOKEN/);
    expect(() => loadConfig({ ...VALID_ENV, REPLICA_REPORT_TOKEN: "short-secret" })).not.toThrow(/short-secret/);
  });
});
