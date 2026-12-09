import { PrismaReplicaStore } from "@/lib/db/replica-store";
import { prisma } from "@/lib/db/client";
import { formatBangkok } from "@/lib/format";
import { replicaServerSource } from "@/lib/replica/servers";
import { replicaView, type ReplicaViewState } from "@/lib/replica/status";
import { getServices } from "@/lib/server/context";
import { requirePageSession } from "@/lib/server/session";
import { AddServerForm, ServerControls } from "./ReplicaServerForms";

export const dynamic = "force-dynamic";

const STATE: Record<ReplicaViewState, { text: string; pill: string }> = {
  healthy: { text: "ทำงานปกติ", pill: "ok" },
  lagging: { text: "ล่าช้า", pill: "waiting" },
  broken: { text: "หยุดทำงาน", pill: "bad" },
  unavailable: { text: "เชื่อมต่อไม่ได้", pill: "bad" },
  stale: { text: "ยังไม่มีผลตรวจล่าสุด", pill: "waiting" },
  not_configured: { text: "หยุดตรวจ", pill: "off" },
};

export default async function ReplicaServersPage() {
  const session = await requirePageSession("config.manage");
  const { replicaServers } = getServices();
  const servers = await replicaServers.list(session.user);
  const now = new Date();
  const checks = await Promise.all(servers.map((s) => new PrismaReplicaStore(prisma, replicaServerSource(s.id)).latest()));

  return (
    <>
      <p className="crumb">ตั้งค่าระบบ</p>
      <h1>เครื่อง replica</h1>
      <p className="muted">
        Portal เชื่อมต่อไปอ่านสถานะ replication ของแต่ละเครื่องทุก 5 นาที ด้วยบัญชีที่มีสิทธิ์ SLAVE MONITOR อย่างเดียว อ่านข้อมูลในตารางไม่ได้
        รหัสผ่านเก็บแบบเข้ารหัสและไม่แสดงกลับ ผลตรวจแสดงที่หน้า MariaDB Replica และภาพรวม การเปลี่ยนแปลงทุกครั้งบันทึกใน audit log
      </p>
      {!replicaServers.encryptionReady && (
        <div className="notice warn">ยังไม่ได้ตั้งค่า SETTINGS_ENCRYPTION_KEY บนเซิร์ฟเวอร์ จึงยังเพิ่มเครื่องหรือตรวจเครื่องไม่ได้</div>
      )}

      {servers.map((s, i) => {
        const view = replicaView(s.enabled ? checks[i] ?? null : null, s.enabled, now);
        const state = STATE[view.state];
        return (
          <div key={s.id} className="card" style={{ display: "grid", gap: 12 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{s.name}</h2>
              <span className={`pill ${state.pill}`}>{state.text}</span>
            </div>
            <dl className="kv">
              <dt>เครื่อง</dt>
              <dd>
                {s.host}:{s.port}
              </dd>
              <dt>บัญชี</dt>
              <dd>{s.username} (SLAVE MONITOR)</dd>
              <dt>connection</dt>
              <dd>{s.connection || "(ค่าเริ่มต้น)"}</dd>
              <dt>ตรวจล่าสุด</dt>
              <dd>{formatBangkok(checks[i]?.checkedAt ?? null)}</dd>
              {view.reason && (
                <>
                  <dt>หมายเหตุ</dt>
                  <dd className={view.state === "healthy" ? undefined : "error"}>{view.reason}</dd>
                </>
              )}
            </dl>
            <ServerControls
              csrf={session.csrfToken}
              disabled={!replicaServers.encryptionReady}
              values={{ id: s.id, name: s.name, host: s.host, port: s.port, username: s.username, connection: s.connection, enabled: s.enabled }}
            />
          </div>
        );
      })}

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0 }}>เพิ่มเครื่อง replica</h2>
        <p className="muted small">
          สร้างบัญชี monitor บนเครื่อง replica ก่อน (รันเป็น root บนเครื่องนั้น แทน IP ด้วย IP ที่เครื่อง replica เห็นว่า Portal เชื่อมต่อมา):
        </p>
        <pre className="small wrap">{`mariadb -e "CREATE USER 'portal-monitor'@'<IP ของ Portal>' IDENTIFIED BY '<รหัสผ่าน>'; GRANT SLAVE MONITOR ON *.* TO 'portal-monitor'@'<IP ของ Portal>';"`}</pre>
        <AddServerForm csrf={session.csrfToken} disabled={!replicaServers.encryptionReady} />
      </div>
      <p className="muted small">หน้านี้ไม่มีปุ่มเริ่ม หยุด หรือสลับ replication บนเครื่องปลายทาง "หยุดตรวจ" แค่ให้ Portal เลิกเชื่อมต่อไปอ่านสถานะ</p>
    </>
  );
}
