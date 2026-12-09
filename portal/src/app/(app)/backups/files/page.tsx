import { StatGrid } from "@/components/Board";
import { figure, issues, triageTone, unknownStat } from "@/lib/ui/stat";
import { gdccFilesTriage, TRIAGE_LABELS } from "@/lib/ui/triage";
import Link from "next/link";
import { MenuDismiss } from "@/components/MenuDismiss";
import { can } from "@/lib/auth/authorize";
import { readFilesStatus, readNasStatus } from "@/lib/backup-files/exchange";
import { evaluateNasStatus, NAS_STALE_HOURS, type NasView } from "@/lib/backup-files/nas";
import { DELETION_HOLD_HOURS, type BackupFileRequest, type RequestStatus } from "@/lib/backup-files/service";
import { downloadCommands, EXPAND_AT_PERCENT, evaluateFilesStatus, manualUploadCommands, parseSort, sortFiles, STATUS_STALE_MINUTES, type FilesState, type FilesView, type SortKey, type VolumeLevel } from "@/lib/backup-files/status";
import { formatBangkok } from "@/lib/format";
import { getServices } from "@/lib/server/context";
import { ModuleHeader } from "@/components/ModuleHeader";
import { getModule } from "@/lib/modules/registry";
import { requireModulePage, type requirePageSession } from "@/lib/server/session";
import { BACKUP_TABS } from "../tabs";
import { approveDestroyAction, cancelDestroyAction, proposeDestroyAction, rejectDestroyAction } from "./actions";

const STATE: Record<FilesState | "not_configured", { text: string; className: string }> = {
  fresh: { text: "ข้อมูลเป็นปัจจุบัน", className: "state-ok" },
  stale: { text: "ข้อมูลไม่เป็นปัจจุบัน", className: "state-bad" },
  unavailable: { text: "ไม่มีข้อมูลจาก GDCC", className: "state-bad" },
  not_configured: { text: "ยังไม่ได้ตั้งค่า", className: "state-warn" },
};

const VOLUME: Record<VolumeLevel, { text: string; className: string }> = {
  ok: { text: "พื้นที่พอ", className: "state-ok" },
  expand: { text: `เกิน ${EXPAND_AT_PERCENT}% ขอพื้นที่เพิ่มจาก GDCC ได้`, className: "state-warn" },
  pruning: { text: "เกินเกณฑ์ ระบบจะลบไฟล์เก่าสุดอัตโนมัติ", className: "state-bad" },
};

const REQUEST: Record<RequestStatus, { text: string; className: string }> = {
  PROPOSED: { text: "รออนุมัติ", className: "state-warn" },
  APPROVED: { text: "อนุมัติแล้ว อยู่ในช่วงพักรอ", className: "state-warn" },
  REJECTED: { text: "ไม่อนุมัติ", className: "muted" },
  CANCELLED: { text: "ยกเลิก", className: "muted" },
  SENT: { text: "ส่งให้ GDCC แล้ว รอผล", className: "state-warn" },
  DESTROYED: { text: "ทำลายแล้ว", className: "state-ok" },
  FAILED: { text: "GDCC ไม่ดำเนินการ", className: "state-bad" },
};

const OUTCOME: Record<string, string> = {
  protected: "เป็นไฟล์ล่าสุดที่ต้องเก็บไว้",
  size_mismatch: "ขนาดไฟล์ไม่ตรงกับที่อนุมัติ",
  not_found: "ไม่พบไฟล์บน GDCC",
  rejected: "คำขอไม่ถูกต้อง",
  file_gone: "ไฟล์ถูกลบอัตโนมัติไปก่อนเพราะพื้นที่เต็ม",
};

const SORT_LABEL: Record<SortKey, string> = { date: "วันที่ backup", name: "ชื่อไฟล์", size: "ขนาดไฟล์" };

function ZipIcon() {
  return (
    <svg className="file-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="2" width="18" height="20" rx="3" />
      <path d="M12 4v2m0 2v2m0 2v2" />
      <rect x="10" y="14" width="4" height="4" rx="1" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg className="folder-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
    </svg>
  );
}

