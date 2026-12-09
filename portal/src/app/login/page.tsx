import { getServices } from "@/lib/server/context";
import { LoginForm } from "./LoginForm";
import providerIdLogo from "./provider-id-logo.webp";

export const dynamic = "force-dynamic";

const PROVIDER_ID_MESSAGES: Record<string, string> = {
  bad_request: "คำขอเข้าสู่ระบบด้วย Provider ID ไม่ถูกต้องหรือหมดอายุ กรุณาเริ่มใหม่",
  provider_unavailable: "Provider ID ใช้งานไม่ได้ชั่วคราว ใช้ชื่อผู้ใช้และรหัสผ่านของ Portal แทน",
  provider_rejected: "Provider ID ไม่ยืนยันตัวตน กรุณาลองใหม่",
  access_requested: "ส่งคำขอเข้าใช้งานแล้ว รอผู้ดูแลระบบอนุมัติ แล้วเข้าสู่ระบบด้วย Provider ID อีกครั้ง",
  access_pending: "คำขอเข้าใช้งานของคุณยังรอผู้ดูแลระบบอนุมัติ",
  invalid_credentials: "บัญชีนี้ถูกปิดใช้งาน ถูกล็อกชั่วคราว หรือยังไม่ได้ลงทะเบียน MFA ติดต่อผู้ดูแลระบบ",
  mfa_failed: "รหัส MFA ไม่ถูกต้องหรือหมดเวลา กรุณาเข้าสู่ระบบด้วย Provider ID ใหม่",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ provider_id?: string }> }) {
  const { provider_id: reason } = await searchParams;
  const providerIdEnabled = (await getServices().providerIdSettings.active()) !== null;
  const message = reason ? PROVIDER_ID_MESSAGES[reason] : undefined;
  const requested = reason === "access_requested" || reason === "access_pending";
  return (
    <main className="login">
      <div className="login-art" aria-hidden="true">
        <span className="login-rings">
          <span />
          <span />
          <span />
        </span>
        <p>
          <strong>Waritchaphum Security Dashboard</strong>
          โรงพยาบาลวาริชภูมิ
        </p>
      </div>
      <div className="card">
        <h1>Waritchaphum Security Dashboard</h1>
        <p className="muted">โรงพยาบาลวาริชภูมิ ใช้ได้เฉพาะเครือข่ายบริหารจัดการหรือ VPN ที่มี MFA</p>
        {message && (
          <p className={requested ? "notice" : "error"} role={requested ? "status" : "alert"}>
            {message}
          </p>
        )}
        {providerIdEnabled && (
          <>
            {/* A plain link: the CSP form-action 'self' blocks a form that redirects to the Membership Portal. */}
            <a className="provider-id-button" href="/login/provider-id/start">
              <span className="provider-id-logo">
                <img src={providerIdLogo.src} width={200} height={86} alt="Provider ID" />
              </span>
              <span className="provider-id-label">
                เข้าสู่ระบบด้วย Provider ID <span aria-hidden="true">→</span>
              </span>
            </a>
            <p className="login-divider">หรือใช้ชื่อผู้ใช้ รหัสผ่าน และ MFA ของ Portal</p>
          </>
        )}
        <LoginForm />
      </div>
    </main>
  );
}
