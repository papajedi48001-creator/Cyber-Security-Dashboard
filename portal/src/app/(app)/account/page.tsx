import { redirect } from "next/navigation";
import { ROLE_LABELS } from "@/lib/auth/authorize";
import { getServices } from "@/lib/server/context";
import { currentSession } from "@/lib/server/session";
import { formatBangkok } from "@/lib/format";
import { unlinkOwnProviderIdAction } from "./actions";

const MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  linked: { text: "ผูก Provider ID กับบัญชีนี้แล้ว ครั้งต่อไปเข้าสู่ระบบด้วย Provider ID แล้วกรอกรหัส MFA ได้", ok: true },
  taken: { text: "Provider ID นี้ผูกกับผู้ใช้อื่นของ Portal อยู่แล้ว ติดต่อ Security Administrator" },
  session_expired: { text: "หมดเวลาก่อนกลับจาก MOPH ID กรุณาลองผูกใหม่" },
  invalid: { text: "Provider ID ส่งรหัสบัญชีที่ใช้ไม่ได้กลับมา ติดต่อ IT" },
  bad_request: { text: "คำขอไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่" },
  provider_unavailable: { text: "ติดต่อ MOPH ID หรือ Provider ID ไม่ได้ชั่วคราว ลองใหม่ภายหลัง" },
  provider_rejected: { text: "MOPH ID หรือ Provider ID ไม่ยืนยันตัวตน กรุณาลองใหม่" },
};

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ provider_id?: string }> }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { auth, providerIdSettings } = getServices();
  const { provider_id: code } = await searchParams;
  const message = code ? MESSAGES[code] : undefined;
  const link = await auth.externalIdentityFor(session.user.id);
  const active = await providerIdSettings.active();
  const enabled = active !== null;
  // A link made through the hospital membership portal (ADR 0012) no longer signs in (ADR 0021).
  const stale = Boolean(link && active && link.issuer !== active.apiUrl);
  return (
    <>
      <h1>บัญชีของฉัน</h1>
      <div className="card">
        <p>
          <strong>{session.user.displayName}</strong> ({session.user.username}) · {ROLE_LABELS[session.user.role]}
        </p>
      </div>
      <div className="card">
        <h2>Provider ID</h2>
        {message && (
          <p className={message.ok ? "" : "error"} role={message.ok ? "status" : "alert"}>
            {message.text}
          </p>
        )}
        {link ? (
          <>
            <p>ผูกกับ Provider ID แล้ว เมื่อ {formatBangkok(link.linkedAt)}</p>
            {stale && (
              <p className="state-warn" role="note">
                ผูกไว้ผ่าน portal ของโรงพยาบาลแบบเดิม ใช้เข้าสู่ระบบไม่ได้แล้ว กด ผูก Provider ID ใหม่ ด้านล่าง
              </p>
            )}
            <form action={unlinkOwnProviderIdAction}>
              <input type="hidden" name="csrf" value={session.csrfToken} />
              <button className="secondary" type="submit">
                ยกเลิกการผูก Provider ID
              </button>
            </form>
          </>
        ) : (
          <p className="muted">ยังไม่ได้ผูก Provider ID</p>
        )}
        {enabled ? (
          <>
            <p className="muted">
              ระบบจะพาไปยืนยันตัวตนที่ MOPH ID ของกระทรวง แล้วกลับมาผูกกับบัญชีนี้ บทบาทยังเป็นของบัญชีนี้เหมือนเดิม และยังต้องกรอกรหัส MFA ทุกครั้ง
            </p>
            {/* A plain link: the CSP form-action 'self' would block a form that redirects to MOPH ID. */}
            <a className="button" href="/login/provider-id/start?purpose=link">
              {link ? "ผูก Provider ID ใหม่" : "ผูก Provider ID"}
            </a>
          </>
        ) : (
          <p className="muted">ยังไม่ได้เปิดใช้การเข้าสู่ระบบด้วย Provider ID ติดต่อ Security Administrator</p>
        )}
      </div>
    </>
  );
}