function ManualUpload({ target, intro }: { target: string; intro: string }) {
  const commands = manualUploadCommands(target);
  if (!commands) return null;
  return (
    <div className="manual-upload">
      <p className="menu-action-neutral">อัปโหลดเองจากเครื่อง HOSxP</p>
      <p className="muted">{intro} รันบนเครื่อง HOSxP (Portal ไม่ได้สั่งให้):</p>
      <pre><code>{commands.start}</code></pre>
      <p className="muted">ดูผล:</p>
      <pre><code>{commands.log}</code></pre>
      <p className="muted">ไฟล์จะขึ้นในตารางนี้หลัง GDCC ตรวจ checksum (ภายในราว 15 นาทีหลังส่งเสร็จ)</p>
    </div>
  );
}

function Download({ file, destination }: { file: string; destination: string | undefined }) {
  const lines = downloadCommands(file, destination);
  if (!lines) return null;
  return (
    <div className="manual-upload">
      <p className="menu-action-neutral">ดาวน์โหลดไฟล์นี้จาก GDCC</p>
      <p className="muted">
        วางใน PowerShell บนเครื่องที่จะเก็บไฟล์ ใช้ key ของ hosxp-restore (อ่านได้อย่างเดียว) ไฟล์วิ่งตรงจาก GDCC ไม่ผ่าน Portal ถ้าหลุด รันบรรทัดที่ 2 ซ้ำจะต่อจากเดิม:
      </p>
      <pre><code>{lines.join("\n")}</code></pre>
      <p className="muted">ใช้ NAS ในโรงพยาบาลก่อนถ้ามีชุดเดียวกัน เร็วกว่ามาก ควรดาวน์โหลดนอกช่วง 22:00–06:00</p>
    </div>
  );
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
const thaiDay = (date: string) =>
  new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", day: "numeric", month: "short", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));

type Params = { error?: string; notice?: string; where?: string; sort?: string; dir?: string };

export default async function BackupFilesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await requireModulePage("cloud-backup");
  const params = await searchParams;
  const { error, notice } = params;
  const where = params.where === "nas" ? "nas" : "gdcc";
  const { config, backupFiles } = getServices();
  const now = new Date();
  const configured = Boolean(config.gdccFiles);
  const view = evaluateFilesStatus(config.gdccFiles ? await readFilesStatus(config.gdccFiles.statusPath) : null, now);
  const nas = evaluateNasStatus(config.gdccFiles ? await readNasStatus(config.gdccFiles.statusPath) : null, now);
  const requests = await backupFiles.list(session.user);
  const csrf = <input type="hidden" name="csrf" value={session.csrfToken} />;
  const filesTriage = gdccFilesTriage({ configured, ...view });
  const missingDays = view.days.filter((d) => d.state === "missing").length;

  return (
    <>
      <ModuleHeader name={getModule("cloud-backup").name} tabs={BACKUP_TABS} current="files" basePath="/backups" asOf={now} />
      <StatGrid
        stats={[
          { label: "ไฟล์ HOSxP ที่ GDCC", stat: { ...unknownStat(filesTriage.text), ...(filesTriage.level === "unknown" ? {} : { value: TRIAGE_LABELS[filesTriage.level], tone: triageTone(filesTriage.level), fraction: filesTriage.level === "ok" ? 1 : 0.15 }), note: filesTriage.text } },
          { label: "ไฟล์บน GDCC", stat: figure({ value: String(view.files.length), note: view.files[0] ? `ล่าสุด ${view.files[0].backupDate}` : "ไม่พบไฟล์", unknown: view.state !== "fresh" }) },
          { label: "วันที่ขาดไฟล์", stat: issues({ count: missingDays, note: missingDays ? "ต้องตามหาหรืออัปโหลดเอง" : "มีไฟล์ครบทุกวัน", tone: "bad", unknown: view.state !== "fresh" }) },
          {
            label: "พื้นที่ GDCC",
            stat:
              view.volume && view.state === "fresh"
                ? { value: `${view.volume.usedPercent}%`, note: view.volume.level === "ok" ? "พื้นที่เพียงพอ" : view.volume.level === "expand" ? "ใกล้เต็ม ควรขอเพิ่มพื้นที่" : "กำลังลบไฟล์เก่าเพื่อคืนพื้นที่", tone: view.volume.level === "ok" ? "ok" : view.volume.level === "expand" ? "warn" : "bad", fraction: view.volume.usedPercent / 100 }
                : unknownStat("ไม่มีรายงานพื้นที่ที่เป็นปัจจุบัน"),
          },
        ]}
      />
      <h2>ไฟล์ backup HOSxP</h2>
      <p className="lead">
        ไฟล์ ZIP รายวันของ HOSxP บน GDCC และ NAS ในโรงพยาบาล Portal เห็นเฉพาะชื่อไฟล์ ขนาด และผลตรวจ ไม่มีปุ่มลบทันทีหรือกู้คืน
        การทำลายไฟล์บน GDCC ก่อนเวลาต้องมีผู้เสนอ ผู้อนุมัติอีกคน และช่วงพักรอ {DELETION_HOLD_HOURS} ชั่วโมงที่ยกเลิกได้
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="state-ok" role="status">{notice}</p>}
      <MenuDismiss selector="details.kebab, details.day-upload" />

      <nav className="tabs" aria-label="ที่เก็บไฟล์">
        <Link href="/backups/files" aria-current={where === "gdcc" ? "page" : undefined}>GDCC</Link>
        <Link href="/backups/files?where=nas" aria-current={where === "nas" ? "page" : undefined}>NAS ในโรงพยาบาล</Link>
      </nav>

      {where === "gdcc" ? (
        <GdccFiles view={view} configured={configured} requests={requests} params={params} session={session} csrf={csrf} enabled={backupFiles.enabled} restoreDestination={config.gdccFiles?.restoreDestination} />
      ) : (
        <NasSection nas={nas} />
      )}
    </>
  );
}

