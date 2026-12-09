import Link from "next/link";
import { StatGrid } from "@/components/Board";
import { LayoutPicker } from "@/components/LayoutPicker";
import { ModuleHeader } from "@/components/ModuleHeader";
import { TileBoard } from "@/components/TileBoard";
import { overviewStats } from "@/lib/ui/stat";
import { formatBangkok } from "@/lib/format";
import { SLA_LABELS } from "@/lib/incidents/labels";
import { slaState } from "@/lib/incidents/sla";
import { STATUS_LABELS } from "@/lib/incidents/service";
import { can } from "@/lib/auth/authorize";
import { visibleModules } from "@/lib/modules/registry";
import { requirePageSession } from "@/lib/server/session";
import { loadModuleHealth } from "@/lib/ui/module-health";
import { readLayout } from "@/lib/ui/layout-pref.server";
import { sortBoard, type Triage } from "@/lib/ui/triage";

export default async function OverviewPage() {
  const session = await requirePageSession("incident.read");
  const now = new Date();
  const {
    modules, notifier, portSnap, wafSummary, duoStatus, openExposures, sources, failures, backupStatus, replicaTriage,
    gdccFiles, gdccTriage, backupProblems, unverified, summary, attention, unhealthy, triageFor, notifications,
  } = await loadModuleHealth(session, now);
  const shown = visibleModules(session.user.role, await modules.settings()).filter((m) => can(session.user, m.routePermission));
  const board: { href: string; name: string; triage: Triage; group?: string }[] = [
    ...shown.flatMap((m) => {
      const triage = triageFor[m.id];
      const tiles: { href: string; name: string; triage: Triage; group?: string }[] = triage ? [{ href: m.href, name: m.name, triage }] : [];
      // The replica checks belong to the Backup module (its worker cycle and page tab).
      if (m.id === "cloud-backup")
        tiles.push({ href: "/backups/files", name: "HOSxP Backup >> GDCC", triage: gdccTriage, group: "gdcc" }, { href: "/backups?tab=replica", name: "HOSxP Replicate >> GDCC", triage: replicaTriage, group: "gdcc" });
      return tiles;
    }),
    {
      href: can(session.user, "config.manage") ? "/settings/notifications" : "/incidents",
      name: "การแจ้งเตือน",
      triage: notifications,
    },
  ];
  const sorted = sortBoard(board);

  return (
    <>
      <ModuleHeader
        name="ภาพรวม"
        crumb="หน้าแรก"
        asOf={now}
        actions={<LayoutPicker current={await readLayout()} />}
        lead="เรียงจากเรื่องที่ต้องดำเนินการก่อน ด้านที่ไม่ทราบสถานะแสดงเป็นลายเส้น เพราะข้อมูลขาดหายไม่ได้แปลว่าปกติ ลากไทล์เพื่อจัดลำดับเองได้"
      />
      <StatGrid stats={overviewStats(sorted.map((t) => t.triage.level))} />
      <TileBoard tiles={sorted.map(({ href, name, triage }) => ({ href, name, triage }))} />

      <div className="split">
        <div className="card table-wrap">
          <h2>ต้องดำเนินการ (SLA ใกล้ครบหรือเกิน)</h2>
          <table>
            <tbody>
              {attention.map((i) => {
                const sla = SLA_LABELS[slaState(i, now)];
                return (
                  <tr key={i.id}>
                    <td><Link href={`/incidents/${i.id}`}>{i.number}</Link></td>
                    <td><span className={`badge ${i.severity}`}>{i.severity}</span></td>
                    <td>{STATUS_LABELS[i.status]}</td>
                    <td className={sla.className}>{sla.text} ({formatBangkok(i.acknowledgeDue)})</td>
                  </tr>
                );
              })}
              {attention.length === 0 && (
                <tr><td className="muted">ไม่มี incident ที่ใกล้ครบหรือเกิน SLA</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Incident ที่ยังไม่ปิด</h2>
          <ul className="counts">
            {(["P1", "P2", "P3", "P4"] as const).map((s) => (
              <li key={s}>
                <span className={`badge ${s}`}>{s}</span> <strong>{summary.open[s]}</strong>
              </li>
            ))}
          </ul>
          <p className="muted">
            เดือนนี้เปิดใหม่ {Object.values(summary.openedThisPeriod).reduce((a, b) => a + b, 0)} ปิดแล้ว {summary.closedThisPeriod} รับทราบทัน SLA{" "}
            {summary.acknowledgedOnTimeRate === null ? "-" : `${Math.round(summary.acknowledgedOnTimeRate * 100)}%`}
          </p>
        </div>
      </div>

      <h2 className="section-title">รายละเอียดแต่ละด้าน</h2>
      <div className="split">
        <div className="card">
          <h2>แหล่ง Log</h2>
          <p className={sources.connector.status === "fresh" ? "state-ok" : "state-bad"}>{sources.connector.reason}</p>
          {sources.sources.length === 0 ? (
            <p className="state-warn">ยังไม่ได้ลงทะเบียนแหล่ง Log จึงยังไม่ทราบสถานะ</p>
          ) : unhealthy.length === 0 ? (
            <p className="state-ok">ทุกแหล่งส่งข้อมูลตามเกณฑ์</p>
          ) : (
            <ul>
              {unhealthy.map((s) => (
                <li key={s.name} className={s.status === "stale" ? "state-bad" : "state-warn"}>
                  {s.name}: {s.reason}
                </li>
              ))}
            </ul>
          )}
          <Link href="/sources">ดูทั้งหมด</Link>
        </div>

        <div className="card">
          <h2>Backup</h2>
          {backupStatus.length === 0 ? (
            <p className="state-warn">ยังไม่มีงาน backup ที่ติดตาม</p>
          ) : backupProblems.length === 0 ? (
            <p className="state-ok">ทุกงานสำรองตามรอบ</p>
          ) : (
            <ul>
              {backupProblems.map((b) => (
                <li key={b.job.id} className="state-bad">
                  {b.job.name}: {b.health === "unknown" ? "ไม่มีข้อมูล" : b.health === "failing" ? `ล้มเหลว ${b.consecutiveFailures} ครั้งติดกัน` : b.health === "stale" ? "ขาดรอบ" : "ไม่ได้เข้ารหัส"}
                </li>
              ))}
            </ul>
          )}
          {unverified > 0 && <p className="state-warn">ยังไม่ยืนยันการกู้คืน {unverified} งาน</p>}
          <p className={gdccTriage.level === "ok" ? "state-ok" : gdccTriage.level === "act" ? "state-bad" : "state-warn"}>
            ไฟล์ HOSxP ที่ GDCC: {gdccTriage.text}
            {gdccFiles.generatedAt && <span className="muted"> (รายงานเมื่อ {formatBangkok(gdccFiles.generatedAt)})</span>}
          </p>
          <Link href="/backups">ดูทั้งหมด</Link>
        </div>

        <div className="card">
          <h2>โมดูลอื่น</h2>
          <ul>
            <li className={portSnap.scan.status === "fresh" && openExposures.length === 0 ? "state-ok" : "state-bad"}>
              <Link href="/port-monitor">พอร์ต</Link>: {portSnap.scan.reason}
              {openExposures.length > 0 && ` · เปิดโดยไม่ได้รับอนุมัติ ${openExposures.length} รายการ`}
            </li>
            <li className={wafSummary.status === "fresh" ? "state-ok" : "state-warn"}>
              <Link href="/web-application-firewall">WAF (sampled)</Link>: {wafSummary.reason}
            </li>
            <li className={duoStatus.state === "current" ? "state-ok" : "state-bad"}>
              <Link href="/duo">Duo (ตรวจด้วยมือ)</Link>:{" "}
              {duoStatus.last ? `ตรวจล่าสุด ${formatBangkok(duoStatus.last.checkedAt)}` : "ยังไม่เคยตรวจ"}
              {duoStatus.state === "overdue" && " · เลยกำหนด"}
            </li>
          </ul>
        </div>

        <div className="card">
          <h2>การแจ้งเตือน</h2>
          {notifier.channelsConfigured.length === 0 ? (
            <p className="state-bad">ยังไม่ได้ตั้งค่าช่องทางแจ้งเตือน</p>
          ) : failures.length > 0 ? (
            <p className="state-bad">
              ส่งไม่สำเร็จ {failures.length} รายการ <Link href="/incidents">ดูรายละเอียด</Link>
            </p>
          ) : (
            <p className="state-ok">ช่องทาง {notifier.channelsConfigured.join(", ")} ปกติ</p>
          )}
        </div>
      </div>
    </>
  );
}
