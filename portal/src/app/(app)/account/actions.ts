"use server";

import { revalidatePath } from "next/cache";
import { getServices, newCorrelationId } from "@/lib/server/context";
import { currentSession } from "@/lib/server/session";
import { redirect } from "next/navigation";

export async function unlinkOwnProviderIdAction(form: FormData): Promise<void> {
  const { auth } = getServices();
  const session = await currentSession();
  if (!session) redirect("/login");
  if (!auth.verifyCsrf(session, form.get("csrf")?.toString())) redirect("/forbidden");
  await auth.unlinkExternalIdentity({ actor: session.user, userId: session.user.id, correlationId: newCorrelationId() });
  revalidatePath("/account");
}
