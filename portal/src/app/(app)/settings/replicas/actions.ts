"use server";

import { revalidatePath } from "next/cache";
import { readReplicaStatusOnce } from "@/lib/db/replica-store";
import { ReplicaServerError, type ReplicaServerInput } from "@/lib/replica/servers";
import { evaluateReplicaStatus, sanitizeReplicaError } from "@/lib/replica/status";
import { getServices, newCorrelationId } from "@/lib/server/context";
import { requireActionSession } from "@/lib/server/session";
import { formDraft, type FormDraft } from "@/lib/ui/form-draft";

export interface ReplicaServerFormState {
  ok?: boolean;
  message?: string;
  /** What admin typed, without the password, so a refused form is not wiped. */
  draft?: FormDraft;
}

const DRAFT_FIELDS = ["name", "host", "port", "username", "connection"] as const;

const field = (form: FormData, name: string) => form.get(name)?.toString() ?? "";

function input(form: FormData): ReplicaServerInput {
  return {
    name: field(form, "name"),
    host: field(form, "host"),
    port: field(form, "port"),
    username: field(form, "username"),
    secret: field(form, "secret"),
    connection: field(form, "connection"),
  };
}

async function guard(run: () => Promise<string>, form?: FormData): Promise<ReplicaServerFormState> {
  try {
    const message = await run();
    revalidatePath("/settings/replicas");
    revalidatePath("/replica");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof ReplicaServerError) return { ok: false, message: error.message, draft: form ? formDraft(form, DRAFT_FIELDS) : undefined };
    throw error;
  }
}

export async function addReplicaServerAction(_state: ReplicaServerFormState, form: FormData): Promise<ReplicaServerFormState> {
  const session = await requireActionSession("config.manage", form);
  return guard(async () => {
    await getServices().replicaServers.add(session.user, input(form), newCorrelationId());
    return "เพิ่มแล้ว Portal จะเริ่มตรวจภายใน 5 นาที รหัสจะไม่แสดงอีก";
  }, form);
}

export async function saveReplicaServerAction(_state: ReplicaServerFormState, form: FormData): Promise<ReplicaServerFormState> {
  const session = await requireActionSession("config.manage", form);
  return guard(async () => {
    await getServices().replicaServers.update(session.user, field(form, "id"), input(form), newCorrelationId());
    return "บันทึกแล้ว";
  }, form);
}

export async function toggleReplicaServerAction(_state: ReplicaServerFormState, form: FormData): Promise<ReplicaServerFormState> {
  const session = await requireActionSession("config.manage", form);
  const enabled = field(form, "enabled") === "true";
  return guard(async () => {
    await getServices().replicaServers.setEnabled(session.user, field(form, "id"), enabled, newCorrelationId());
    return enabled ? "เริ่มตรวจแล้ว" : "หยุดตรวจแล้ว ผลตรวจเดิมยังเก็บไว้";
  });
}

/** One read-only status read with the saved values. Audited; the result names no password. */
export async function testReplicaServerAction(_state: ReplicaServerFormState, form: FormData): Promise<ReplicaServerFormState> {
  const session = await requireActionSession("config.manage", form);
  const id = field(form, "id");
  const { replicaServers, audit } = getServices();
  let result: ReplicaServerFormState;
  try {
    const target = await replicaServers.target(session.user, id);
    const observation = evaluateReplicaStatus(await readReplicaStatusOnce(target.url, target.connection));
    const lag = observation.lagSeconds === null ? "ไม่ทราบ" : `${observation.lagSeconds} วินาที`;
    result =
      observation.state === "healthy"
        ? { ok: true, message: `เชื่อมต่อสำเร็จ · replication ทำงานปกติ · ล่าช้า ${lag}` }
        : { ok: false, message: `เชื่อมต่อได้ แต่สถานะเป็น ${observation.state}${observation.error ? ` · ${observation.error}` : ""}` };
  } catch (error) {
    if (error instanceof ReplicaServerError) return { ok: false, message: error.message };
    result = { ok: false, message: `เชื่อมต่อไม่สำเร็จ: ${sanitizeReplicaError(error)}` };
  }
  await audit.append({
    actor: { id: session.user.id, label: session.user.username },
    action: "replica_server.tested",
    target: { type: "ReplicaServer", id },
    metadata: { result: result.ok ? "ok" : "failed" },
    correlationId: newCorrelationId(),
  });
  return result;
}
