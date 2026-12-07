"use server";

import { revalidatePath } from "next/cache";
import { TableCompareError, type TableCompareInput } from "@/lib/replica/table-compare";
import { getServices, newCorrelationId } from "@/lib/server/context";
import { requireActionSession } from "@/lib/server/session";

export interface TableCompareFormState {
  ok?: boolean;
  message?: string;
}

const field = (form: FormData, name: string) => form.get(name)?.toString() ?? "";

function input(form: FormData): TableCompareInput {
  return {
    name: field(form, "name"),
    masterHost: field(form, "masterHost"),
    masterPort: field(form, "masterPort"),
    masterUser: field(form, "masterUser"),
    masterSecret: field(form, "masterSecret"),
    replicaHost: field(form, "replicaHost"),
    replicaPort: field(form, "replicaPort"),
    replicaUser: field(form, "replicaUser"),
    replicaSecret: field(form, "replicaSecret"),
    tables: field(form, "tables"),
    intervalMinutes: field(form, "intervalMinutes"),
  };
}

async function guard(run: () => Promise<string>): Promise<TableCompareFormState> {
  try {
    const message = await run();
    revalidatePath("/settings/table-compare");
    revalidatePath("/replica");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof TableCompareError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function addTableCompareAction(_state: TableCompareFormState, form: FormData): Promise<TableCompareFormState> {
  const session = await requireActionSession("config.manage", form);
  return guard(async () => {
    await getServices().tableCompare.add(session.user, input(form), newCorrelationId());
    return "เพิ่มแล้ว ผลแรกจะขึ้นภายใน 1-2 นาที รหัสจะไม่แสดงอีก";
  });
}

export async function saveTableCompareAction(_state: TableCompareFormState, form: FormData): Promise<TableCompareFormState> {
  const session = await requireActionSession("config.manage", form);
  return guard(async () => {
    await getServices().tableCompare.update(session.user, field(form, "id"), input(form), newCorrelationId());
    return "บันทึกแล้ว จะเทียบใหม่ภายใน 1-2 นาที";
  });
}

export async function toggleTableCompareAction(_state: TableCompareFormState, form: FormData): Promise<TableCompareFormState> {
  const session = await requireActionSession("config.manage", form);
  const enabled = field(form, "enabled") === "true";
  return guard(async () => {
    await getServices().tableCompare.setEnabled(session.user, field(form, "id"), enabled, newCorrelationId());
    return enabled ? "เริ่มเทียบแล้ว" : "หยุดเทียบแล้ว";
  });
}
