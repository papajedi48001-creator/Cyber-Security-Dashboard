"use client";

import { useActionState } from "react";
import type { FormDraft } from "@/lib/ui/form-draft";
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

/** The value a field shows: what admin just typed if the server refused it, else the saved value, else the default. */
function shown(draft: FormDraft | undefined, values: PairValues | undefined, key: keyof PairValues & keyof FormDraft, fallback: string | number) {
  return draft?.[key] ?? (values ? String(values[key]) : String(fallback));
}

/** Remount the fields when a refused submit returns a draft, so they show it instead of going blank. */
const draftKey = (draft?: FormDraft) => (draft ? JSON.stringify(draft) : "saved");

const grid = { border: 0, padding: 0, margin: 0, display: "grid", gap: 10 } as const;

function Side({ prefix, label, values, draft, editing }: { prefix: "master" | "replica"; label: string; values?: PairValues; draft?: FormDraft; editing: boolean }) {
  return (
    <fieldset style={{ border: "1px solid var(--line, #ddd)", borderRadius: 8, padding: 10, margin: 0, display: "grid", gap: 8 }}>
      <legend>{label}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 6.5em", gap: 10, alignItems: "end" }}>
        <label>
          ที่อยู่เครื่อง
          <input name={`${prefix}Host`} required defaultValue={shown(draft, values, `${prefix}Host`, "")} autoComplete="off" />
        </label>
        <label>
          พอร์ต
          <input
            name={`${prefix}Port`}
            required
            inputMode="numeric"
            pattern="[0-9]{1,5}"
            title="ตัวเลข 1-65535"
            defaultValue={shown(draft, values, `${prefix}Port`, 3306)}
            autoComplete="off"
          />
        </label>
      </div>
      <label>
        บัญชี (SELECT เฉพาะตารางที่เลือก)
        <input name={`${prefix}User`} required defaultValue={shown(draft, values, `${prefix}User`, "portal-compare")} autoComplete="off" />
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

function Fields({ values, draft, editing }: { values?: PairValues; draft?: FormDraft; editing: boolean }) {
  return (
    <>
      <label>
        ชื่อคู่เทียบ
        <input name="name" required maxLength={64} defaultValue={shown(draft, values, "name", "")} placeholder="เช่น HOSxP .254 / .252" autoComplete="off" />
      </label>
      <div className="side-grid">
        <Side prefix="master" label="Master" values={values} draft={draft} editing={editing} />
        <Side prefix="replica" label="Replica" values={values} draft={draft} editing={editing} />
      </div>
      <label>
        ตารางที่จะเทียบ (บรรทัดละ 1 ตาราง รูปแบบ ฐานข้อมูล.ตาราง สูงสุด 50 ตาราง)
        <textarea name="tables" required rows={5} defaultValue={shown(draft, values, "tables", "")} placeholder={"hos.ovst\nhos.opitemrece"} />
      </label>
      <label>
        เทียบทุกกี่นาที (15-1440)
        <input name="intervalMinutes" type="number" required min={15} max={1440} step={1} defaultValue={shown(draft, values, "intervalMinutes", 30)} />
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
        <Fields key={draftKey(state.draft)} draft={state.draft} editing={false} />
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
            <Fields key={draftKey(saved.draft)} values={values} draft={saved.draft} editing />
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
