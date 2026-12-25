import { getServices } from "@/lib/server/context";
import { requirePageSession } from "@/lib/server/session";
import { ProviderIdForm } from "./ProviderIdForm";

export default async function ProviderIdSettingsPage() {
  const session = await requirePageSession("config.manage");
  const { providerIdSettings } = getServices();
  const view = await providerIdSettings.view(session.user);
  const ready = (await providerIdSettings.active()) !== null;
  return (
    <>
      <p className="crumb">ตั้งค่าระบบ</p>
      <h1>เข้าสู่ระบบด้วย Provider ID</h1>
      <p className="muted">
        Security Operations Portal เข้าสู่ระบบกับ MOPH ID และ Provider ID ของกระทรวงโดยตรง แบบเดียวกับ BackOffice (ADR 0021) ไม่ผ่าน portal
        ของโรงพยาบาล การเข้าสู่ระบบด้วยชื่อผู้ใช้ รหัสผ่าน และ MFA ยังใช้ได้เสมอเป็นทางสำรอง
      </p>
      <ProviderIdForm
        csrf={session.csrfToken}
        values={{
          enabled: view.enabled,
          environment: view.storedEnvironment ?? (view.serverDefaults.environment ? "" : "prd"),
          healthClientId: view.healthClientId,
          providerClientId: view.providerClientId,
          hasHealthClientSecret: view.hasHealthClientSecret,
          hasProviderSecretKey: view.hasProviderSecretKey,
          portalMfa: view.portalMfa,
          redirectUri: view.redirectUri,
          serverDefaults: view.serverDefaults,
          ready,
        }}
      />
    </>
  );
}
