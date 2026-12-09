import { cookies } from "next/headers";
import { LAYOUT_COOKIE, parseLayout, type Layout } from "./layout-pref";

export async function readLayout(): Promise<Layout> {
  return parseLayout((await cookies()).get(LAYOUT_COOKIE)?.value);
}
