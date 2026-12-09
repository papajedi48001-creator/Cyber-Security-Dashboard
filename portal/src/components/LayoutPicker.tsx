"use client";

// Layout picker on the Overview page: the choice is kept in a cookie and every page follows it.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LAYOUTS, layoutCookie, type Layout } from "@/lib/ui/layout-pref";

export function LayoutPicker({ current }: { current: Layout }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(current);
  const [pending, startTransition] = useTransition();
  const choose = (layout: Layout) => {
    setChosen(layout);
    document.cookie = layoutCookie(layout);
    startTransition(() => router.refresh());
  };
  return (
    <fieldset className="layout-picker" aria-busy={pending}>
      <legend>รูปแบบการแสดงผล</legend>
      {LAYOUTS.map((l) => (
        <label key={l.id} title={l.hint}>
          <input type="radio" name="layout" value={l.id} checked={chosen === l.id} onChange={() => choose(l.id)} />
          <span className={`layout-thumb thumb-${l.id}`} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>{l.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
