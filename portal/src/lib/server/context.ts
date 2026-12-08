import { randomUUID } from "node:crypto";
import { createAssetService, type AssetService } from "../assets/service";
import { createAuditLog, type AuditLog } from "../audit";
import { createProviderIdClient, type ProviderIdClient } from "../auth/provider-id/client";
import { createProviderIdFlow, type ProviderIdFlow } from "../auth/provider-id/flow";
import { createProviderIdSettings, deriveSettingsKey, type ActiveProviderId, type ProviderIdSettings } from "../auth/provider-id/settings";
import { PrismaProviderIdSettingStore } from "../db/provider-id-setting-store";
import { createAuthService, type AuthService } from "../auth/service";
import { loadConfig, type PortalConfig } from "../config";
import { prisma } from "../db/client";
import { PrismaAssetStore } from "../db/asset-store";
import { PrismaAuditStore } from "../db/audit-store";
import { PrismaBackupStore } from "../db/backup-store";
import { PrismaBackupFileRequestStore } from "../db/backup-file-store";
import { createBackupFileService, type BackupFileService } from "../backup-files/service";
import { createBackupService, type BackupService } from "../backups/service";
import { PrismaDeliveryStore } from "../db/delivery-store";
import { PrismaIncidentStore } from "../db/incident-store";
import { PrismaPortStore } from "../db/port-store";
import { PrismaDuoCheckStore, PrismaWafStore } from "../db/waf-duo-stores";
import { createCloudflareClient } from "../cloudflare/client";
import { createWafService, type WafService } from "../cloudflare/service";
import { createDuoManualCheckService, type DuoManualCheckService } from "../duo/manual-check";
import { createPortMonitorService, type PortMonitorService } from "../port-monitor/service";
import { createIncidentService, type IncidentService } from "../incidents/service";
import { createEmailChannel, createLineChannel } from "../notifications/channels";
import { createNotifier, type NotificationChannel, type Notifier } from "../notifications/delivery";
import { PrismaExternalIdentityStore, PrismaSessionStore, PrismaUserStore } from "../db/auth-stores";
import { PrismaReplicaStore } from "../db/replica-store";
import { replicaTargets, type ReplicaStore, type ReplicaTarget } from "../replica/service";

export interface Services {
  config: PortalConfig;
  audit: AuditLog;
  auth: AuthService;
  /** Provider ID Login through the Membership Portal (ADR 0012); off until enabled on the settings page. */
  providerId: ProviderIdFlow;
  providerIdSettings: ProviderIdSettings;
  /** A client for given settings; reused while the settings stay the same so discovery and keys stay cached. */
  providerIdClient: (active: ActiveProviderId) => ProviderIdClient;
  assets: AssetService;
  incidents: IncidentService;
  notifier: Notifier;
  backups: BackupService;
  /** HOSxP backup files on GDCC (ADR 0011); requests are enabled only with a requests outbox. */
  backupFiles: BackupFileService;
  ports: PortMonitorService;
  waf: WafService;
  duo: DuoManualCheckService;
  /** GDCC replica connections (Portal always, HOSxP when set): latest stored check, written by the worker. */
  replicas: (ReplicaTarget & { connection: string; configured: boolean; store: ReplicaStore })[];
}

let services: Services | undefined;

/** Builds services once per server process; fails fast on invalid configuration. */
export function getServices(): Services {
  if (services) return services;
  const config = loadConfig();
  const audit = createAuditLog(new PrismaAuditStore(prisma));
  const channels: NotificationChannel[] = [];
  if (config.notifications.email) channels.push(createEmailChannel(config.notifications.email));
  if (config.notifications.line) channels.push(createLineChannel(config.notifications.line));
  const notifier = createNotifier({
    store: new PrismaDeliveryStore(prisma),
    channels,
    audit,
    portalBaseUrl: config.portalBaseUrl,
  });
  const auth = createAuthService({
    users: new PrismaUserStore(prisma),
    sessions: new PrismaSessionStore(prisma),
    externalIdentities: new PrismaExternalIdentityStore(prisma),
    audit,
    totpKey: config.totpEncryptionKey,
  });
  const providerIdSettings = createProviderIdSettings({
    store: new PrismaProviderIdSettingStore(prisma),
    audit,
    key: deriveSettingsKey(config.totpEncryptionKey),
    redirectUri: `${config.portalBaseUrl}/login/provider-id/callback`,
  });
  let cachedClient: { key: string; client: ProviderIdClient } | undefined;
  const providerIdClient = (active: ActiveProviderId) => {
    const key = JSON.stringify(active);
    if (cachedClient?.key !== key) cachedClient = { key, client: createProviderIdClient(active) };
    return cachedClient.client;
  };
  const ports = createPortMonitorService({ store: new PrismaPortStore(prisma), audit });
  services = {
    config,
    audit,
    auth,
    providerId: createProviderIdFlow({
      active: providerIdSettings.active,
      clientFor: providerIdClient,
      auth,
      audit,
      sessionSecret: config.sessionSecret,
    }),
    providerIdSettings,
    providerIdClient,
    assets: createAssetService({ store: new PrismaAssetStore(prisma), audit }),
    incidents: createIncidentService({
      store: new PrismaIncidentStore(prisma),
      audit,
      notify: notifier.enqueue,
      suppressAlert: ports.isEgressExcepted,
    }),
    notifier,
    backups: createBackupService({ store: new PrismaBackupStore(prisma), audit }),
    backupFiles: createBackupFileService({
      store: new PrismaBackupFileRequestStore(prisma),
      audit,
      enabled: Boolean(config.gdccFiles?.requestsOutbox),
    }),
    ports,
    waf: createWafService({
      source: config.cloudflare ? createCloudflareClient(config.cloudflare) : null,
      store: new PrismaWafStore(prisma),
      audit,
    }),
    duo: createDuoManualCheckService({ store: new PrismaDuoCheckStore(prisma), audit }),
    replicas: replicaTargets(config.replicaConnections).map((target) => ({
      ...target,
      configured: Boolean(config.replicaMonitorUrl),
      store: new PrismaReplicaStore(prisma, target.source),
    })),
  };
  return services;
}

export const newCorrelationId = () => randomUUID();
