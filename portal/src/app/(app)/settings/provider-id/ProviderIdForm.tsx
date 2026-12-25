"use client";

import { useActionState, useState } from "react";
import { checkConnectionAction, generateSecretAction, saveProviderIdAction, type SettingsState } from "./actions";

export interface ProviderIdFormValues {
  mode: "membership" | "moph";
  mophEnv: "prd" | "uat";
  healthClientId: string;
  hasHealthClientSecret: boolean;
  providerClientId: string;
  hasProviderSecretKey: boolean;
  serverDefaults: { mophEnv: "prd" | "uat" | null; healthClientId: string | null; healthClientSecret: boolean; providerClientId: string | null; providerSecretKey: boolean };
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
  const [mode, setMode] = useState(values.mode);
  const [mophEnv, setMophEnv] = useState(values.mophEnv);
  const [healthClientId, setHealthClientId] = useState(values.healthClientId);
  const [providerClientId, setProviderClientId] = useState(values.providerClientId);
  const clientId = clientIdText || "security-portal";
  const server = values.serverDefaults;
  // Hidden, not removed: the other way's values still go with the form, so switching back loses nothing.
  const onlyFor = (m: typeof mode) => (mode === m ? undefined : { display: "none" });
  return (
    <form className="stack">
      <input type="hidden" name="csrf" value={csrf} />

      <section className="card">
        <h2>เข้าสู่ระบบด้วย Provider ID</h2>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>ยืนยันตัวตนผ่าน</legend>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input type="radio" name="mode" value="moph" checked={mode === "moph"} onChange={() => setMode("moph")} style={{ width: "auto" }} />
            MOPH ID และ Provider ID ของกระทรวงโดยตรง (แบบเดียวกับ BackOffice)
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input type="radio" name="mode" value="membership" checked={mode === "membership"} onChange={() => setMode("membership")} style={{ width: "auto" }} />
            portal ของโรงพยาบาล (aut-waritch-hosp)
          </label>
        </fieldset>
        <p className="muted">
          {mode === "moph"
            ? "ผู้ใช้กดปุ่ม Provider ID แล้วไปยืนยันตัวตนที่ MOPH ID ของกระทรวง ไม่ต้องผ่าน portal ของโรงพยาบาล ใช้ Client ของกระทรวงชุดเดียวกับ BackOffice ได้ ต้องเพิ่ม Callback URL ข้างล่างใน Client ของ MOPH ID"
            : "ผู้ใช้กดปุ่ม Provider ID แล้ว portal ของโรงพยาบาลเป็นคนยืนยันตัวตน ต้องลงทะเบียนระบบนี้ไว้ที่ portal ด้วย Client ID, secret และ Callback URL ชุดเดียวกับข้างล่าง"}{" "}
          ผู้ที่เข้าครั้งแรกจะเป็นคำขอเข้าใช้งาน รอผู้ดูแลอนุมัติในหน้าผู้ใช้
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
            ปิด MFA ของ Portal แล้ว การเข้าด้วย Provider ID ใช้การยืนยันตัวตนของ{mode === "moph" ? " MOPH ID" : " portal"} อย่างเดียว ซึ่งจำการเข้าระบบไว้ในเบราว์เซอร์
            เครื่องที่ใช้ร่วมกันต้องออกจากระบบ{mode === "moph" ? " MOPH ID" : " portal"} ทุกครั้ง ไม่เช่นนั้นคนถัดไปจะเข้าในชื่อคนก่อนได้
          </p>
        )}
        <label style={onlyFor("membership")}>
          ที่อยู่ portal
          <input name="issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="https://aut-waritch-hosp.moph.go.th" inputMode="url" />
        </label>
        <label style={onlyFor("membership")}>
          Client ID
          <input name="clientId" value={clientIdText} onChange={(e) => setClientId(e.target.value)} placeholder="security-portal" pattern="[A-Za-z0-9._\-]{1,64}" />
        </label>
        <label>
          Callback URL (ใส่ค่านี้ที่{mode === "moph" ? " Client ของ MOPH ID" : " portal"} ตั้งจาก PORTAL_BASE_URL)
          <input readOnly value={values.redirectUri} aria-label="Callback URL" />
        </label>
      </section>

      <section className="card" style={onlyFor("moph")}>
        <h2>Client ของกระทรวง</h2>
        <p className="muted">
          ค่าที่เว้นว่างจะใช้ค่าจากเซิร์ฟเวอร์ (PROVIDER_ID_* ใน env หรือไฟล์ secret แบบ BackOffice) ถ้ามี ค่าที่ใส่ในหน้านี้ใช้ก่อนเสมอ
        </p>
        <label>
          สภาพแวดล้อม
          <select name="mophEnv" value={mophEnv} onChange={(e) => setMophEnv(e.target.value === "uat" ? "uat" : "prd")}>
            <option value="prd">ใช้งานจริง (prd: moph.id.th, provider.id.th)</option>
            <option value="uat">ทดสอบ (uat: uat-moph.id.th, uat-provider.id.th)</option>
          </select>
        </label>
        <label>
          Client ID ของ MOPH ID (Health ID)
          <input
            name="healthClientId"
            value={healthClientId}
            onChange={(e) => setHealthClientId(e.target.value)}
            placeholder={server.healthClientId ? `เว้นว่าง = ใช้ค่าจากเซิร์ฟเวอร์ ${server.healthClientId}` : "Client ID ที่กระทรวงออกให้"}
            pattern="[A-Za-z0-9._\-]{1,128}"
          />
        </label>
        <label>
          Client secret ของ MOPH ID
          <input
            name="healthClientSecret"
            type="password"
            autoComplete="new-password"
            placeholder={
              values.hasHealthClientSecret
                ? "•••••••• (ตั้งไว้แล้ว เว้นว่าง = ใช้ค่าเดิม)"
                : server.healthClientSecret
                  ? "เว้นว่าง = ใช้ secret จากเซิร์ฟเวอร์"
                  : "ยังไม่ได้ตั้ง"
            }
          />
        </label>
        <label>
          Client ID ของ Provider ID
          <input
            name="providerClientId"
            value={providerClientId}
            onChange={(e) => setProviderClientId(e.target.value)}
            placeholder={server.providerClientId ? `เว้นว่าง = ใช้ค่าจากเซิร์ฟเวอร์ ${server.providerClientId}` : "Client ID ที่กระทรวงออกให้"}
            pattern="[A-Za-z0-9._\-]{1,128}"
          />
        </label>
        <label>
          Secret key ของ Provider ID
          <input
            name="providerSecretKey"
            type="password"
            autoComplete="new-password"
            placeholder={
              values.hasProviderSecretKey
                ? "•••••••• (ตั้งไว้แล้ว เว้นว่าง = ใช้ค่าเดิม)"
                : server.providerSecretKey
                  ? "เว้นว่าง = ใช้ secret จากเซิร์ฟเวอร์"
                  : "ยังไม่ได้ตั้ง"
            }
          />
        </label>
        <div>
          <button className="secondary" type="submit" formAction={check} disabled={checking}>
            ทดสอบติดต่อกระทรวง
          </button>
        </div>
        {mode === "moph" && checked.check && (
          <p className={checked.check.ok ? "" : "error"} role="status">
            {checked.check.message}
          </p>
        )}
        <p className="muted">
          เครื่อง Portal ต้องออก https ไปที่ moph.id.th และ provider.id.th ได้ ระบบเก็บแค่ account_id ของ Provider ID ไม่เก็บเลขบัตร hash_cid หน่วยงาน หรือตำแหน่ง
        </p>
      </section>

      <section className="card" style={onlyFor("membership")}>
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

      <section className="card" style={onlyFor("membership")}>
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
        {mode === "membership" && checked.check && (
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
