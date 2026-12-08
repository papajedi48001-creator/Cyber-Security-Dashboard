import Link from "next/link";
import { ModuleHeader } from "@/components/ModuleHeader";
import { can } from "@/lib/auth/authorize";
import { loadGdccStatuses, loadServerStatuses, loadTableComparisons, type ServerStatus, type TableComparison } from "@/lib/replica/server-status";
import { describeCompareError, type TableState } from "@/lib/replica/table-compare";
import { MAX_HEALTHY_LAG_SECONDS, type ReplicaViewState } from "@/lib/replica/status";
import { evaluatePairs, type DatabaseState, type PairState, type PairView, type StoredReport } from "@/lib/db-replica/report";
import { formatBangkok } from "@/lib/format";
import { getModule } from "@/lib/modules/registry";
import { getServices } from "@/lib/server/context";
import { requireModulePage } from "@/lib/server/session";

const SERVER: Record<ReplicaViewState, { text: string; className: string }> = {
  healthy: { text: "ทำงานปกติ", className: "state-ok" },
  lagging: { text: "ล่าช้า", className: "state-warn" },
  broken: { text: "หยุดทำงาน", className: "state-bad" },
  unavailable: { text: "Portal เชื่อมต่อไปตรวจไม่ได้", className: "state-bad" },
  stale: { text: "ไม่ทราบสถานะ (ยังไม่มีผลตรวจล่าสุด)", className: "state-warn" },
  not_configured: { text: "หยุดตรวจ", className: "" },
};

const TABLE: Record<TableState, { text: string; className: string }> = {
  match: { text: "ตรงกัน", className: "state-ok" },
  behind: { text: "replica ตามหลัง (ปกติถ้ามี lag)", className: "state-warn" },
  mismatch: { text: "ไม่ตรงกัน", className: "state-bad" },
  error: { text: "อ่านไม่ได้", className: "state-bad" },
  stale: { text: "ไม่ทราบ (ยังไม่มีผลล่าสุด)", className: "state-warn" },
};

const n = (value: number | null | undefined) => (value === null || value === undefined ? "-" : value.toLocaleString("en-US"));

