import Link from "next/link";
import { formatBangkok } from "@/lib/format";
import { TRIAGE_LABELS, type Triage } from "@/lib/ui/triage";

/** "ข้อมูล ณ" pill: when the page read its data, in Bangkok time. */
export function AsOf({ at }: { at: Date }) {
  return (
    <span className="as-of">
      <span className="as-of-dot" aria-hidden="true" />
      ข้อมูล ณ {formatBangkok(at)}
    </span>
  );
}

/** Module page heading (ADR 0014): breadcrumb, name, triage level and sub-tabs. */
export function ModuleHeader({
  name,
  lead,
  triage,
  tabs,
  current,
  basePath,
  asOf,
  crumb = "โมดูล",
  actions,
}: {
  name: string;
  lead?: string;
  triage?: Triage;
  tabs?: { id: string; label: string; href?: string }[];
  current?: string;
  basePath?: string;
  /** When the page's data was read; shown as a pill on the right. */
  asOf?: Date;
  crumb?: string;
  /** Controls shown at the top right, e.g. the layout picker on the Overview page. */
  actions?: React.ReactNode;
}) {
  return (
    <>
      <div className="page-head">
        <div>
          <p className="crumb">{crumb}</p>
          <div className="module-head">
            <h1>{name}</h1>
            {triage && (
              <span className={`triage-badge ${triage.level}`} title={triage.text}>
                {TRIAGE_LABELS[triage.level]}
              </span>
            )}
          </div>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {(asOf || actions) && (
          <div className="page-head-aside">
            {actions}
            {asOf && <AsOf at={asOf} />}
          </div>
        )}
      </div>
      {tabs && basePath && (
        <nav className="tabs" aria-label={`เมนูย่อย ${name}`}>
          {tabs.map((t) => (
            <Link key={t.id} href={t.href ?? (t.id === tabs[0]!.id ? basePath : `${basePath}?tab=${t.id}`)} aria-current={t.id === current ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
