import Link from "next/link";
import { TRIAGE_LABELS, type Triage } from "@/lib/ui/triage";

/** Module page heading (ADR 0014): breadcrumb, name, triage level and sub-tabs. */
export function ModuleHeader({
  name,
  lead,
  triage,
  tabs,
  current,
  basePath,
}: {
  name: string;
  lead?: string;
  triage?: Triage;
  tabs?: { id: string; label: string; href?: string }[];
  current?: string;
  basePath?: string;
}) {
  return (
    <>
      <p className="crumb">โมดูล</p>
      <div className="module-head">
        <h1>{name}</h1>
        {triage && (
          <span className={`triage-badge ${triage.level}`} title={triage.text}>
            {TRIAGE_LABELS[triage.level]}
          </span>
        )}
      </div>
      {lead && <p className="lead">{lead}</p>}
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
