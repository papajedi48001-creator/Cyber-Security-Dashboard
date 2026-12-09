"use client";

// Second column of the split layout: modules with status lights, or the settings pages while in settings.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TRIAGE_LABELS, type TriageLevel } from "@/lib/ui/triage";
import { Icon, type IconName } from "./Icon";

export interface SplitItem {
  href: string;
  label: string;
  icon: IconName;
  /** Absent when the module has no health check or it could not be read: no light, never a fake green. */
  level?: TriageLevel;
}

export function SplitNav({ modules, settings }: { modules: SplitItem[]; settings: SplitItem[] }) {
  const pathname = usePathname();
  const inSettings = pathname.startsWith("/settings");
  const items = inSettings ? settings : modules;
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const active = items.map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  return (
    <nav className="split-col" aria-label={inSettings ? "ตั้งค่าระบบ" : "โมดูล"}>
      <p className="split-col-title">{inSettings ? "ตั้งค่าระบบ" : "โมดูล"}</p>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={item.href === active ? "page" : undefined}>
          <Icon name={item.icon} size={18} />
          <span className="split-label">{item.label}</span>
          {item.level && (
            <span className={`split-led ${item.level}`} role="img" aria-label={TRIAGE_LABELS[item.level]} title={TRIAGE_LABELS[item.level]} />
          )}
        </Link>
      ))}
    </nav>
  );
}

/** Icon column of the split layout. `section` marks the item current anywhere under that path. */
export function IconRail({ items }: { items: (SplitItem & { section: string })[] }) {
  const pathname = usePathname();
  const inSection = (s: string) => pathname === s || pathname.startsWith(`${s}/`);
  // Settings wins over modules; the module item is current on any page outside overview and settings.
  const current =
    items.find((i) => i.section !== "*" && inSection(i.section)) ?? (inSection("/account") ? undefined : items.find((i) => i.section === "*"));
  return (
    <nav className="icon-nav" aria-label="เมนูหลัก">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={item === current ? "page" : undefined} title={item.label}>
          <Icon name={item.icon} size={20} />
          <span className="sr-only">{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
