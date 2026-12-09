import { StatGrid } from "@/components/Board";
import { figure, issues, ratio } from "@/lib/ui/stat";
import Link from "next/link";
import { ModuleHeader } from "@/components/ModuleHeader";
import { can } from "@/lib/auth/authorize";
import { readFilesStatus } from "@/lib/backup-files/exchange";
import { evaluateFilesStatus, type FilesView } from "@/lib/backup-files/status";
import type { BackupHealth, BackupJobStatus } from "@/lib/backups/status";
import { formatBangkok } from "@/lib/format";
import { getModule, isModuleEnabled } from "@/lib/modules/registry";
import { MAX_HEALTHY_LAG_SECONDS, replicaView, type ReplicaViewState } from "@/lib/replica/status";
import { getServices } from "@/lib/server/context";
import { requireModulePage } from "@/lib/server/session";
import { backupsTriage } from "@/lib/ui/triage";
import { BACKUP_TABS, TABS } from "./tabs";
import { createJobAction, importReportAction, recordEvidenceAction, recordVerificationAction } from "./actions";

const HEALTH: Record<BackupHealth, { text: string; className: string }> = {
  ok: { text: "สำรองตามรอบ", className: "state-ok" },
  failing: { text: "ล้มเหลว", className: "state-bad" },
  stale: { text: "ขาดรอบ", className: "state-bad" },
  unencrypted: { text: "ไม่ได้เข้ารหัส", className: "state-bad" },
  unknown: { text: "ไม่มีข้อมูล", className: "state-warn" },
};

const REPLICA: Record<ReplicaViewState, { text: string; className: string }> = {
  healthy: { text: "ทำงานปกติ", className: "state-ok" },
  lagging: { text: "ล่าช้า", className: "state-warn" },
  broken: { text: "หยุดทำงาน", className: "state-bad" },
  unavailable: { text: "เชื่อมต่อไม่ได้", className: "state-bad" },
  stale: { text: "ไม่ทราบสถานะ", className: "state-warn" },
  not_configured: { text: "ยังไม่ได้ตั้งค่า", className: "state-warn" },
};

/** Capacity pruning policy on the GDCC Backup VM (ADR 0009), used until the VM reports its own values. */
const PRUNING = { startPercent: 75, stopPercent: 65, keepGoodHosxpFiles: 7, minAgeDays: 7, maxPerRunPercent: 20 };

/** The GDCC file report (when configured) carries the volume and the files the VM pruned. */
async function gdccView(): Promise<FilesView> {
  const { config } = getServices();
  return evaluateFilesStatus(config.gdccFiles ? await readFilesStatus(config.gdccFiles.statusPath) : null, new Date());
}


type Tab = (typeof TABS)[number]["id"];

const gb = (bytes: number | null) => (bytes === null ? "-" : `${(bytes / 1024 ** 3).toFixed(1)} GB`);

function problemText(s: BackupJobStatus): string {
  if (s.health === "failing") return `ล้มเหลว ${s.consecutiveFailures} ครั้งติดกัน`;
  if (s.health === "stale") return `ขาดรอบ ข้อมูลล่าสุดเมื่อ ${s.dataAgeHours} ชั่วโมงก่อน (รอบ ${s.job.expectedIntervalHours} ชั่วโมง)`;
  if (s.health === "unencrypted") return "ไฟล์ล่าสุดไม่ได้เข้ารหัสก่อนส่ง";
  return "ยังไม่มีรายงานจากระบบ backup";
}

