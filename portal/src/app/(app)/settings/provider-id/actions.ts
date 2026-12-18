"use server";

import { revalidatePath } from "next/cache";
import { ProviderUnavailableError } from "@/lib/auth/provider-id/client";
import { unavailableHint } from "@/lib/auth/provider-id/hint";
import { ProviderIdSettingsError } from "@/lib/auth/provider-id/settings";
import { getServices, newCorrelationId } from "@/lib/server/context";
import { requireActionSession } from "@/lib/server/session";

export interface SettingsState {
  error?: string;
  saved?: boolean;
  /** A newly generated secret, shown once. */
  newSecret?: string;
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
        issuer: text(form, "issuer"),
        clientId: text(form, "clientId"),
        clientSecret: text(form, "clientSecret"),
        caCertPem: text(form, "caCertPem"),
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

export async function generateSecretAction(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const session = await requireActionSession("config.manage", form);
  const newSecret = await getServices().providerIdSettings.generateSecret(session.user, newCorrelationId());
  revalidatePath("/settings/provider-id");
  return { newSecret };
}

/** Reads discovery and the signing keys with the values on the form (secret and enabled state are not needed). */
export async function checkConnectionAction(_state: SettingsState, form: FormData): Promise<SettingsState> {
  await requireActionSession("config.manage", form);
  const { providerIdSettings, providerIdClient } = getServices();
  const issuer = text(form, "issuer").trim().replace(/\/+$/, "");
  if (!issuer.startsWith("https://")) return { check: { ok: false, message: "ใส่ที่อยู่ portal แบบ https:// ก่อน" } };
  try {
    const { keys } = await providerIdClient({
      issuer,
      clientId: text(form, "clientId").trim() || "check",
      clientSecret: "",
      redirectUri: providerIdSettings.redirectUri,
      caCertPem: text(form, "caCertPem").trim() || null,
    }).check();
    return { check: { ok: true, message: `ติดต่อ portal ได้ อ่าน openid-configuration และกุญแจลงนาม ${keys} ชุด` } };
  } catch (error) {
    const reason = error instanceof ProviderUnavailableError ? error.reason : "unexpected error";
    return {
      check: {
        ok: false,
        message: `ติดต่อ portal ไม่ได้ (${reason}) ${unavailableHint(reason)}`,
      },
    };
  }
}