function Comparison({ comparison }: { comparison: TableComparison }) {
  const { pair, tables } = comparison;
  return (
    <div className="card">
      <h3>
        {pair.name} <span className="muted small">master {pair.masterHost} · replica {pair.replicaHost} · ทุก {pair.intervalMinutes} นาที</span>
      </h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ตาราง</th>
              <th>แถว master</th>
              <th>แถว replica</th>
              <th>ต่าง</th>
              <th>คีย์ล่าสุด (master / replica)</th>
              <th>สถานะ</th>
              <th>เทียบเมื่อ</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((t) => {
              const state = TABLE[t.state];
              const error = t.result ? describeCompareError(t.result) : null;
              return (
                <tr key={t.table}>
                  <td>{t.table}</td>
                  <td>{n(t.result?.master.rows)}</td>
                  <td>{n(t.result?.replica.rows)}</td>
                  <td>{t.difference === null ? "-" : t.difference > 0 ? `+${n(t.difference)}` : n(t.difference)}</td>
                  <td>
                    {t.state === "error"
                      ? "-"
                      : t.result?.master.maxKey === null && t.result?.replica.maxKey === null
                      ? "ไม่มีคีย์ auto-increment"
                      : `${n(t.result?.master.maxKey)} / ${n(t.result?.replica.maxKey)}`}
                  </td>
                  <td className={state.className}>
                    {state.text}
                    {t.state === "error" && error && <div className="muted small">{error}</div>}
                  </td>
                  <td>{formatBangkok(t.result?.checkedAt ?? null)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ServerCard({ server }: { server: ServerStatus }) {
  const { view } = server;
  const state = SERVER[view.state];
  const check = view.check;
  const old = view.state === "stale" || view.state === "unavailable";
  return (
    <div className="card">
      <h3>
        {server.name} <span className={state.className}>{state.text}</span>
      </h3>
      <dl className="kv">
        <dt>เครื่อง</dt>
        <dd>
          {server.location ?? `${server.host}:${server.port}`} · connection {server.connection || "(ค่าเริ่มต้น)"}
        </dd>
        <dt>ตรวจล่าสุด</dt>
        <dd>{formatBangkok(check?.checkedAt ?? null)}</dd>
        {check && !old && (
          <>
            <dt>IO / SQL thread</dt>
            <dd>
              {check.ioRunning ? "Yes" : "No"} / {check.sqlRunning ? "Yes" : "No"}
            </dd>
            <dt>ล่าช้า</dt>
            <dd>{check.lagSeconds === null ? "ไม่ทราบ" : `${check.lagSeconds} วินาที (เกณฑ์ ${MAX_HEALTHY_LAG_SECONDS})`}</dd>
          </>
        )}
        {check?.binlog && (
          <>
            <dt>{old ? "binlog ล่าสุดที่รู้" : "อ่าน / ทำตาม binlog ถึง"}</dt>
            <dd>
              {check.binlog.readFile} : {check.binlog.readPos.toLocaleString("en-US")} / {check.binlog.execFile} :{" "}
              {check.binlog.execPos.toLocaleString("en-US")}
              {old && check.binlogAt ? ` (${formatBangkok(check.binlogAt)})` : ""}
            </dd>
          </>
        )}
        {view.reason && (
          <>
            <dt>หมายเหตุ</dt>
            <dd className={view.state === "healthy" ? undefined : "state-bad"}>{view.reason}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

export const dynamic = "force-dynamic";

const PAIR: Record<PairState, { text: string; className: string }> = {
  healthy: { text: "ทำงานปกติ", className: "state-ok" },
  lagging: { text: "ล่าช้า", className: "state-warn" },
  broken: { text: "หยุดทำงาน", className: "state-bad" },
  stale: { text: "ไม่ทราบสถานะ (รายงานเก่า)", className: "state-warn" },
  waiting: { text: "รอรายงานฝั่ง replica", className: "state-warn" },
};

const DB: Record<DatabaseState, { text: string; className: string }> = {
  matching: { text: "ตรงกัน", className: "state-ok" },
  missing_on_replica: { text: "ไม่มีบน replica", className: "state-bad" },
  tables_missing: { text: "จำนวนตารางไม่ครบ", className: "state-bad" },
  size_differs: { text: "ขนาดต่างเกิน 2%", className: "state-warn" },
  not_replicated: { text: "ไม่ได้ทำสำเนา (ตามตัวกรอง)", className: "" },
  master_unknown: { text: "ไม่มีรายงานล่าสุดจาก master", className: "state-warn" },
};

const gb = (bytes: number | null | undefined) => (bytes === null || bytes === undefined ? "-" : `${(bytes / 1024 ** 3).toFixed(2)} GB`);

function SideCard({ title, side, empty }: { title: string; side: (StoredReport & { stale: boolean }) | null; empty: string }) {
  if (!side)
    return (
      <div className="card">
        <h3>{title}</h3>
        <p className="muted">{empty}</p>
      </div>
    );
  const { report } = side;
  const total = report.databases.reduce((s, d) => s + d.bytes, 0);
  return (
    <div className="card">
      <h3>
        {title} {side.stale && <span className="pill waiting">ข้อมูลเก่า</span>}
      </h3>
      <dl className="kv">
        <dt>เครื่อง</dt>
        <dd>{report.host}</dd>
        <dt>รายงานล่าสุด</dt>
        <dd>{formatBangkok(side.receivedAt)}</dd>
        <dt>ขนาดฐานข้อมูลรวม</dt>
        <dd>{gb(total)}</dd>
        {report.binlog && (
          <>
            <dt>binlog ปัจจุบัน</dt>
            <dd>
              {report.binlog.file} : {report.binlog.position.toLocaleString("en-US")}
            </dd>
            <dt>binlog ที่เก็บไว้</dt>
            <dd>
              {report.binlog.files} ไฟล์ ({gb(report.binlog.total_bytes)})
            </dd>
          </>
        )}
        {report.replication && (
          <>
            <dt>connection</dt>
            <dd>{report.replication.connection || "(ค่าเริ่มต้น)"}</dd>
            <dt>IO / SQL thread</dt>
            <dd>
              {report.replication.io_running ? "Yes" : "No"} / {report.replication.sql_running ? "Yes" : "No"}
            </dd>
            <dt>ล่าช้า</dt>
            <dd>{report.replication.seconds_behind_master === null ? "ไม่ทราบ" : `${report.replication.seconds_behind_master} วินาที`}</dd>
            <dt>อ่าน binlog ถึง</dt>
            <dd>
              {report.replication.master_log_file ?? "-"} : {report.replication.read_master_log_pos?.toLocaleString("en-US") ?? "-"}
            </dd>
            <dt>ทำตามถึง</dt>
            <dd>
              {report.replication.relay_master_log_file ?? "-"} : {report.replication.exec_master_log_pos?.toLocaleString("en-US") ?? "-"}
            </dd>
            {report.replication.last_errno > 0 && (
              <>
                <dt>error ล่าสุด</dt>
                <dd className="state-bad">
                  {report.replication.last_errno} {report.replication.last_error}
                </dd>
              </>
            )}
          </>
        )}
        {report.disk && (
          <>
            <dt>พื้นที่ดิสก์</dt>
            <dd>
              ใช้ {gb(report.disk.used_bytes)} จาก {gb(report.disk.total_bytes)} (
              {Math.round((report.disk.used_bytes / report.disk.total_bytes) * 100)}%)
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function Pair({ view }: { view: PairView }) {
  const state = PAIR[view.state];
  return (
    <section aria-labelledby={`pair-${view.pair}`}>
      <h2 id={`pair-${view.pair}`}>
        คู่ {view.pair} <span className={state.className}>{state.text}</span>
      </h2>
      <p className="muted">{view.reason}</p>
      <div className="pair-grid">
        <SideCard title="Master" side={view.master} empty="ยังไม่มีรายงานจาก master (ติดตั้ง Replica Reporter ฝั่ง master เพื่อเทียบขนาดข้อมูล)" />
        <div className="card">
          <h3>ข้อมูล replica เทียบ master</h3>
          {view.volumePercent === null ? (
            <p className="big-num muted">ไม่ทราบ</p>
          ) : (
            <>
              <p className="big-num">{view.volumePercent}%</p>
              <div className="meter" role="img" aria-label={`replica มีข้อมูล ${view.volumePercent}% ของ master`}>
                <div className="meter-fill" style={{ width: `${Math.min(view.volumePercent, 100)}%` }} />
              </div>
            </>
          )}
          <p className="muted small">ค่าประมาณจากขนาดไฟล์ของฐานข้อมูลที่ทำสำเนา ไฟล์สองฝั่งอาจต่างกันเล็กน้อยตามการจัดเก็บ ให้ดูคู่กับความล่าช้าและจำนวนตาราง</p>
        </div>
        <SideCard title="Replica" side={view.replica} empty="ยังไม่มีรายงานจาก replica" />
      </div>
      <div className="card">
        <h3>เปรียบเทียบฐานข้อมูล</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ฐานข้อมูล</th>
                <th>Master</th>
                <th>Replica</th>
                <th>ตาราง (master / replica)</th>
                <th>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {view.databases.map((d) => (
                <tr key={d.name}>
                  <td>{d.name}</td>
                  <td>{gb(d.masterBytes)}</td>
                  <td>{gb(d.replicaBytes)}</td>
                  <td>
                    {d.masterTables ?? "-"} / {d.replicaTables ?? "-"}
                  </td>
                  <td className={DB[d.state].className}>{DB[d.state].text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {view.hiddenSystemDatabases > 0 && <p className="muted small">ซ่อนฐานข้อมูลระบบ {view.hiddenSystemDatabases} รายการ</p>}
      </div>
    </section>
  );
}

export default async function ReplicaPage() {
  const session = await requireModulePage("db-replica");
  const { replicaReports, config } = getServices();
  const now = new Date();
  const pairs = evaluatePairs(await replicaReports.all(), now);
  const added = await loadServerStatuses(now);
  const servers = [...(await loadGdccStatuses(now)), ...added];
  const comparisons = await loadTableComparisons(now);
  const admin = can(session.user, "config.manage");
  return (
    <>
      <ModuleHeader name={getModule("db-replica").name} />
      <section aria-labelledby="servers-heading">
        <h2 id="servers-heading">เครื่อง replica ที่ Portal ตรวจเอง</h2>
        {servers.length === 0 ? (
          <div className="card">
            <p className="muted">
              ยังไม่ได้เพิ่มเครื่อง replica{" "}
              {admin ? <Link href="/settings/replicas">เพิ่มได้ที่ ตั้งค่าระบบ › เครื่อง replica</Link> : "ให้ผู้ดูแลระบบเพิ่มที่ ตั้งค่าระบบ › เครื่อง replica"}
            </p>
          </div>
        ) : (
          <div className="pair-grid">
            {servers.map((server) => (
              <ServerCard key={server.id} server={server} />
            ))}
          </div>
        )}
        {admin && servers.length > 0 && (
          <p className="muted small">
            <Link href="/settings/replicas">{added.length > 0 ? "จัดการเครื่อง replica" : "เพิ่มเครื่อง replica"}</Link>
          </p>
        )}
      </section>
      <section aria-labelledby="compare-heading">
        <h2 id="compare-heading">เทียบตาราง master / replica</h2>
        {comparisons.length === 0 ? (
          <div className="card">
            <p className="muted">
              ยังไม่ได้ตั้งค่าการเทียบตาราง{" "}
              {admin ? <Link href="/settings/table-compare">เลือกฐานข้อมูลและตารางได้ที่ ตั้งค่าระบบ › เทียบตาราง</Link> : "ให้ผู้ดูแลระบบตั้งค่าที่ ตั้งค่าระบบ › เทียบตาราง"}
            </p>
          </div>
        ) : (
          comparisons.map((c) => <Comparison key={c.pair.id} comparison={c} />)
        )}
        <p className="muted small">
          จำนวนแถวสองฝั่งนับเกือบพร้อมกัน แต่ระหว่างนั้นอาจมีข้อมูลเข้ามาใหม่ replica ที่ตามหลังไม่กี่แถวจึงเป็นเรื่องปกติเมื่อมี lag ถ้า replica มีแถวมากกว่าหรือคีย์ล่าสุดใหม่กว่า master
          ถือว่าไม่ตรงกัน
        </p>
      </section>
      <h2>รายงานจาก Replica Reporter</h2>
      {pairs.length === 0 ? (
        <div className="card">
          <p>
            <span className="pill off">รอข้อมูล</span>
          </p>
          <p>ยังไม่มีคู่ master/replica ที่ส่งรายงานเข้ามา หน้านี้จะแสดงเปอร์เซ็นต์ข้อมูล replica เทียบ master สถานะการทำสำเนา และตารางเปรียบเทียบฐานข้อมูล เมื่อติดตั้ง Replica Reporter แล้ว</p>
          {!config.replicaReportToken && <p className="state-warn">ยังไม่ได้ตั้งค่า REPLICA_REPORT_TOKEN ใน Portal จึงยังรับรายงานไม่ได้</p>}
        </div>
      ) : (
        pairs.map((view) => <Pair key={view.pair} view={view} />)
      )}
      <p className="muted small">
        โมดูลนี้อ่านอย่างเดียว ไม่มีปุ่มเริ่ม หยุด หรือสลับ replica เครื่องที่ Portal ตรวจเองตรวจทุก 5 นาที และถือว่าไม่ทราบสถานะเมื่อไม่มีผลตรวจเกิน 15 นาที
        รายงานจาก Replica Reporter ส่งเข้ามาทุกนาที และถือว่าเก่าเมื่อเกิน 5 นาที
      </p>
    </>
  );
}
