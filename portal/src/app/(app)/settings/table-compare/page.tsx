import { formatBangkok } from "@/lib/format";
import { tableKey } from "@/lib/replica/table-compare";
import { getServices } from "@/lib/server/context";
import { requirePageSession } from "@/lib/server/session";
import { PairOrder } from "./PairOrder";
import { AddPairForm, PairControls } from "./TableCompareForms";

export const dynamic = "force-dynamic";

export default async function TableComparePage() {
  const session = await requirePageSession("config.manage");
  const { tableCompare } = getServices();
  const pairs = await tableCompare.list(session.user);

  return (
    <>
      <p className="crumb">ตั้งค่าระบบ</p>
      <h1>เทียบตาราง master / replica</h1>
      <p className="muted">
        Portal นับจำนวนแถว (COUNT) และอ่านค่าสูงสุดของคีย์หลักแบบ auto-increment ของตารางที่เลือก ทั้งฝั่ง master และ replica ตามรอบที่ตั้ง แล้วแสดงผลเทียบที่หน้า
        MariaDB Replica เก็บเฉพาะตัวเลข ไม่อ่านข้อมูลในแถวเข้ามาใน Portal คีย์ที่ไม่ใช่ auto-increment (เช่น HN) จะไม่ถูกอ่าน แต่ละคำสั่งจำกัดเวลา 60 วินาที
      </p>
      <div className="notice warn">
        บัญชีที่ใช้มีสิทธิ์ SELECT บนตารางที่เลือก จึงอ่านข้อมูลในตารางนั้นได้ถ้าถูกนำไปใช้ผิดวิธี ให้ grant เฉพาะตารางที่เลือก จำกัด IP ให้เป็นเครื่อง Portal
        และการสร้างบัญชีบน master ที่ใช้งานจริงต้องได้รับอนุมัติจากโรงพยาบาลก่อน ตารางใหญ่ (InnoDB หลายสิบล้านแถว) นับนาน ควรเลือกเฉพาะตารางสำคัญและตั้งรอบให้ห่าง
      </div>
      {!tableCompare.encryptionReady && (
        <div className="notice warn">ยังไม่ได้ตั้งค่า SETTINGS_ENCRYPTION_KEY บนเซิร์ฟเวอร์ จึงยังเพิ่มคู่เทียบไม่ได้</div>
      )}

      <PairOrder
        csrf={session.csrfToken}
        items={pairs.map((p) => ({
          id: p.id,
          name: p.name,
          status: (
            <span className={`pill ${p.enabled ? "ok" : "off"}`}>{p.enabled ? "กำลังเทียบ" : "หยุดเทียบ"}</span>
          ),
          body: (
            <>
              <dl className="kv">
                <dt>Master</dt>
                <dd>
                  {p.masterHost}:{p.masterPort} ({p.masterUser})
                </dd>
                <dt>Replica</dt>
                <dd>
                  {p.replicaHost}:{p.replicaPort} ({p.replicaUser})
                </dd>
                <dt>ตาราง</dt>
                <dd>{p.tables.map(tableKey).join(", ")}</dd>
                <dt>รอบ</dt>
                <dd>ทุก {p.intervalMinutes} นาที</dd>
                <dt>เทียบล่าสุด</dt>
                <dd>{formatBangkok(p.lastRunAt)}</dd>
              </dl>
              <PairControls
                csrf={session.csrfToken}
                disabled={!tableCompare.encryptionReady}
                values={{
                  id: p.id,
                  name: p.name,
                  masterHost: p.masterHost,
                  masterPort: p.masterPort,
                  masterUser: p.masterUser,
                  replicaHost: p.replicaHost,
                  replicaPort: p.replicaPort,
                  replicaUser: p.replicaUser,
                  tables: p.tables.map(tableKey).join("\n"),
                  intervalMinutes: p.intervalMinutes,
                  enabled: p.enabled,
                }}
              />
            </>
          ),
        }))}
      />

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0 }}>เพิ่มคู่เทียบ</h2>
        <p className="muted small">สร้างบัญชีบนทั้ง master และ replica ก่อน (รันเป็น root บนแต่ละเครื่อง ทำ GRANT ซ้ำทีละตาราง):</p>
        <pre className="small wrap">{`mariadb -e "CREATE USER 'portal-compare'@'<IP ของ Portal>' IDENTIFIED BY '<รหัสผ่าน>'; GRANT SELECT ON \\\`hos\\\`.\\\`ovst\\\` TO 'portal-compare'@'<IP ของ Portal>';"`}</pre>
        <AddPairForm csrf={session.csrfToken} disabled={!tableCompare.encryptionReady} />
      </div>
    </>
  );
}
