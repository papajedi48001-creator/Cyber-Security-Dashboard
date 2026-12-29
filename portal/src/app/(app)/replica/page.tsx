import Link from "next/link";
import { ModuleHeader } from "@/components/ModuleHeader";
import { can } from "@/lib/auth/authorize";
import { boardSummary, compareMatrix, pairTone, replicaKind, type Tone } from "@/lib/replica/board";
import { StatCard } from "@/components/Board";
import { DatabasePicture, ReplicaPicture, TablePicture } from "@/components/ComparePictures";
import { TableName } from "@/components/TableMark";
import { loadGdccStatuses, loadServerStatuses, loadTableComparisons, type ServerStatus, type TableComparison } from "@/lib/replica/server-status";
import { describeCompareError, type TableState } from "@/lib/replica/table-compare";
import type { ReplicaViewState } from "@/lib/replica/status";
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

const hm = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const at = (date: Date | null | undefined) => (date ? hm.format(date) : "-");

function Radar() {
  return (
    <svg className="rb-radar" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <g className="rb-radar-arm">
        <path d="M12 12V3" />
        <path d="M12 3a9 9 0 0 1 7.8 4.5L12 12z" fill="currentColor" fillOpacity="0.25" stroke="none" />
      </g>
    </svg>
  );
}

const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
    <path d="M8 4l8 8-8 8" />
  </svg>
);

function ServerRow({ server }: { server: ServerStatus }) {
  const { view } = server;
  const state = SERVER[view.state];
  const check = view.check;
  const live = view.state === "healthy" || view.state === "lagging";
  const old = view.state === "stale" || view.state === "unavailable" || view.state === "not_configured";
  return (
    <div className={`rb-replica-row rb-row-${view.state}${old ? " rb-hatched" : ""}`}>
      <span className={`rb-led${live ? " rb-led-live" : ""}`} aria-hidden="true" />
      <div className="rb-replica-name">
        <strong>{server.name}</strong>
        <span className="muted small">
          {server.location ?? `${server.host}:${server.port}`}
          {server.connection ? ` · ${server.connection}` : ""}
        </span>
      </div>
      <div className="rb-flow">
        <span className="muted small">master</span>
        <div className={`rb-rail${live ? "" : " rb-rail-dead"}`} aria-hidden="true">
          {live && (
            <>
              <span className="rb-comet">
                <i />
                <Arrow />
              </span>
              <span className="rb-comet rb-comet-2">
                <i />
                <Arrow />
              </span>
            </>
          )}
        </div>
        <span className="muted small">replica</span>
      </div>
      <span>
        ล่าช้า <b>{check && !old ? (check.lagSeconds === null ? "ไม่ทราบ" : `${check.lagSeconds} วิ`) : "ไม่ทราบ"}</b>
      </span>
      <span className="muted">ตรวจ {at(check?.checkedAt)}</span>
      <span className={state.className}>{state.text}</span>
      {(check?.binlog || (view.reason && view.state !== "healthy")) && (
        <div className="rb-replica-detail muted small">
          {check && !old && `IO ${check.ioRunning ? "Yes" : "No"} / SQL ${check.sqlRunning ? "Yes" : "No"}`}
          {check?.binlog &&
            ` · ${old ? "binlog ล่าสุดที่รู้" : "binlog"} ${check.binlog.execFile} : ${check.binlog.execPos.toLocaleString("en-US")}${old && check.binlogAt ? ` (${formatBangkok(check.binlogAt)})` : ""}`}
          {view.reason && view.state !== "healthy" && <span className="state-bad"> · {view.reason}</span>}
        </div>
      )}
    </div>
  );
}

const CELL_ICON: Record<TableState, string> = {
  match: "M5 12l5 5L19 7",
  behind: "M12 6v6l4 3",
  mismatch: "M6 6l12 12M18 6L6 18",
  error: "M6 6l12 12M18 6L6 18",
  stale: "M12 7v6M12 17v.5",
};

function Cell({ cell }: { cell: TableComparison["tables"][number] | null }) {
  if (!cell) return <span className="muted">ไม่ได้เทียบ</span>;
  const state = TABLE[cell.state];
  const text = cell.state === "behind" && cell.difference ? `ตามหลัง ${n(cell.difference)} แถว` : cell.state === "mismatch" && cell.difference !== null ? `ไม่ตรงกัน (${cell.difference > 0 ? "+" : ""}${n(cell.difference)})` : state.text;
  const error = cell.result ? describeCompareError(cell.result) : null;
  const detail = cell.result
    ? `master ${n(cell.result.master.rows)} / replica ${n(cell.result.replica.rows)}${cell.result.master.maxKey !== null || cell.result.replica.maxKey !== null ? ` · คีย์ล่าสุด ${n(cell.result.master.maxKey)} / ${n(cell.result.replica.maxKey)}` : ""}`
    : undefined;
  return (
    <span className={`rb-cell rb-cell-${cell.state}`} title={detail}>
      <span className="rb-cell-main">
        <svg className="rb-draw" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
          <path pathLength={1} d={CELL_ICON[cell.state]} />
        </svg>
        {text}
      </span>
      {cell.state === "error" && error && <span className="muted small">{error}</span>}
    </span>
  );
}

