import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createAuditLog, InMemoryAuditStore } from "../audit";
import { ForbiddenError } from "../auth/authorize";
import { createSecretBox } from "../settings/secrets";
import { createReplicaServerSettings, InMemoryReplicaServerStore, ReplicaServerError, replicaServerSource } from "./servers";

const admin = { id: "u-admin", username: "admin", role: "SECURITY_ADMINISTRATOR" as const };
const operator = { id: "u-op", username: "op", role: "SECURITY_OPERATOR" as const };
const NOW = new Date("2026-12-07T06:00:00Z");

// Documentation addresses only (RFC 5737); never real hosts.
const INPUT = { name: "HOSxP ในโรงพยาบาล", host: "198.51.100.52", port: "3306", username: "portal-monitor", secret: "synthetic-monitor-pw", connection: "hosxp" };

function setup(opts: { key?: boolean } = {}) {
  const store = new InMemoryReplicaServerStore();
  const auditStore = new InMemoryAuditStore();
  let n = 0;
  const service = createReplicaServerSettings({
    store,
    audit: createAuditLog(auditStore),
    box: opts.key === false ? null : createSecretBox(randomBytes(32)),
    clock: () => NOW,
    newId: () => `srv${++n}`,
  });
  return { store, auditStore, service };
}

describe("replica server settings", () => {
  it("adds a server, lists it without the password, and audits without it", async () => {
    const { service, auditStore } = setup();
    const id = await service.add(admin, INPUT, "c");
    const [view] = await service.list(admin);
    expect(view).toMatchObject({ id, name: "HOSxP ในโรงพยาบาล", host: "198.51.100.52", port: 3306, username: "portal-monitor", connection: "hosxp", enabled: true, secretSet: true });
    expect(JSON.stringify(await service.list(admin))).not.toContain("synthetic-monitor-pw");
    expect(auditStore.records.at(-1)).toMatchObject({ action: "replica_server.added", targetId: id });
    expect(JSON.stringify(auditStore.records)).not.toContain("synthetic-monitor-pw");
  });

  it("gives the worker a monitor URL per enabled server, with the password encoded", async () => {
    const { service } = setup();
    const id = await service.add(admin, { ...INPUT, secret: "p@ss:w/rd#1" }, "c");
    const [target] = await service.enabledTargets();
    expect(target).toMatchObject({ id, source: replicaServerSource(id), subject: "HOSxP ในโรงพยาบาล", connection: "hosxp" });
    const url = new URL(target!.url);
    expect(url.protocol).toBe("mysql:");
    expect(url.hostname).toBe("198.51.100.52");
    expect(url.port).toBe("3306");
    expect(decodeURIComponent(url.username)).toBe("portal-monitor");
    expect(decodeURIComponent(url.password)).toBe("p@ss:w/rd#1");
  });

  it("stops checking a disabled server and keeps the stored password on a blank edit", async () => {
    const { service } = setup();
    const id = await service.add(admin, INPUT, "c");
    await service.update(admin, id, { ...INPUT, name: "replica .252", secret: "" }, "c");
    expect((await service.enabledTargets())[0]).toMatchObject({ subject: "replica .252" });
    expect(decodeURIComponent(new URL((await service.enabledTargets())[0]!.url).password)).toBe("synthetic-monitor-pw");
    await service.setEnabled(admin, id, false, "c");
    expect(await service.enabledTargets()).toEqual([]);
    expect((await service.list(admin))[0]).toMatchObject({ enabled: false });
  });

  it("gives one server's monitor URL for a test, even while it is disabled", async () => {
    const { service } = setup();
    const id = await service.add(admin, INPUT, "c");
    await service.setEnabled(admin, id, false, "c");
    expect(await service.target(admin, id)).toMatchObject({ id, connection: "hosxp" });
    await expect(service.target(operator, id)).rejects.toThrow(ForbiddenError);
    await expect(service.target(admin, "missing")).rejects.toThrow(ReplicaServerError);
  });

  it("validates host, port, account, connection and unique names", async () => {
    const { service } = setup();
    await service.add(admin, INPUT, "c");
    await expect(service.add(admin, { ...INPUT, name: "other", host: "bad host;" }, "c")).rejects.toThrow(ReplicaServerError);
    await expect(service.add(admin, { ...INPUT, name: "other", port: "70000" }, "c")).rejects.toThrow(ReplicaServerError);
    await expect(service.add(admin, { ...INPUT, name: "other", username: "" }, "c")).rejects.toThrow(ReplicaServerError);
    await expect(service.add(admin, { ...INPUT, name: "other", connection: "hos xp;" }, "c")).rejects.toThrow(ReplicaServerError);
    await expect(service.add(admin, { ...INPUT, name: "other", secret: "" }, "c")).rejects.toThrow(ReplicaServerError);
    await expect(service.add(admin, INPUT, "c")).rejects.toThrow(ReplicaServerError);
  });

  it("needs the settings encryption key to save", async () => {
    const { service } = setup({ key: false });
    expect(service.encryptionReady).toBe(false);
    await expect(service.add(admin, INPUT, "c")).rejects.toThrow(ReplicaServerError);
    expect(await service.enabledTargets()).toEqual([]);
  });

  it("is for administrators only", async () => {
    const { service } = setup();
    await expect(service.list(operator)).rejects.toThrow(ForbiddenError);
    await expect(service.add(operator, INPUT, "c")).rejects.toThrow(ForbiddenError);
  });
});
