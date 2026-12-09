import { Board, StatGrid } from "@/components/Board";
import { figure, issues, ratio, unknownStat } from "@/lib/ui/stat";
import { formatTime } from "@/lib/format";
import { ModuleHeader } from "@/components/ModuleHeader";
import { getModule } from "@/lib/modules/registry";
import { formatBangkok } from "@/lib/format";
import { prisma } from "@/lib/db/client";
import { getServices } from "@/lib/server/context";
import { requireModulePage } from "@/lib/server/session";
import { getSourceOverview } from "@/lib/sources";

const STATUS_LABEL = { healthy: "ปกติ", stale: "ขาดหาย", unknown: "ไม่ทราบสถานะ" } as const;
const STATUS_CLASS = { healthy: "state-ok", stale: "state-bad", unknown: "state-warn" } as const;

export default async function SourcesPage() {
  const session = await requireModulePage("log-sources");
  const { config } = getServices();
  const now = new Date();
  const overview = await getSourceOverview(prisma, session.user, config.wazuh.pollIntervalSeconds, now);
  const fresh = overview.connector.status === "fresh";
  const count = (status: "healthy" | "stale" | "unknown") => overview.sources.filter((s) => s.status === status).length;
  return (
    <>
      <ModuleHeader name={getModule("log-sources").name} asOf={now} lead="แหล่งที่ส่ง Log เข้า Wazuh ดูจากเวลาของ Event ล่าสุด แหล่งที่ไม่ส่งข้อมูลแสดงเป็นไม่ทราบสถานะ ไม่ใช่ปกติ" />
      <StatGrid
        stats={[
          { label: "ส่งตามเกณฑ์", stat: ratio({ ok: count("healthy"), total: overview.sources.length, note: fresh ? (overview.sources.length ? "แหล่งที่ส่ง Log ปกติ" : "ยังไม่ได้ลงทะเบียนแหล่ง Log") : "ข้อมูลจาก Wazuh ไม่เป็นปัจจุบัน", unknown: !fresh, short: count("stale") ? "bad" : "warn" }) },
          { label: "ขาดหาย", stat: issues({ count: count("stale"), note: count("stale") ? "ไม่ส่ง Log เกินเกณฑ์" : "ไม่มีแหล่งที่ขาดหาย", tone: "bad", unknown: !fresh }) },
          { label: "ไม่ทราบสถานะ", stat: count("unknown") ? { value: String(count("unknown")), note: "ไม่ได้แปลว่าปกติ", tone: "unknown", fraction: 0 } : figure({ value: "0", note: "ทุกแหล่งมีข้อมูล", unknown: !fresh }) },
          { label: "ดึงจาก Wazuh", stat: fresh ? figure({ value: formatTime(overview.connector.lastSuccessAt), note: "สำเร็จล่าสุด (อ่านอย่างเดียว)" }) : unknownStat(overview.connector.reason) },
        ]}
      />
      <div className="card">
        <strong>การดึงข้อมูลจาก Wazuh: </strong>
        <span className={overview.connector.status === "fresh" ? "state-ok" : "state-bad"}>{overview.connector.reason}</span>
        <div className="muted">สำเร็จล่าสุด {formatBangkok(overview.connector.lastSuccessAt)}</div>
        {overview.connector.lastError && <div className="error">ข้อผิดพลาดล่าสุด: {overview.connector.lastError}</div>}
      </div>
      <Board icon="pulse" title="แหล่ง Log" meta={`${overview.sources.length} แหล่ง`}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>แหล่ง</th>
              <th>ประเภท</th>
              <th>Asset</th>
              <th>สถานะ</th>
              <th>ข้อมูลล่าสุด</th>
              <th>รายละเอียด</th>
            </tr>
          </thead>
          <tbody>
            {overview.sources.map((s) => (
              <tr key={s.name}>
                <td>{s.name}</td>
                <td>{s.type}</td>
                <td>{s.assetName ?? "-"}</td>
                <td className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</td>
                <td>{formatBangkok(s.lastEventAt)}</td>
                <td>{s.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </Board>
    </>
  );
}
