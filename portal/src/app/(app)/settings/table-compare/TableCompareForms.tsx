"use client";

import { useActionState } from "react";
import { addTableCompareAction, saveTableCompareAction, toggleTableCompareAction, type TableCompareFormState } from "./actions";

export interface PairValues {
  id: string;
  name: string;
  masterHost: string;
  masterPort: number;
  masterUser: string;
  replicaHost: string;
  replicaPort: number;
  replicaUser: string;
  tables: string;
  intervalMinutes: number;
  enabled: boolean;
}

function Result({ state }: { state: TableCompareFormState }) {
  if (!state.message) return null;
  return (
    <span role="status" className={state.ok ? "state-ok" : "error"}>
      {state.message}
    </span>
  );
}

const grid = { border: 0, padding: 0, margin: 0, display: "grid", gap: 10 } as const;

function Side({ prefix, label, values, editing }: { prefix: "master" | "replica"; label: string; values?: PairValues; editing: boolean }) {
  return (
    <fieldset style={{ border: "1px solid var(--line, #ddd)", borderRadius: 8, padding: 10, margin: 0, display: "grid", gap: 8 }}>
      <legend>{label}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 1fr)", gap: 10, alignItems: "end" }}>
        <label>
          ที่อยู่เครื่อง
          <input name={`${prefix}Host`} required defaultValue={values?.[`${prefix}Host`] ?? ""} autoComplete="off" />
        </label>
        <label>
          พอร์ต
          <input name={`${prefix}Port`} inputMode="numeric" defaultValue={values?.[`${prefix}Port`] ?? 3306} autoComplete="off" />
        </label>
      </div>
      <label>
        บัญชี (SELECT เฉพาะตารางที่เลือก)
        <input name={`${prefix}User`} required defaultValue={values?.[`${prefix}User`] ?? "portal-compare"} autoComplete="off" />
      </label>
      <label>
        รหัสผ่าน
        <input
          name={`${prefix}Secret`}
          type="password"
          autoComplete="new-password"
          required={!editing}
          placeholder={editing ? "ตั้งค่าแล้ว เว้นว่างเพื่อใช้ค่าเดิม" : ""}
        />
      </label>
    </fieldset>
  );
}

function Fields({ values, editing }: { values?: PairValues; editing: boolean }) {
  return (
    <>
      <label>
        ชื่อคู่เทียบ
        <input name="name" required maxLength={64} defaultValue={values?.name ?? ""} placeholder="เช่น HOSxP .254 / .252" autoComplete="off" />
      </label>
      <div className="side-grid">
        <Side prefix="master" label="Master" values={values} editing={editing} />
        <Side prefix="replica" label="Replica" values={values} editing={editing} />
      </div>
      <label>
        ตารางที่จะเทียบ (บรรทัดละ 1 ตาราง รูปแบบ ฐานข้อมูล.ตาราง สูงสุด 50 ตาราง)
        <textarea name="tables" required rows={5} defaultValue={values?.tables ?? ""} placeholder={"hos.ovst\nhos.opitemrece"} />
      </label>
      <label>
        เทียบทุกกี่นาที (15-1440)
        <input name="intervalMinutes" inputMode="numeric" defaultValue={values?.intervalMinutes ?? 30} />
      </label>
    </>
  );
}

export function AddPairForm({ csrf, disabled }: { csrf: string; disabled: boolean }) {
  const [state, action, pending] = useActionState<TableCompareFormState, FormData>(addTableCompareAction, {});
  return (
    <form className="stack" action={action}>
      <input type="hidden" name="csrf" value={csrf} />
      <fieldset disabled={disabled} style={grid}>
        <Fields editing={false} />
        <div className="row">
          <button type="submit" disabled={pending}>
            {pending ? "กำลังเพิ่ม..." : "เพิ่มคู่เทียบ"}
          </button>
          <Result state={state} />
        </div>
      </fieldset>
    </form>
  );
}

export function PairControls({ csrf, values, disabled }: { csrf: string; values: PairValues; disabled: boolean }) {
  const [saved, save, saving] = useActionState<TableCompareFormState, FormData>(saveTableCompareAction, {});
  const [toggled, toggle, toggling] = useActionState<TableCompareFormState, FormData>(toggleTableCompareAction, {});
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <form action={toggle} className="row">
        <input type="hidden" name="csrf" value={csrf} />
        <input type="hidden" name="id" value={values.id} />
        <input type="hidden" name="enabled" value={values.enabled ? "false" : "true"} />
        <button className="secondary sm" type="submit" disabled={toggling}>
          {values.enabled ? "หยุดเทียบ" : "เริ่มเทียบ"}
        </button>
        <Result state={toggled} />
      </form>
      <details>
        <summary>แก้ไข</summary>
        <form className="stack" action={save} style={{ marginTop: 10 }}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="id" value={values.id} />
          <fieldset disabled={disabled} style={grid}>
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
