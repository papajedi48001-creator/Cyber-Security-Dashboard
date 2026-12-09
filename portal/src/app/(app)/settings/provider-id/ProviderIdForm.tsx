"use client";

import { useActionState, useState } from "react";
import { checkConnectionAction, generateSecretAction, saveProviderIdAction, type SettingsState } from "./actions";

export interface ProviderIdFormValues {
  enabled: boolean;
  issuer: string;
  clientId: string;
  hasClientSecret: boolean;
  caCertPem: string;
  portalMfa: boolean;
  redirectUri: string;
  ready: boolean;
}

const CLIENT_NAME = "Security Operations Portal";

export function ProviderIdForm({ csrf, values }: { csrf: string; values: ProviderIdFormValues }) {
  const [saved, save, saving] = useActionState<SettingsState, FormData>(saveProviderIdAction, {});
  const [generated, generate, generating] = useActionState<SettingsState, FormData>(generateSecretAction, {});
  const [checked, check, checking] = useActionState<SettingsState, FormData>(checkConnectionAction, {});
  // Controlled, so a test or a new secret does not reset what the admin has typed.
  const [enabled, setEnabled] = useState(values.enabled);
  const [issuer, setIssuer] = useState(values.issuer);
  const [clientIdText, setClientId] = useState(values.clientId);
  const [caCertPem, setCaCertPem] = useState(values.caCertPem);
  const [portalMfa, setPortalMfa] = useState(values.portalMfa);
  const clientId = clientIdText || "security-portal";
  return (
    <form className="stack">
      <input type="hidden" name="csrf" value={csrf} />

      <section className="card">
        <h2>เข้าสู่ระบบด้วย Provider ID (ผ่าน portal)</h2>
        <p className="muted">
          ผู้ใช้กดปุ่ม Provider ID ที่หน้าเข้าสู่ระบบ แล้ว portal ของโรงพยาบาลเป็นคนยืนยันตัวตน ผู้ที่เข้าครั้งแรกจะเป็นคำขอเข้าใช้งาน
          รอผู้ดูแลอนุมัติในหน้าผู้ใช้ ต้องลงทะเบียนระบบนี้ไว้ที่ portal ด้วย Client ID, secret และ Callback URL ชุดเดียวกับข้างล่าง
        </p>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <input type="checkbox" name="enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} style={{ width: "auto" }} />
          เปิดใช้
          <span className={values.ready ? "" : "muted"}>· {values.ready ? "พร้อมใช้งาน" : "ยังไม่พร้อม (ปิดอยู่หรือตั้งค่าไม่ครบ)"}</span>
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <input type="checkbox" name="portalMfa" checked={portalMfa} onChange={(e) => setPortalMfa(e.target.checked)} style={{ width: "auto" }} />
          ถามรหัส MFA ของ Portal ต่อหลังเข้าด้วย Provider ID
        </label>
        {!portalMfa && (
          <p className="state-warn" role="note">
            ปิด MFA ของ Portal แล้ว การเข้าด้วย Provider ID ใช้การยืนยันตัวตนของ portal อย่างเดียว portal จำการเข้าระบบไว้ในเบราว์เซอร์
            เครื่องที่ใช้ร่วมกันต้องออกจากระบบ portal ทุกครั้ง ไม่เช่นนั้นคนถัดไปจะเข้าในชื่อคนก่อนได้
          </p>
        )}
        <label>
          ที่อยู่ portal
          <input name="issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="https://aut-waritch-hosp.moph.go.th" inputMode="url" />
        </label>
        <label>
          Client ID
          <input name="clientId" value={clientIdText} onChange={(e) => setClientId(e.target.value)} placeholder="security-portal" pattern="[A-Za-z0-9._\-]{1,64}" />
        </label>
        <label>
          Callback URL (ใส่ค่านี้ที่ portal ตั้งจาก PORTAL_BASE_URL)
          <input readOnly value={values.redirectUri} aria-label="Callback URL" />
        </label>
      </section>

      <section className="card">
        <h2>Client secret</h2>
        <label>
          Client secret
          <input
            name="clientSecret"
            type="password"
            autoComplete="new-password"
            placeholder={values.hasClientSecret ? "•••••••• (ตั้งไว้แล้ว เว้นว่าง = ใช้ค่าเดิม)" : "ยังไม่ได้ตั้ง วาง secret หรือกดสร้างใหม่"}
          />
        </label>
        <div>
          <button className="secondary" type="submit" formAction={generate} disabled={generating}>
            สร้าง secret ใหม่
          </button>
        </div>
        {generated.newSecret && (
          <div className="card state-warn" role="status">
            <p>
              secret ใหม่ถูกบันทึกแล้ว และ secret เดิมใช้ไม่ได้ทันที คัดลอกไปวางที่ portal ตอนนี้ <strong>แสดงครั้งเดียว</strong> ห้ามส่งผ่านแชทหรืออีเมล
            </p>
            <p>
              <code style={{ wordBreak: "break-all" }}>{generated.newSecret}</code>
            </p>
          </div>
        )}
      </section>

      <section className="card">
        <h2>การเชื่อมต่อ</h2>
        <label>
          ใบรับรอง CA ของ portal (ไม่บังคับ ใช้เมื่อ portal ใช้ certificate ภายใน)
          <textarea name="caCertPem" rows={4} value={caCertPem} onChange={(e) => setCaCertPem(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
        </label>
        <div>
          <button className="secondary" type="submit" formAction={check} disabled={checking}>
            ทดสอบติดต่อ portal
          </button>
        </div>
        {checked.check && (
          <p className={checked.check.ok ? "" : "error"} role="status">
            {checked.check.message}
          </p>
        )}
        <details>
          <summary>ลงทะเบียน Security Operations Portal ที่ portal</summary>
          <p>
            แอดมินของ portal เปิด <strong>ตั้งค่าการเข้าสู่ระบบ → ระบบที่เชื่อม</strong> แล้วใส่ค่าเหล่านี้
          </p>
          <table>
            <tbody>
              <tr>
                <th>ชื่อระบบ</th>
                <td>{CLIENT_NAME}</td>
              </tr>
              <tr>
                <th>Client ID</th>
                <td>
                  <code>{clientId}</code>
                </td>
              </tr>
              <tr>
                <th>Callback URL</th>
                <td>
                  <code>{values.redirectUri}</code>
                </td>
              </tr>
              <tr>
                <th>Client secret</th>
                <td>secret เดียวกับที่ตั้งไว้ที่นี่</td>
              </tr>
            </tbody>
          </table>
          <p className="muted">หรือใช้คำสั่งบนเซิร์ฟเวอร์ portal:</p>
          <pre>{`sudo /usr/local/sbin/hospital-backoffice-sso-config add-app --name security-portal \\
  --client-id ${clientId} \\
  --redirect-uri '${values.redirectUri}'`}</pre>
          <p className="muted">
            เครื่อง Security Operations Portal ต้องอยู่ใน nginx allow list ของ portal และ resolve ชื่อ portal ได้ ผู้ใช้ต้องมีสถานะอนุมัติใน portal
          </p>
        </details>
      </section>

      <section className="card">
        {saved.error && (
          <p className="error" role="alert">
            {saved.error}
          </p>
        )}
        {saved.saved && <p role="status">บันทึกแล้ว</p>}
        <div>
          <button type="submit" formAction={save} disabled={saving}>
            บันทึก
          </button>
        </div>
      </section>
    </form>
  );
}
