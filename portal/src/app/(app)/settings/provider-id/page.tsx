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
        Security Operations Portal เข้าสู่ระบบผ่าน portal ของโรงพยาบาลแบบเดียวกับ BackOffice และ CCTV (ADR 0012) การเข้าสู่ระบบด้วยชื่อผู้ใช้
        รหัสผ่าน และ MFA ยังใช้ได้เสมอเป็นทางสำรอง
      </p>
      <ProviderIdForm csrf={session.csrfToken} values={{ ...view, ready }} />
    </>
  );
}
