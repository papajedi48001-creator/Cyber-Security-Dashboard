"use client";

// Closes the page's <details> pop-up menus on an outside click or Escape, and keeps one open at a time.

import { useEffect } from "react";
import { closeMenusOutside, closeOtherMenus } from "@/lib/ui/menu-dismiss";

export function MenuDismiss({ selector }: { selector: string }) {
  useEffect(() => {
    const menus = () => Array.from(document.querySelectorAll<HTMLDetailsElement>(selector));
    const onClick = (e: MouseEvent) => closeMenusOutside(menus(), e.target);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = menus().filter((m) => m.open);
      closeMenusOutside(open, null);
      open[0]?.querySelector("summary")?.focus();
    };
    const onToggle = (e: Event) => {
      const menu = e.target as HTMLDetailsElement;
      if (menu.open && menu.matches(selector)) closeOtherMenus(menus(), menu);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    document.addEventListener("toggle", onToggle, true);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("toggle", onToggle, true);
    };
  }, [selector]);
  return null;
}