function GdccFiles({
  view,
  configured,
  requests,
  params,
  session,
  csrf,
  enabled,
  restoreDestination,
}: {
  restoreDestination: string | undefined;
  view: FilesView;
  configured: boolean;
  requests: BackupFileRequest[];
  params: Params;
  session: Awaited<ReturnType<typeof requirePageSession>>;
  csrf: React.ReactNode;
  enabled: boolean;
}) {
  const state = STATE[configured ? view.state : "not_configured"];
  const open = new Map(requests.filter((r) => ["PROPOSED", "APPROVED", "SENT"].includes(r.status)).map((r) => [r.fileName, r]));
  const canPropose = enabled && view.state === "fresh" && can(session.user, "backup.record");
  const isAdmin = can(session.user, "config.manage");
  const missing = view.days.filter((d) => d.state === "missing").length;
  const sort = parseSort(params);
  const files = sortFiles(view.files, sort.key, sort.dir);
  const sortLink = (key: SortKey) => {
    const dir = sort.key === key && sort.dir === "desc" ? "asc" : "desc";
    return `/backups/files?sort=${key}&dir=${dir}`;
  };
  const sortHeader = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <Link href={sortLink(key)} className="sort-link">{label}{sort.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</Link>
    </th>
  );
  const cannotPropose = !enabled
    ? "คำขอทำลายไฟล์ยังไม่เปิดใช้"
    : view.state !== "fresh"
      ? "ข้อมูลจาก GDCC ไม่เป็นปัจจุบัน ยังยื่นคำขอไม่ได้"
      : "ไม่มีสิทธิ์ยื่นคำขอ";

  return (
    <>
      {view.state === "stale" && <p className="card state-bad">ข้อมูลข้างล่างเป็นของรอบที่แล้ว อาจไม่ตรงกับไฟล์ที่มีอยู่จริง และยื่นคำขอใหม่ไม่ได้จนกว่าข้อมูลจะกลับมา</p>}
      {!configured && <p className="card state-warn">ยังไม่ได้ตั้งค่า: ตั้ง GDCC_FILES_STATUS_PATH ใน .env ของ Portal และเปิด timer sync ตาม runbook</p>}

      <section className="card browser" aria-labelledby="gdcc-files-heading">
        <header className="browser-bar">
          <div className="crumbs">
            <FolderIcon />
            <span>GDCC</span>
            <span aria-hidden="true">›</span>
            <h2 id="gdcc-files-heading">HOSXP-BACKUP</h2>
          </div>
          <div className="chips">
            <span className="chip"><ZipIcon /> {view.files.length} ไฟล์</span>
            <span className={`chip ${state.className}`}>{state.text}</span>
          </div>
        </header>
        <p className="browser-meta muted">
          เรียงตาม {SORT_LABEL[sort.key]} {sort.dir === "desc" ? "จากมากไปน้อย" : "จากน้อยไปมาก"}
          {view.generatedAt && <> · รายงานล่าสุด {formatBangkok(view.generatedAt)} (เกณฑ์ {STATUS_STALE_MINUTES} นาที)</>}
          {view.inboxPending > 0 && <> · กำลังรับไฟล์ใหม่ {view.inboxPending} รายการ</>}
        </p>
        <div className="table-wrap">
          <table className="files">
            <thead>
              <tr>
                <th className="icon-col">#</th>
                {sortHeader("name", "ชื่อไฟล์")}
                {sortHeader("date", "วันที่ backup")}
                <th>ถึง GDCC</th>
                {sortHeader("size", "ขนาดไฟล์")}
                <th>checksum</th>
                <th>สถานะ</th>
                <th className="manage-col">จัดการไฟล์</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => {
                const pending = open.get(f.name);
                return (
                  <tr key={f.name}>
                    <td className="icon-col"><ZipIcon /></td>
                    <td className="name-col">{f.name}</td>
                    <td>{thaiDay(f.backupDate)}</td>
                    <td>{formatBangkok(f.modifiedAt)}</td>
                    <td className={f.small ? "state-bad" : undefined}>{gb(f.sizeBytes)}{f.small && <div>เล็กผิดปกติ</div>}</td>
                    <td className={f.checksum === "verified" ? "state-ok" : "state-warn"}>{f.checksum === "verified" ? "ตรง" : "ไม่มี checksum"}</td>
                    <td>
                      {f.protected ? (
                        <span className="pill">ไฟล์ล่าสุด เก็บไว้เสมอ</span>
                      ) : pending ? (
                        <span className={`pill ${REQUEST[pending.status].className}`}>{REQUEST[pending.status].text}</span>
                      ) : (
                        <span className="muted">-</span>
                      )}
                    </td>
                    <td className="manage-col">
                      <details className="kebab">
                        <summary aria-label={`จัดการไฟล์ ${f.name}`}>
                          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
                        </summary>
                        <div className="menu">
                          <p className="menu-title">{f.name}</p>
                          <p className="muted">{gb(f.sizeBytes)} · ถึง GDCC {formatBangkok(f.modifiedAt)}</p>
                          {f.protected ? (
                            <p>ไฟล์ล่าสุด {view.keepMin} ไฟล์ต้องเก็บไว้เสมอ ขอทำลายไม่ได้</p>
                          ) : pending ? (
                            <p>มีคำขออยู่แล้ว: <strong>{REQUEST[pending.status].text}</strong> <a href="#requests">ดูคำขอ</a></p>
                          ) : canPropose ? (
                            <form className="stack" action={proposeDestroyAction}>
                              <p className="menu-action">ขอทำลายไฟล์นี้</p>
                              {csrf}
                              <input type="hidden" name="fileName" value={f.name} />
                              <label>เหตุผล<textarea name="reason" rows={2} required minLength={10} maxLength={500} /></label>
                              <label>
                                <input type="checkbox" name="confirm" required /> เข้าใจว่าเมื่อได้รับอนุมัติและพ้นช่วงพักรอ {DELETION_HOLD_HOURS} ชม. ไฟล์นี้จะถูกทำลายถาวรและกู้คืนไม่ได้
                              </label>
                              <button type="submit">ส่งคำขอทำลาย</button>
                            </form>
                          ) : (
                            <p className="muted">{cannotPropose}</p>
                          )}
                          {isAdmin && <Download file={f.name} destination={restoreDestination} />}
                          <ManualUpload target={f.name} intro="ส่งไฟล์นี้ขึ้น GDCC ใหม่ เช่นเมื่อไฟล์บน GDCC เล็กผิดปกติ" />
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
              {files.length === 0 && (
                <tr><td colSpan={8} className={view.state === "fresh" ? "state-bad" : "muted"}>{view.state === "fresh" ? "ไม่มีไฟล์ backup บน GDCC" : "ไม่มีข้อมูล"}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {view.volume && (
          <footer className="storage">
            <div>
              <strong>พื้นที่จัดเก็บข้อมูล</strong>
              <div className="meter" role="img" aria-label={`ใช้พื้นที่ ${view.volume.usedPercent}%`}>
                <span className={`meter-fill ${view.volume.level}`} style={{ width: `${Math.min(view.volume.usedPercent, 100)}%` }} />
                <span className="meter-mark" style={{ left: `${EXPAND_AT_PERCENT}%` }} title={`${EXPAND_AT_PERCENT}%`} />
                <span className="meter-mark" style={{ left: `${view.volume.maxUsePercent}%` }} title={`${view.volume.maxUsePercent}%`} />
              </div>
              <span>{gb(view.volume.usedBytes)} จาก {gb(view.volume.totalBytes)} ({view.volume.usedPercent}%)</span>
            </div>
            <p>
              <span className={VOLUME[view.volume.level].className}>{VOLUME[view.volume.level].text}</span>
              <br />
              <span className="muted">ใช้ดิสก์ร่วมกับ replica HOSxP เกิน {view.volume.maxUsePercent}% ระบบลบไฟล์เก่าสุดเอง โดยเก็บไฟล์ล่าสุด {view.keepMin} ไฟล์ไว้เสมอ</span>
            </p>
          </footer>
        )}
      </section>

      {view.days.length > 0 && (
        <div className="card" aria-labelledby="days-heading">
          <h2 id="days-heading">ไฟล์รายวันบน GDCC</h2>
          <p className={missing ? "state-bad" : "muted"}>
            {missing ? `ขาด ${missing} วัน ในช่วงที่ยังเก็บไฟล์อยู่` : "ครบทุกวันในช่วงที่ยังเก็บไฟล์อยู่"}
          </p>
          <ul className="days">
            {view.days.map((d) => (
              <li key={d.date} className={`day ${d.state}`}>
                <span>{thaiDay(d.date)}</span>
                <strong>{d.state === "present" ? "มีไฟล์" : d.state === "pending" ? "รอไฟล์วันนี้" : "ไม่มีไฟล์"}</strong>
                {d.state === "missing" && (
                  <details className="day-upload">
                    <summary>อัปโหลดเอง</summary>
                    <div className="menu">
                      <ManualUpload target={d.date} intro={`ส่งไฟล์ backup ของวัน${thaiDay(d.date)} ที่ยังอยู่บน NAS`} />
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card table-wrap" id="requests">
        <h2>คำขอจัดการไฟล์</h2>
        <table>
          <thead>
            <tr><th>ไฟล์</th><th>สถานะ</th><th>ผู้เสนอ / เหตุผล</th><th>ผู้พิจารณา</th><th></th></tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <RequestRow key={r.id} request={r} userId={session.user.id} isAdmin={isAdmin} csrf={csrf} />
            ))}
            {requests.length === 0 && <tr><td colSpan={5} className="muted">ยังไม่มีคำขอ</td></tr>}
          </tbody>
        </table>
      </div>

      {(view.pruned.length > 0 || view.corrupt.length > 0) && (
        <div className="card">
          <h2>เหตุการณ์จาก GDCC</h2>
          <ul>
            {view.pruned.slice(0, 10).map((p) => (
              <li key={`p-${p.file}-${p.at.toISOString()}`}>{formatBangkok(p.at)} ลบอัตโนมัติเพราะพื้นที่เกินเกณฑ์: <code>{p.file}</code></li>
            ))}
            {view.corrupt.slice(0, 10).map((c) => (
              <li key={`c-${c.file}-${c.at.toISOString()}`} className="state-bad">{formatBangkok(c.at)} checksum ไม่ตรง ไฟล์ถูกทิ้ง รอส่งใหม่: <code>{c.file}</code></li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

const NAS_STATE: Record<NasView["state"], { text: string; className: string }> = {
  fresh: { text: "รอบล่าสุดทำงานปกติ", className: "state-ok" },
  failed: { text: "รอบล่าสุดล้มเหลว", className: "state-bad" },
  stale: { text: "ไม่ได้รับรายงาน", className: "state-bad" },
  unavailable: { text: "ไม่มีข้อมูลจาก NAS", className: "state-bad" },
};

function NasSection({ nas }: { nas: NasView }) {
  const state = NAS_STATE[nas.state];
  const missing = nas.days.filter((d) => d.state === "missing").length;
  return (
    <>
      <div className="card" aria-labelledby="nas-heading">
        <h2 id="nas-heading">การเก็บไฟล์บน NAS</h2>
        <p>
          สถานะ: <strong className={state.className}>{state.text}</strong>
          {nas.generatedAt && <span className="muted"> · รายงานล่าสุด {formatBangkok(nas.generatedAt)} (เกณฑ์ {NAS_STALE_HOURS} ชม.)</span>}
        </p>
        {nas.error && <p className="card state-bad">{nas.error}</p>}
        {nas.state === "stale" && <p className="card state-bad">ไม่ได้รับรายงานจาก NAS เกิน {NAS_STALE_HOURS} ชั่วโมง ข้อมูลข้างล่างเป็นของรอบที่แล้ว ตรวจ scheduled task บน NAS และการส่งของเครื่อง HOSxP</p>}
        {nas.state === "unavailable" && <p className="muted">ยังไม่มีไฟล์สถานะจาก NAS (เครื่อง HOSxP ส่งมากับรอบ upload ไป GDCC)</p>}
        {nas.generatedAt && (
          <>
            <p>
              เก็บชุดล่าสุด <strong>{nas.keepCount}</strong> ชุด · มีครบ <strong className={nas.belowKeep ? "state-warn" : undefined}>{nas.completeSets}</strong> ชุด
              {nas.belowKeep && <span className="muted"> (น้อยกว่าที่กำหนด ระบบจะยังไม่ลบไฟล์ใด)</span>}
            </p>
            {nas.volume && (
              <>
                <div className="meter" role="img" aria-label={`NAS ใช้พื้นที่ ${nas.volume.usedPercent}%`}>
                  <span className={`meter-fill ${nas.volume.usedPercent > 90 ? "pruning" : nas.volume.usedPercent > 80 ? "expand" : "ok"}`} style={{ width: `${Math.min(nas.volume.usedPercent, 100)}%` }} />
                </div>
                <p>ใช้ {nas.volume.usedPercent}% · ว่าง {gb(nas.volume.freeBytes)} จาก {gb(nas.volume.totalBytes)}</p>
              </>
            )}
            {!nas.volume && <p className="state-warn">อ่านพื้นที่ว่างบน NAS ไม่ได้ในรอบล่าสุด</p>}
            {nas.dryRun && <p className="state-warn">NAS อยู่ในช่วงทดลอง: รายการที่ลบเป็นแค่ไฟล์ที่จะลบ ยังไม่ได้ลบจริง</p>}
            {nas.days.length > 0 && (
              <>
                <p className={missing ? "state-bad" : "muted"}>{missing ? `ขาด ${missing} วัน ในช่วงที่เก็บอยู่` : "ครบทุกวันในช่วงที่เก็บอยู่"}</p>
                <ul className="days">
                  {nas.days.map((d) => (
                    <li key={d.date} className={`day ${d.state}`}>
                      <span>{thaiDay(d.date)}</span>
                      <strong>{d.state === "present" ? "มีชุดครบ" : "ไม่มีชุดครบ"}</strong>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
      {nas.sets.length > 0 && (
        <section className="card browser" aria-labelledby="nas-files-heading">
          <header className="browser-bar">
            <div className="crumbs">
              <FolderIcon />
              <span>NAS</span>
              <span aria-hidden="true">›</span>
              <h2 id="nas-files-heading">ชุดที่เก็บบน NAS</h2>
            </div>
            <div className="chips"><span className="chip"><ZipIcon /> {nas.sets.length} ไฟล์</span></div>
          </header>
          <div className="table-wrap">
            <table className="files">
              <thead><tr><th className="icon-col">#</th><th>ชื่อไฟล์</th><th>วันที่ backup</th><th>ขนาดไฟล์</th></tr></thead>
              <tbody>
                {nas.sets.map((set) => (
                  <tr key={set.date + set.zipName}><td className="icon-col"><ZipIcon /></td><td className="name-col">{set.zipName}</td><td>{thaiDay(set.date)}</td><td>{gb(set.zipBytes)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {nas.deletedFiles.length > 0 && (
            <p className="muted browser-meta">
              {nas.dryRun ? `รอบทดลอง (ยังไม่ลบจริง) จะลบ ${nas.deletedFiles.length} ไฟล์: ` : `รอบล่าสุดลบไฟล์เก่า ${nas.deletedFiles.length} ไฟล์: `}{nas.deletedFiles.slice(0, 10).map((f) => <code key={f}>{f}</code>).reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " ", el] : [el]), [])}
            </p>
          )}
        </section>
      )}
    </>
  );
}

function RequestRow({ request: r, userId, isAdmin, csrf }: { request: BackupFileRequest; userId: string; isAdmin: boolean; csrf: React.ReactNode }) {
  const canDecide = isAdmin && r.status === "PROPOSED" && r.proposedById !== userId;
  const canCancel = (r.status === "PROPOSED" || r.status === "APPROVED") && (isAdmin || r.proposedById === userId);
  return (
    <tr>
      <td><code>{r.fileName}</code><div className="muted">{gb(r.sizeBytes)}</div></td>
      <td className={REQUEST[r.status].className}>
        {REQUEST[r.status].text}
        {r.status === "APPROVED" && r.holdUntil && <div className="muted">ส่งให้ GDCC หลัง {formatBangkok(r.holdUntil)}</div>}
        {r.outcome && OUTCOME[r.outcome] && <div className="muted">{OUTCOME[r.outcome]}</div>}
        {r.completedAt && <div className="muted">{formatBangkok(r.completedAt)}</div>}
      </td>
      <td>{r.proposedByLabel} · {formatBangkok(r.proposedAt)}<div className="muted">{r.reason}</div></td>
      <td>{r.decidedByLabel ? <>{r.decidedByLabel} · {formatBangkok(r.decidedAt)}{r.decisionNote && <div className="muted">{r.decisionNote}</div>}</> : "-"}</td>
      <td>
        {canDecide && (
          <details>
            <summary>พิจารณา</summary>
            <form className="stack">
              {csrf}
              <input type="hidden" name="id" value={r.id} />
              <label>หมายเหตุ<input name="note" maxLength={500} /></label>
              <label><input type="checkbox" name="confirm" required /> ตรวจชื่อไฟล์และเหตุผลแล้ว</label>
              <button type="submit" formAction={approveDestroyAction}>อนุมัติ (พักรอ {DELETION_HOLD_HOURS} ชม.)</button>
              <button type="submit" className="secondary" formAction={rejectDestroyAction}>ไม่อนุมัติ</button>
            </form>
          </details>
        )}
        {canCancel && (
          <details>
            <summary>ยกเลิกคำขอ</summary>
            <form className="stack" action={cancelDestroyAction}>
              {csrf}
              <input type="hidden" name="id" value={r.id} />
              <label>หมายเหตุ<input name="note" maxLength={500} /></label>
              <label><input type="checkbox" name="confirm" required /> ยกเลิก ไฟล์ยังเก็บไว้</label>
              <button type="submit" className="secondary">ยกเลิกคำขอ</button>
            </form>
          </details>
        )}
      </td>
    </tr>
  );
}
