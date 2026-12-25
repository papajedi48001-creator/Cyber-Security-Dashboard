"use server";

import { revalidatePath } from "next/cache";
import { ProviderUnavailableError } from "@/lib/auth/provider-id/client";
import { unavailableHint } from "@/lib/auth/provider-id/hint";
import { isProviderIdEnvironment, ProviderIdSettingsError } from "@/lib/auth/provider-id/settings";
import { getServices, newCorrelationId } from "@/lib/server/context";
import { requireActionSession } from "@/lib/server/session";

export interface SettingsState {
  error?: string;
  saved?: boolean;
  check?: { ok: boolean; message: string };
}

const text = (form: FormData, name: string) => form.get(name)?.toString() ?? "";

export async function saveProviderIdAction(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const session = await requireActionSession("config.manage", form);
  try {
    await getServices().providerIdSettings.save(
      session.user,
      {
        enabled: form.get("enabled") === "on",
        environment: text(form, "environment"),
        healthClientId: text(form, "healthClientId"),
        healthClientSecret: text(form, "healthClientSecret"),
        providerClientId: text(form, "providerClientId"),
        providerSecretKey: text(form, "providerSecretKey"),
        portalMfa: form.get("portalMfa") === "on",
      },
      newCorrelationId(),
    );
  } catch (error) {
    if (error instanceof ProviderIdSettingsError) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/provider-id");
  return { saved: true };
}

/** Checks that the Portal server reaches MOPH ID and Provider ID for the environment on the form; no secret is sent. */
export async function checkConnectionAction(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const session = await requireActionSession("config.manage", form);
  const { providerIdSettings, providerIdClient } = getServices();
  const environment = text(form, "environment").trim() || (await providerIdSettings.view(session.user)).environment;
  if (!isProviderIdEnvironment(environment)) return { check: { ok: false, message: "เลือกสภาพแวดล้อม prd หรือ uat ก่อน" } };
  try {
    const { reached } = await providerIdClient({
      ...providerIdSettings.endpoints(environment),
      healthClientId: "check",
      healthClientSecret: "",
      providerClientId: "check",
      providerSecretKey: "",
      redirectUri: providerIdSettings.redirectUri,
    }).check();
    return { check: { ok: true, message: `ติดต่อได้ทั้ง MOPH ID และ Provider ID (${reached.join(", ")})` } };
  } catch (error) {
    if (!(error instanceof ProviderUnavailableError)) throw error;
    return {
      check: { ok: false, message: `ติดต่อ ${error.host ?? "กระทรวง"} ไม่ได้ (${error.reason}) ${unavailableHint(error.reason)}` },
    };
  }
}