export default async function BackupsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; job?: string; error?: string; notice?: string }>;
}) {
  const session = await requireModulePage("cloud-backup");
  const params = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === params.tab) ? (params.tab as Tab) : "overview";
  const services = getServices();
  const statuses = await services.backups.listBackupStatus(session.user);
  const unverified = statuses.filter((s) => s.recovery !== "verified").length;
  const health = (h: (typeof statuses)[number]["health"]) => statuses.filter((s) => s.health === h).length;
  const triage = backupsTriage({ healths: statuses.map((s) => s.health), unverified });
  const canRecord = can(session.user, "backup.record");
  const isAdmin = can(session.user, "config.manage");
  const csrf = <input type="hidden" name="csrf" value={session.csrfToken} />;
  const jobOptions = statuses.map((s) => <option key={s.job.id}>{s.job.name}</option>);

  return (
    <>
      <ModuleHeader
        name={getModule("cloud-backup").name}
        lead="แสดงผลตามที่ระบบ backup รายงาน การ backup สำเร็จไม่ได้แปลว่ากู้คืนได้ ต้องมีผลทดสอบกู้คืนแยกต่างหาก"
        triage={triage}
        tabs={BACKUP_TABS}
        current={tab}
        basePath="/backups"
      />
      <StatGrid
        stats={[
          { label: "งานที่สำรองตามรอบ", stat: ratio({ ok: health("ok"), total: statuses.length, note: statuses.length ? "งาน backup ที่ติดตาม" : "ยังไม่มีงานที่ติดตาม", short: health("failing") + health("stale") ? "bad" : "warn" }) },
          { label: "ยืนยันกู้คืนได้", stat: ratio({ ok: statuses.length - unverified, total: statuses.length, note: "มีผลทดสอบกู้คืน" }) },
          { label: "ล้มเหลวหรือขาดรอบ", stat: issues({ count: health("failing") + health("stale") + health("unencrypted"), note: "รวมงานที่ไม่ได้เข้ารหัส", tone: "bad", unknown: statuses.length === 0 }) },
          { label: "ไม่มีข้อมูล", stat: health("unknown") ? { value: String(health("unknown")), note: "ไม่ได้แปลว่าปกติ", tone: "unknown", fraction: 0 } : figure({ value: "0", note: "ทุกงานมีผลรายงาน", unknown: statuses.length === 0 }) },
        ]}
      />
      {params.error && <p className="error" role="alert">{params.error}</p>}
      {params.notice && <p className="state-ok" role="status">{params.notice}</p>}

      {tab === "overview" && <Overview statuses={statuses} view={await gdccView()} />}
      {tab === "history" && <History session={session} job={params.job} jobs={statuses.map((s) => s.job.name)} />}
      {tab === "pruning" && <Pruning view={await gdccView()} />}
      {tab === "replica" && <Replicas />}
      {tab === "record" && (
        <>
          {!canRecord && !isAdmin && <p className="muted">บทบาทของคุณดูได้อย่างเดียว</p>}
          <div className="forms">
            {canRecord && statuses.length > 0 && (
              <>
                <div className="card">
                  <h2>บันทึกผล backup</h2>
                  <form className="stack" action={recordEvidenceAction}>
                    {csrf}
                    <label>งาน<select name="jobName">{jobOptions}</select></label>
                    <label>ผล<select name="result"><option value="SUCCESS">สำเร็จ</option><option value="FAILED">ล้มเหลว</option></select></label>
                    <label>เสร็จเมื่อ (เวลาไทย)<input type="datetime-local" name="completedAt" required /></label>
                    <label>ขนาด (GB)<input type="number" name="sizeGb" min="0" step="0.1" /></label>
                    <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="encrypted" defaultChecked /> เข้ารหัสก่อนส่ง GDCC</label>
                    <label>เก็บถึงวันที่<input type="date" name="retentionUntil" /></label>
                    <button type="submit">บันทึกผล backup</button>
                  </form>
                </div>
                <div className="card">
                  <h2>บันทึกผลทดสอบกู้คืน</h2>
                  <form className="stack" action={recordVerificationAction}>
                    {csrf}
                    <label>งาน<select name="jobName">{jobOptions}</select></label>
                    <label>ทดสอบเมื่อ (เวลาไทย)<input type="datetime-local" name="testedAt" required /></label>
                    <label>ผล<select name="result"><option value="PASSED">กู้คืนได้</option><option value="FAILED">กู้คืนไม่ได้</option></select></label>
                    <label>อ้างอิงหลักฐาน (ชื่อไฟล์/ที่เก็บ)<input name="reference" required maxLength={500} /></label>
                    <button type="submit">บันทึกผลทดสอบกู้คืน</button>
                  </form>
                </div>
                <div className="card">
                  <h2>นำเข้ารายงานจากระบบ backup (CSV)</h2>
                  <form className="stack" action={importReportAction}>
                    {csrf}
                    <label>
                      job,result,completed_at,size_bytes,encrypted,retention_until
                      <textarea name="csv" rows={6} required placeholder="hosxp-db-nightly,SUCCESS,2026-10-14T01:00:00+07:00,5368709120,yes,2027-10-14" />
                    </label>
                    <button type="submit">นำเข้า</button>
                  </form>
                </div>
              </>
            )}
            {isAdmin && (
              <div className="card">
                <h2>เพิ่มงาน backup ที่ติดตาม</h2>
                <form className="stack" action={createJobAction}>
                  {csrf}
                  <label>ชื่องาน (A-Z a-z 0-9 . _ -)<input name="name" required /></label>
                  <label>Asset (ถ้ามี)<input name="assetName" /></label>
                  <label>รอบที่คาดไว้ (ชั่วโมง)<input type="number" name="expectedIntervalHours" min="1" max="744" defaultValue={24} required /></label>
                  <label>ปลายทาง<input name="destination" defaultValue="GDCC" required /></label>
                  <button type="submit">เพิ่มงาน</button>
                </form>
              </div>
            )}
          </div>
        </>
      )}

      <p className="muted small" style={{ marginTop: 16 }}>
        โมดูลนี้ไม่มีปุ่มกู้คืน สั่งสำรอง หรือลบไฟล์ทันที การทำลายไฟล์ backup HOSxP บน GDCC ทำได้เฉพาะผ่าน{" "}
        <Link href="/backups/files">คำขอจัดการไฟล์</Link> ที่มีผู้อนุมัติและช่วงพักรอ Backup Deletion Hold
      </p>
    </>
  );
}

