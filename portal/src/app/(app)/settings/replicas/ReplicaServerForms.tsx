"use client";

import { useActionState } from "react";
import {
  addReplicaServerAction,
  saveReplicaServerAction,
  testReplicaServerAction,
  toggleReplicaServerAction,
  type ReplicaServerFormState,
} from "./actions";

export interface ServerValues {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  connection: string;
  enabled: boolean;
}

function Result({ state }: { state: ReplicaServerFormState }) {
  if (!state.message) return null;
  return (
    <span role="status" className={state.ok ? "state-ok" : "error"}>
      {state.message}
    </span>
  );
}

function Fields({ values, editing }: { values?: ServerValues; editing: boolean }) {
  return (
    <>
      <label>
        ชื่อที่แสดง
        <input name="name" required maxLength={64} defaultValue={values?.name ?? ""} placeholder="เช่น HOSxP replica ในโรงพยาบาล" autoComplete="off" />
      </label>
      <div className="row" style={{ gap: 10, alignItems: "end" }}>
        <label style={{ flex: 3 }}>
          ที่อยู่เครื่อง (IP หรือชื่อเครื่อง)
          <input name="host" required defaultValue={values?.host ?? ""} autoComplete="off" />
        </label>
        <label style={{ flex: 1 }}>
          พอร์ต
          <input name="port" inputMode="numeric" defaultValue={values?.port ?? 3306} autoComplete="off" />
        </label>
      </div>
      <label>
        บัญชี monitor (สิทธิ์ SLAVE MONITOR อย่างเดียว)
        <input name="username" required defaultValue={values?.username ?? "portal-monitor"} autoComplete="off" />
      </label>
      <label>
        รหัสผ่าน
        <input
          name="secret"
          type="password"
          autoComplete="new-password"
          required={!editing}
          placeholder={editing ? "ตั้งค่าแล้ว เว้นว่างเพื่อใช้ค่าเดิม" : ""}
        />
      </label>
      <label>
        ชื่อ replication connection (เว้นว่างถ้าเป็น connection เดียวแบบไม่มีชื่อ)
        <input name="connection" defaultValue={values?.connection ?? ""} autoComplete="off" />
      </label>
    </>
  );
}

export function AddServerForm({ csrf, disabled }: { csrf: string; disabled: boolean }) {
  const [state, action, pending] = useActionState<ReplicaServerFormState, FormData>(addReplicaServerAction, {});
  return (
    <form className="stack" action={action}>
      <input type="hidden" name="csrf" value={csrf} />
      <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
        <Fields editing={false} />
        <div className="row">
          <button type="submit" disabled={pending}>
            {pending ? "กำลังเพิ่ม..." : "เพิ่มเครื่อง"}
          </button>
          <Result state={state} />
        </div>
      </fieldset>
    </form>
  );
}

export function ServerControls({ csrf, values, disabled }: { csrf: string; values: ServerValues; disabled: boolean }) {
  const [saved, save, saving] = useActionState<ReplicaServerFormState, FormData>(saveReplicaServerAction, {});
  const [tested, test, testing] = useActionState<ReplicaServerFormState, FormData>(testReplicaServerAction, {});
  const [toggled, toggle, toggling] = useActionState<ReplicaServerFormState, FormData>(toggleReplicaServerAction, {});
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="row">
        <form action={test} className="row">
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="id" value={values.id} />
          <button className="secondary sm" type="submit" disabled={testing || disabled}>
            {testing ? "กำลังทดสอบ..." : "ทดสอบการเชื่อมต่อ"}
          </button>
        </form>
        <form action={toggle} className="row">
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="id" value={values.id} />
          <input type="hidden" name="enabled" value={values.enabled ? "false" : "true"} />
          <button className="secondary sm" type="submit" disabled={toggling}>
            {values.enabled ? "หยุดตรวจ" : "เริ่มตรวจ"}
          </button>
        </form>
        <Result state={tested} />
        <Result state={toggled} />
      </div>
      <details>
        <summary>แก้ไข</summary>
        <form className="stack" action={save} style={{ marginTop: 10 }}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="id" value={values.id} />
          <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
            <Fields values={values} editing />
            <div className="row">
              <button type="submit" disabled={saving}>
                {saving ? "กำลังบันทึก..." : "บันทึก"}
              </button>
              <Result state={saved} />
            </div>
          </fieldset>
        </form>
      </details>
    </div>
  );
}
