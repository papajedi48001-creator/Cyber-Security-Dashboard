// Pop-up menus built on <details>: a click outside or Escape closes them, and opening one closes the others.

export interface MenuLike {
  open: boolean;
  contains(node: unknown): boolean;
}

export function closeMenusOutside(menus: Iterable<MenuLike>, target: unknown) {
  for (const menu of menus) if (menu.open && !menu.contains(target)) menu.open = false;
}

export function closeOtherMenus(menus: Iterable<MenuLike>, opened: MenuLike) {
  for (const menu of menus) if (menu !== opened && menu.open) menu.open = false;
}
