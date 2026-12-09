import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getServices } from "@/lib/server/context";
import { currentSession } from "@/lib/server/session";
import { readLayout } from "@/lib/ui/layout-pref.server";
import { loadModuleHealth } from "@/lib/ui/module-health";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const moduleSettings = await getServices().modules.settings();
  const layout = await readLayout();
  // Status lights only in the split layout. If health cannot be read the lights are left out, never shown as green.
  const lights = layout === "split" ? await loadModuleHealth(session).then((h) => h.lights, () => ({})) : {};
  return (
    <AppShell session={session} moduleSettings={moduleSettings} layout={layout} lights={lights}>
      {children}
    </AppShell>
  );
}