function StorageCard({ view }: { view: FilesView }) {
  const volume = view.volume;
  const start = volume?.maxUsePercent ?? PRUNING.startPercent;
  const marks = (
    <>
      <div className="mark" style={{ left: `${PRUNING.stopPercent}%` }}><span>หยุดลบ {PRUNING.stopPercent}%</span></div>
      <div className="mark" style={{ left: `${start}%` }}><span>เริ่มลบ {start}%</span></div>
    </>
  );
  if (!volume) {
    return (
      <div className="card">
        <h2>พื้นที่บน Backup VM</h2>
        <p className="big-num muted">รอข้อมูล</p>
        <div className="meter" role="img" aria-label="ยังไม่มีข้อมูลพื้นที่">{marks}</div>
        <p className="muted small">จะแสดงเมื่อ GDCC ส่งรายงานไฟล์และพื้นที่เข้ามา ไม่แสดงเป็น 0% หรือปกติระหว่างรอ</p>
      </div>
    );
  }
  const stale = view.state !== "fresh";
  return (
    <div className="card">
      <h2>พื้นที่บน Backup VM</h2>
      <p className="row" style={{ alignItems: "baseline" }}>
        <span className={`big-num${stale ? " muted" : ""}`}>{volume.usedPercent}%</span>
        <span className="muted">{gb(volume.usedBytes)} จาก {gb(volume.totalBytes)}</span>
        {stale && <span className="pill waiting">ข้อมูลเก่า</span>}
      </p>
      <div className="meter" role="img" aria-label={`ใช้พื้นที่ ${volume.usedPercent}%`}>
        <div className="fill" style={{ width: `${Math.min(100, volume.usedPercent)}%`, opacity: stale ? 0.4 : 1 }} />
        {marks}
      </div>
      <p className="muted small">
        รายงานเมื่อ {formatBangkok(view.generatedAt)} · เก็บไฟล์ HOSxP ล่าสุดอย่างน้อย {view.keepMin} ไฟล์ · <Link href="/backups/files">ดูไฟล์</Link>
      </p>
    </div>
  );
}

