// A viewer's own arrangement of the overview tiles, kept in their browser only (a per-viewer
// convenience). Tiles are named; the default order is the server's worst-first order.

/** The saved order first, then any tiles it does not name, in default order. */
export function applySavedOrder(defaults: string[], saved: unknown): string[] {
  if (!Array.isArray(saved)) return defaults;
  const known = saved.filter((name): name is string => typeof name === "string" && defaults.includes(name));
  const unique = [...new Set(known)];
  return [...unique, ...defaults.filter((name) => !unique.includes(name))];
}

/** Puts `name` where `target` is, shifting the tiles in between. */
export function moveTile(order: string[], name: string, target: string): string[] {
  const from = order.indexOf(name);
  const to = order.indexOf(target);
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.filter((n) => n !== name);
  next.splice(to, 0, name);
  return next;
}
