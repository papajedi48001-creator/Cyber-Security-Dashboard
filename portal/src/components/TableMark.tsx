import type { ReactNode } from "react";
import { tableLabel, type TableKind } from "@/lib/replica/table-label";

// Decorative: the name and description beside the mark say the same.
const MARK: Record<TableKind, ReactNode> = {
  patient: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6" />
    </>
  ),
  visit: (
    <>
      <rect x="4" y="5" width="16" height="15.5" rx="2" />
      <path d="M4 9.5h16M8.5 3v4M15.5 3v4M8.8 15l2.3 2.3 4.3-4.3" />
    </>
  ),
  stethoscope: (
    <>
      <path d="M6.5 3.5H5v5a4.5 4.5 0 0 0 9 0v-5h-1.5M9.5 13v2.5a4.5 4.5 0 0 0 9 0v-2.3" />
      <circle cx="18.5" cy="11" r="2.2" />
    </>
  ),
  bed: (
    <>
      <path d="M3 5v14.5M3 15.5h18v4M21 15.5V13a3 3 0 0 0-3-3h-7v5.5" />
      <circle cx="7" cy="11.5" r="1.9" />
    </>
  ),
  chart: (
    <>
      <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
      <rect x="9" y="2.8" width="6" height="3.7" rx="1" />
      <path d="M7.8 14h2.2l1.5-3.5 2 6 1.4-2.5h1.5" />
    </>
  ),
  medicine: <path d="M4.6 14.7l10.1-10.1a3.32 3.32 0 0 1 4.7 4.7L9.3 19.4a3.32 3.32 0 0 1-4.7-4.7zM9.6 9.7l4.7 4.7M16 17.5h5M16 20.5h5" />,
  table: (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <path d="M4 9.5h16M4 14.5h16M10 9.5v10" />
    </>
  ),
};

export function TableName({ name }: { name: string }) {
  const label = tableLabel(name);
  return (
    <>
      <span className={`rb-mark rb-mark-${label.group}`}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {MARK[label.kind]}
        </svg>
      </span>
      <span>
        <b>{name}</b>
        {label.text && <small>{label.text}</small>}
      </span>
    </>
  );
}
