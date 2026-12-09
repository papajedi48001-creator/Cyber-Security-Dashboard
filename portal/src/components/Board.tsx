import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { BoardStat } from "@/lib/ui/stat";
import { Icon, type IconName } from "./Icon";

/** Dark-teal stat card with a ring gauge (the MariaDB Replica page style). Unknown is hatched and still. */
export function StatCard({ label, stat }: { label: string; stat: BoardStat }) {
  return (
    <div className={`rb-stat-card rb-tone-${stat.tone}`}>
      <span className="rb-stat-ring" style={{ "--fill": `${Math.round(stat.fraction * 360)}deg` } as CSSProperties} aria-hidden="true">
        <span className={stat.tone === "warn" || stat.tone === "bad" ? "rb-stat-ping" : undefined} />
      </span>
      <div className="rb-stat-text">
        <span className="rb-stat-label">{label}</span>
        <span className="rb-stat-value">{stat.value}</span>
        <span className="rb-stat-note">{stat.note}</span>
      </div>
    </div>
  );
}

/** The row of stat cards that opens a page. */
export function StatGrid({ stats }: { stats: { label: string; stat: BoardStat }[] }) {
  return (
    <div className="rb-stat-grid" style={{ "--n": stats.length } as CSSProperties}>
      {stats.map((s) => (
        <StatCard key={s.label} label={s.label} stat={s.stat} />
      ))}
    </div>
  );
}

/** A headed board: icon, title, a short note and an optional link on the right. */
export function Board({
  icon,
  title,
  meta,
  link,
  id,
  className,
  children,
}: {
  icon: IconName;
  title: ReactNode;
  meta?: ReactNode;
  link?: { href: string; label: string };
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rb-board${className ? ` ${className}` : ""}`} id={id}>
      <div className="rb-board-head">
        <Icon name={icon} />
        <h2>{title}</h2>
        {meta && <span className="muted small">{meta}</span>}
        {link && (
          <Link className="rb-board-link small" href={link.href}>
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
