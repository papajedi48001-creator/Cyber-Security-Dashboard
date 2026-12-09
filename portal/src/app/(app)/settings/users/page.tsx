import { ROLE_LABELS } from "@/lib/auth/authorize";
import { formatBangkok } from "@/lib/format";
import { getServices } from "@/lib/server/context";
import { requirePageSession } from "@/lib/server/session";
import { setActiveAction, unlinkProviderIdAction } from "./actions";
import { AccessRequestForm } from "./AccessRequestForm";
import { CreateUserForm, ResetMfaForm } from "./UserForms";

export default async function UsersPage() {
  const session = await requirePageSession("user.manage");
  const { auth } = getServices();
  const [users, requests] = await Promise.all([auth.listUsers(session.user), auth.listAccessRequests(session.user)]);
  return (
    <>
      <p className="crumb">ตั้งค่าระบบ</p>
      <h1>ผู้ใช้และสิทธิ์</h1>
      <p className="muted">สิทธิ์ของแต่ละบทบาทต่อโมดูลดูได้ที่ <a href="/settings/modules">ตั้งค่าระบบ › โมดูล</a></p>
      {requests.length > 0 && (
        <div className="card state-warn">
          <h2>คำขอเข้าใช้งานจาก Provider ID ({requests.length})</h2>
          <p className="muted">
            ผู้ที่เข้าด้วย Provider ID ครั้งแรก อนุมัติแล้วจะได้บัญชีที่เข้าได้ด้วย Provider ID เท่านั้น (ไม่มีรหัสผ่าน) ถ้าเปิดถาม MFA ของ Portal
            ไว้ ต้องกด &quot;รีเซ็ต MFA&quot; ให้ผู้ใช้ลงทะเบียนแอป Authenticator ก่อน
          </p>
          {requests.map((r) => (
            <AccessRequestForm
              key={r.id}
              csrf={session.csrfToken}
              request={{ id: r.id, displayName: r.displayName, suggestedUsername: r.suggestedUsername, requestedAt: formatBangkok(r.requestedAt) }}
            />
          ))}
        </div>
      )}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>ชื่อผู้ใช้</th>
              <th>ชื่อ</th>
              <th>บทบาท</th>
              <th>สถานะ</th>
              <th>Provider ID</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td>
                <td>{u.displayName}</td>
                <td>{ROLE_LABELS[u.role]}</td>
                <td>{!u.active ? "ปิดใช้งาน" : u.locked ? "ถูกล็อกชั่วคราว" : "ใช้งาน"}</td>
                <td>
                  {u.providerLinked ? (
                    <form action={unlinkProviderIdAction} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span>ผูกแล้ว</span>
                      <input type="hidden" name="csrf" value={session.csrfToken} />
                      <input type="hidden" name="userId" value={u.id} />
                      <button className="secondary" type="submit">
                        ยกเลิกการผูก
                      </button>
                    </form>
                  ) : (
                    <span className="muted">ยังไม่ผูก</span>
                  )}
                </td>
                <td>
                  {u.id !== session.user.id && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <ResetMfaForm csrf={session.csrfToken} userId={u.id} />
                      <form action={setActiveAction}>
                        <input type="hidden" name="csrf" value={session.csrfToken} />
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="active" value={String(!u.active)} />
                        <button className="secondary" type="submit">
                          {u.active ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                        </button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>เพิ่มผู้ใช้</h2>
        <CreateUserForm csrf={session.csrfToken} />
      </div>
    </>
  );
}
