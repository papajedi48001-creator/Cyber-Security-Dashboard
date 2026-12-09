// Display layout chosen on the Overview page and kept per browser in a cookie.
// "rail" is the sidebar layout (variant A); "split" is the icon rail plus module list with status lights (variant C).

export const LAYOUTS = [
  { id: "rail", label: "แถบเมนู", hint: "เมนูด้านซ้ายพร้อมชื่อโมดูล" },
  { id: "split", label: "แผงคู่", hint: "แถบไอคอนและรายการโมดูลพร้อมไฟสถานะ" },
] as const;

export type Layout = (typeof LAYOUTS)[number]["id"];

export const LAYOUT_COOKIE = "portal-layout";

/** Unknown or missing values mean the default sidebar layout. */
export function parseLayout(value: string | undefined): Layout {
  return LAYOUTS.find((l) => l.id === value)?.id ?? "rail";
}

/** The Set-Cookie string the picker writes with document.cookie. Not secret: a display preference only. */
export function layoutCookie(layout: Layout) {
  return `${LAYOUT_COOKIE}=${layout}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