function Overview({ statuses, view }: { statuses: BackupJobStatus[]; view: FilesView }) {
  const problems = statuses.filter((s) => s.health !== "ok");
  const unverified = statuses.filter((s) => s.health === "ok" && s.recovery !== "verified");
  return (
    <>
      <div className="split">
        <StorageCard view={view} />
        <div className="card">
          <h2>ต้องดู</h2>
          {statuses.length === 0 && <p className="muted">ยังไม่มีงาน backup ที่ติดตาม จึงยังไม่ทราบสถานะ</p>}
          {problems.map((s) => (
            <div key={s.job.id} className={`notice ${s.health === "unknown" ? "warn" : "bad"}`}>
              <b>{s.job.name}</b>
              {problemText(s)}
            </div>
          ))}
          {unverified.length > 0 && (
            <div className="notice warn">
              <b>ยังไม่ยืนยันการกู้คืน {unverified.length} งาน</b>
              {unverified.map((s) => s.job.name).join(", ")}
            </div>
          )}
          {statuses.length > 0 && problems.length === 0 && unverified.length === 0 && (
            <p className="state-ok">ทุกงานสำรองตามรอบและทดสอบกู้คืนแล้ว</p>
          )}
        </div>
      </div>
      <div className="card table-wrap">
        <h2>สถานะแต่ละงาน</h2>
        <table>
          <thead>
            <tr>
              <th>งาน</th><th>สถานะ</th><th>สำเร็จล่าสุด</th><th>อายุข้อมูล</th><th>ล้มเหลวติดกัน</th>
              <th>ขนาด</th><th>เข้ารหัส</th><th>ปลายทาง</th><th>เก็บถึง</th><th>การกู้คืน</th>
            </tr>
          </thead>
          <tbody>
            {statuses.map((s) => (
              <tr key={s.job.id}>
                <td>{s.job.name}{s.job.assetName && <div className="muted">{s.job.assetName}</div>}</td>
                <td className={HEALTH[s.health].className}>{HEALTH[s.health].text}</td>
                <td>{formatBangkok(s.lastSuccessAt)}</td>
                <td>{s.dataAgeHours === null ? "-" : `${s.dataAgeHours} ชม. (รอบ ${s.job.expectedIntervalHours} ชม.)`}</td>
                <td className={s.consecutiveFailures ? "state-bad" : undefined}>{s.consecutiveFailures}</td>
                <td>{gb(s.sizeBytes)}</td>
                <td>{s.encrypted === null ? "-" : s.encrypted ? "ใช่" : "ไม่"}</td>
                <td>{s.job.destination}</td>
                <td>{formatBangkok(s.retentionUntil)}</td>
                <td className={s.recovery === "verified" ? "state-ok" : "state-warn"}>
                  {s.recovery === "verified" ? "ทดสอบกู้คืนผ่าน" : "ยังไม่ยืนยันการกู้คืน"}
                  {s.lastVerification && (
                    <div className="muted">
                      ทดสอบล่าสุด {formatBangkok(s.lastVerification.testedAt)} ({s.lastVerification.result === "PASSED" ? "ผ่าน" : "ไม่ผ่าน"})
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {statuses.length === 0 && (
              <tr><td colSpan={10} className="muted">ยังไม่มีงาน backup ที่ติดตาม เพิ่มได้ที่แท็บ บันทึกข้อมูล</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

async function History({ session, job, jobs }: { session: Awaited<ReturnType<typeof requireModulePage>>; job?: string; jobs: string[] }) {
  const selected = job && jobs.includes(job) ? job : undefined;
  const rows = await getServices().backups.uploadHistory(session.user, selected);
  return (
    <div className="card table-wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>ประวัติการอัปโหลด</h2>
        <nav className="tabs" aria-label="กรองตามงาน" style={{ margin: 0, border: 0 }}>
          <Link href="/backups?tab=history" aria-current={!selected ? "page" : undefined}>ทั้งหมด</Link>
          {jobs.map((j) => (
            <Link key={j} href={`/backups?tab=history&job=${encodeURIComponent(j)}`} aria-current={selected === j ? "page" : undefined}>
              {j}
            </Link>
          ))}
        </nav>
      </div>
      <table>
        <thead>
          <tr><th>เสร็จเมื่อ</th><th>งาน</th><th>ผล</th><th>ขนาด</th><th>เข้ารหัส</th><th>เก็บถึง</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{formatBangkok(r.completedAt)}</td>
              <td>{r.jobName}</td>
              <td><span className={`pill ${r.result === "SUCCESS" ? "ok" : "bad"}`}>{r.result === "SUCCESS" ? "สำเร็จ" : "ล้มเหลว"}</span></td>
              <td>{gb(r.sizeBytes)}</td>
              <td>{r.encrypted ? "ใช่" : "ไม่"}</td>
              <td>{formatBangkok(r.retentionUntil)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={6} className="muted">ยังไม่มีประวัติ</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Pruning({ view }: { view: FilesView }) {
  return (
    <div className="split">
      <div className="card">
        <h2>นโยบายการลบตามพื้นที่</h2>
        <dl className="kv">
          <dt>เริ่มลบเมื่อพื้นที่ถึง</dt><dd>{view.volume?.maxUsePercent ?? PRUNING.startPercent}% (รวมที่เผื่อไฟล์ HOSxP ถัดไป)</dd>
          <dt>ลบจนเหลือ</dt><dd>{PRUNING.stopPercent}%</dd>
          <dt>เก็บไฟล์ HOSxP ที่ดีอย่างน้อย</dt><dd>{view.keepMin || PRUNING.keepGoodHosxpFiles} ไฟล์ล่าสุด</dd>
          <dt>ไม่ลบไฟล์อายุน้อยกว่า</dt><dd>{PRUNING.minAgeDays} วัน</dd>
          <dt>ลบได้มากสุดต่อรอบ</dt><dd>{PRUNING.maxPerRunPercent}% ของพื้นที่ที่ใช้</dd>
        </dl>
        <p className="muted small">การลบทำบน Backup VM เอง ค่าเหล่านี้เปลี่ยนได้ผ่านคำขอที่โรงพยาบาลอนุมัติเท่านั้น</p>
      </div>
      <StorageCard view={view} />
      <div className="card table-wrap">
        <h2>ไฟล์ที่ระบบลบแล้ว</h2>
        {view.state === "unavailable" ? (
          <p className="muted">รอข้อมูล: จะแสดงเมื่อ GDCC ส่งรายงานเข้ามา</p>
        ) : view.pruned.length === 0 ? (
          <p className="muted">ยังไม่มีการลบตามพื้นที่{view.state !== "fresh" && " (ข้อมูลเก่า)"}</p>
        ) : (
          <table>
            <thead><tr><th>เวลา</th><th>ไฟล์</th></tr></thead>
            <tbody>
              {view.pruned.map((p) => (
                <tr key={`${p.file}-${p.at.toISOString()}`}><td>{formatBangkok(p.at)}</td><td><code>{p.file}</code></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

async function Replicas() {
  const services = getServices();
  const now = new Date();
  const replicas = await Promise.all(
    services.replicas.map(async (target) => ({
      source: target.source,
      subject: target.subject,
      view: replicaView(target.configured ? await target.store.latest() : null, target.configured, now),
    })),
  );
  const replicaModuleOn = isModuleEnabled("db-replica", await services.modules.settings());
  return (
    <>
      {replicas.length === 0 && (
        <div className="card">
          <h2>ฐานสำเนาที่ GDCC</h2>
          <p className="state-warn">ยังไม่ได้ตั้งค่าการตรวจ replica จึงยังไม่ทราบสถานะ</p>
        </div>
      )}
      {replicas.map(({ source, subject, view }) => (
        <div key={source} className="card" aria-labelledby={`${source}-heading`}>
          <h2 id={`${source}-heading`}>Replica {subject} ที่ GDCC</h2>
          <p>
            สถานะ: <strong className={REPLICA[view.state].className}>{REPLICA[view.state].text}</strong>
            {view.check && (
              <span className="muted">
                {" "}· ตรวจล่าสุด {formatBangkok(view.check.checkedAt)}
                {view.check.lagSeconds !== null && ` · ล่าช้า ${view.check.lagSeconds} วินาที (เกณฑ์ ${MAX_HEALTHY_LAG_SECONDS})`}
              </span>
            )}
          </p>
          {view.check?.binlog && (
            <p>
              binlog ทำถึง <code>{view.check.binlog.execFile}</code> ตำแหน่ง {view.check.binlog.execPos.toLocaleString("en-US")} · ดึงมาถึง{" "}
              <code>{view.check.binlog.readFile}</code> ตำแหน่ง {view.check.binlog.readPos.toLocaleString("en-US")}
              {view.check.binlogAt && view.check.binlogAt.getTime() !== view.check.checkedAt.getTime() && (
                <span className="state-warn"> (ค่าล่าสุดที่รู้ เมื่อ {formatBangkok(view.check.binlogAt)})</span>
              )}
            </p>
          )}
          {view.reason && <p className="muted">{view.reason}</p>}
        </div>
      ))}
      <div className="notice">
        <b>ฐานสำเนาไม่ใช่ backup</b>
        replica ช่วยลดข้อมูลที่สูญหาย แต่คัดลอกการลบหรือความเสียหายไปด้วยทันที จึงไม่ใช้แทน backup และไม่สลับระบบอัตโนมัติ
        {replicaModuleOn && (
          <>
            {" "}รายละเอียดเทียบ master กับ replica ดูได้ที่ <Link href="/replica">โมดูล MariaDB Replica</Link>
          </>
        )}
      </div>
    </>
  );
}
