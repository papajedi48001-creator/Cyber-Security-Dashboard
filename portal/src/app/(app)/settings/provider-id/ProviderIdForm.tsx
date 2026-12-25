"use client";

import { useActionState, useState } from "react";
import { checkConnectionAction, saveProviderIdAction, type SettingsState } from "./actions";

export interface ProviderIdFormValues {
  enabled: boolean;
  /** "" follows the server's PROVIDER_ID_ENV. */
  environment: "" | "prd" | "uat";
  healthClientId: string;
  providerClientId: string;
  hasHealthClientSecret: boolean;
  hasProviderSecretKey: boolean;
  portalMfa: boolean;
  redirectUri: string;
  /** PROVIDER_ID_* on the server (as BackOffice reads them); a blank field on this page uses them. */
  serverDefaults: {
    environment: "prd" | "uat" | null;
    healthClientId: string | null;
    healthClientSecret: boolean;
    providerClientId: string | null;
    providerSecretKey: boolean;
  };
  ready: boolean;
}

const HOSTS = {
  prd: "moph.id.th และ provider.id.th",
  uat: "uat-moph.id.th และ uat-provider.id.th",
} as const;

export function ProviderIdForm({ csrf, values }: { csrf: string; values: ProviderIdFormValues }) {
  const [saved, save, saving] = useActionState<SettingsState, FormData>(saveProviderIdAction, {});
  const [checked, check, checking] = useActionState<SettingsState, FormData>(checkConnectionAction, {});
  // Controlled, so a connection test does not reset what the admin has typed.
  const [enabled, setEnabled] = useState(values.enabled);
  const [environment, setEnvironment] = useState(values.environment);
  const [healthClientId, setHealthClientId] = useState(values.healthClientId);
  const [providerClientId, setProviderClientId] = useState(values.providerClientId);
  const [portalMfa, setPortalMfa] = useState(values.portalMfa);
  const server = values.serverDefaults;
  const secretPlaceholder = (set: boolean, fromServer: boolean) =>
    set ? "•••••••• (ตั้งไว้แล้ว เว้นว่าง = ใช้ค่าเดิม)" : fromServer ? "เว้นว่าง = ใช้ค่าจาก PROVIDER_ID_* ของเซิร์ฟเวอร์" : "ยังไม่ได้ตั้ง";
  const shownEnvironment = environment || server.environment || "prd";
  return (
    <form className="stack">
      <input type="hidden" name="csrf" value={csrf} />

      <section className="card">
        <h2>เข้าสู่ระบบด้วย Provider ID</h2>
        <p className="muted">
          ผู้ใช้กดปุ่ม Provider ID ที่หน้าเข้าสู่ระบบ แล้วยืนยันตัวตนที่ MOPH ID ของกระทรวง ผู้ที่เข้าครั้งแรกจะเป็นคำขอเข้าใช้งาน
          รอผู้ดูแลอนุมัติในหน้าผู้ใช้ ใช้ client ของ MOPH ID และ Provider ID ชุดเดียวกับ BackOffice ได้ ถ้าเพิ่ม Callback URL ข้างล่างที่ MOPH ID แล้ว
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
            ปิด MFA ของ Portal แล้ว การเข้าด้วย Provider ID ใช้การยืนยันตัวตนของ MOPH ID อย่างเดียว MOPH ID จำการเข้าระบบไว้ในเบราว์เซอร์
            เครื่องที่ใช้ร่วมกันต้องออกจากระบบ MOPH ID ทุกครั้ง ไม่เช่นนั้นคนถัดไปจะเข้าในชื่อคนก่อนได้
          </p>
        )}
        <label>
          สภาพแวดล้อม
          <select
            name="environment"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value === "uat" ? "uat" : e.target.value === "prd" ? "prd" : "")}
          >
            {server.environment && <option value="">ตามเซิร์ฟเวอร์ ({server.environment})</option>}
            <option value="prd">prd (ใช้งานจริง)</option>
            <option value="uat">uat (ทดสอบ)</option>
          </select>
        </label>
        <label>
          Callback URL (ลงทะเบียนค่านี้ที่ MOPH ID ตั้งจาก PORTAL_BASE_URL)
          <input readOnly value={values.redirectUri} aria-label="Callback URL" />
        </label>
      </section>

      <section className="card">
        <h2>MOPH ID</h2>
        <label>
          Client ID ของ MOPH ID
          <input
            name="healthClientId"
            value={healthClientId}
            onChange={(e) => setHealthClientId(e.target.value)}
            autoComplete="off"
            placeholder={server.healthClientId ? `เว้นว่าง = ${server.healthClientId} (จากเซิร์ฟเวอร์)` : undefined}
          />
        </label>
        <label>
          Client secret ของ MOPH ID
          <input name="healthClientSecret" type="password" autoComplete="new-password" placeholder={secretPlaceholder(values.hasHealthClientSecret, server.healthClientSecret)} />
        </label>
      </section>

      <section className="card">
        <h2>Provider ID</h2>
        <label>
          Client ID ของ Provider ID
          <input
            name="providerClientId"
            value={providerClientId}
            onChange={(e) => setProviderClientId(e.target.value)}
            autoComplete="off"
            placeholder={server.providerClientId ? `เว้นว่าง = ${server.providerClientId} (จากเซิร์ฟเวอร์)` : undefined}
          />
        </label>
        <label>
          Secret key ของ Provider ID
          <input name="providerSecretKey" type="password" autoComplete="new-password" placeholder={secretPlaceholder(values.hasProviderSecretKey, server.providerSecretKey)} />
        </label>
        <p className="muted">secret ทั้งสองถูกเข้ารหัสก่อนเก็บ และไม่แสดงอีก ห้ามส่งผ่านแชทหรืออีเมล</p>
      </section>

      <section className="card">
        <h2>การเชื่อมต่อ</h2>
        <p className="muted">เครื่อง Portal ต้องออก https ไปที่ {HOSTS[shownEnvironment]} ได้ และเบราว์เซอร์ของผู้ใช้ต้องเปิด MOPH ID ได้</p>
        <div>
          <button className="secondary" type="submit" formAction={check} disabled={checking}>
            ทดสอบติดต่อ MOPH ID และ Provider ID
          </button>
        </div>
        {checked.check && (
          <p className={checked.check.ok ? "" : "error"} role="status">
            {checked.check.message}
          </p>
        )}
        <details>
          <summary>ลงทะเบียน Callback URL กับ MOPH ID</summary>
          <p>
            ขอให้ผู้ดูแล client ของ MOPH ID เพิ่ม Callback URL นี้ ต่อจาก callback เดิม ห้ามลบ callback ของระบบอื่น (Wi-Fi portal, BackOffice)
          </p>
          <p>
            <code style={{ wordBreak: "break-all" }}>{values.redirectUri}</code>
          </p>
          <p className="muted">ถ้าเพิ่มใน client เดิมไม่ได้ ให้ขอ client ใหม่ทั้ง MOPH ID และ Provider ID แล้วใส่ค่าที่ได้ในหน้านี้</p>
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