const PAIR_TONE: Record<Tone, string> = {
  ok: "ตรงกันทุกตาราง",
  warn: "มีตารางที่ replica ตามหลัง",
  bad: "มีตารางที่ไม่ตรงกันหรืออ่านไม่ได้",
  unknown: "ไม่ทราบ (มีตารางที่ยังไม่มีผลล่าสุด)",
};

function Matrix({ comparisons }: { comparisons: TableComparison[] }) {
  const rows = compareMatrix(comparisons);
  const cols = `minmax(230px, 1.2fr) 130px repeat(${comparisons.length}, minmax(170px, 1fr))`;
  return (
    <div className="table-wrap">
      <div className="rb-matrix" style={{ gridTemplateColumns: cols }} role="table" aria-label="เทียบตาราง master / replica">
        <div className="rb-matrix-head" role="row">
          <span role="columnheader">
            <TablePicture />
            <b>ตาราง</b>
          </span>
          <span role="columnheader">
            <DatabasePicture />
            <b>แถว master</b>
          </span>
          {comparisons.map((c) => {
            const tone = pairTone(c.tables);
            return (
              <span role="columnheader" key={c.pair.id} className={`rb-pic-${tone}`} title={PAIR_TONE[tone]}>
                <ReplicaPicture kind={replicaKind(c.pair.name, c.pair.replicaHost)} />
                <b>{c.pair.name}</b>
                <span className="muted small">
                  ทุก {c.pair.intervalMinutes} นาที · {at(c.pair.lastRunAt)}
                </span>
              </span>
            );
          })}
        </div>
        {rows.map((r, i) => {
          const masterRows = r.cells.find((c) => c?.result?.master.rows != null)?.result?.master.rows;
          return (
            <div className="rb-matrix-row" role="row" key={r.table} style={{ animationDelay: `${i * 60}ms` }}>
              <span role="cell" className="rb-table">
                <TableName name={r.table} />
              </span>
              <span role="cell" className="rb-num">{n(masterRows)}</span>
              {r.cells.map((c, j) => (
                <span role="cell" key={comparisons[j]?.pair.id ?? j}>
                  <Cell cell={c} />
                </span>
              ))}
            </div>
          );
        })}
      </div>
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
  const summary = boardSummary(servers, comparisons);
  const admin = can(session.user, "config.manage");
  return (
    <>
      <ModuleHeader name={getModule("db-replica").name} asOf={now} lead="สถานะการทำสำเนาฐานข้อมูล HOSxP และการเทียบจำนวนแถวระหว่าง master กับ replica" />
      <div className="rb-stat-grid">
        <StatCard label="replica ทำงานปกติ" stat={summary.replicas} />
        <StatCard label="ล่าช้าสูงสุด" stat={summary.lag} />
        <StatCard label="ตารางที่ตรงกัน" stat={summary.tables} />
        <StatCard label="ต้องดู" stat={summary.attention} />
      </div>
      <section className="rb-board" aria-labelledby="servers-heading">
        <div className="rb-board-head">
          <Radar />
          <h2 id="servers-heading">เครื่อง replica</h2>
          <span className="muted small">ตรวจทุก 5 นาที</span>
          {admin && (
            <Link className="small rb-board-link" href="/settings/replicas">
              {added.length > 0 ? "จัดการเครื่อง replica" : "เพิ่มเครื่อง replica"}
            </Link>
          )}
        </div>
        {servers.length === 0 ? (
          <p className="muted rb-board-empty">
            ยังไม่มีเครื่อง replica ที่ตรวจ{" "}
            {admin ? <Link href="/settings/replicas">เพิ่มได้ที่ ตั้งค่าระบบ › เครื่อง replica</Link> : "ให้ผู้ดูแลระบบเพิ่มที่ ตั้งค่าระบบ › เครื่อง replica"}
          </p>
        ) : (
          servers.map((server) => <ServerRow key={server.id} server={server} />)
        )}
      </section>
      <section className="rb-board" aria-labelledby="compare-heading">
        <div className="rb-board-head">
          <h2 id="compare-heading">เทียบตาราง master / replica</h2>
          <span className="muted small">ชี้ที่ช่องเพื่อดูจำนวนแถวสองฝั่ง</span>
          {admin && (
            <Link className="small rb-board-link" href="/settings/table-compare">
              ตั้งค่าการเทียบ
            </Link>
          )}
        </div>
        {comparisons.length === 0 ? (
          <p className="muted rb-board-empty">
            ยังไม่ได้ตั้งค่าการเทียบตาราง{" "}
            {admin ? <Link href="/settings/table-compare">เลือกฐานข้อมูลและตารางได้ที่ ตั้งค่าระบบ › เทียบตาราง</Link> : "ให้ผู้ดูแลระบบตั้งค่าที่ ตั้งค่าระบบ › เทียบตาราง"}
          </p>
        ) : (
          <Matrix comparisons={comparisons} />
        )}
        <p className="muted small rb-board-empty">
          จำนวนแถวสองฝั่งนับเกือบพร้อมกัน replica ที่ตามหลังไม่กี่แถวจึงเป็นเรื่องปกติเมื่อมี lag ถ้า replica มีแถวมากกว่าหรือคีย์ล่าสุดใหม่กว่า master ถือว่าไม่ตรงกัน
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
