import { can, ROLE_LABELS } from "@/lib/auth/authorize";
import type { ValidSession } from "@/lib/auth/service";
import { visibleModules, type ModuleId, type ModuleSettings } from "@/lib/modules/registry";
import type { Layout } from "@/lib/ui/layout-pref";
import type { Triage } from "@/lib/ui/triage";
import { Icon, type IconName } from "./Icon";
import { NavLinks, type NavGroup } from "./NavLinks";
import { IconRail, SplitNav } from "./SplitNav";

const MODULE_ICON: Record<ModuleId, IconName> = {
  incidents: "shield",
  assets: "box",
  "log-sources": "pulse",
  "cloud-backup": "cloud",
  "db-replica": "db",
  "port-exposure": "plug",
  "cloud-waf": "wall",
  duo: "key",
  executive: "doc",
};

export const PRODUCT_NAME = "Waritchaphum Security Dashboard";

/** System Settings pages (ADR 0014), shown to Security Administrators only. */
const SETTINGS_NAV = [
  { href: "/settings/modules", label: "โมดูล", icon: "toggle" },
  { href: "/settings/users", label: "ผู้ใช้และสิทธิ์", icon: "users" },
  { href: "/settings/provider-id", label: "เข้าสู่ระบบด้วย Provider ID", icon: "id" },
  { href: "/settings/notifications", label: "การแจ้งเตือน", icon: "bell" },
  { href: "/settings/connectors", label: "การเชื่อมต่อ", icon: "link" },
  { href: "/settings/replicas", label: "เครื่อง replica", icon: "server" },
  { href: "/settings/table-compare", label: "เทียบตาราง", icon: "cols" },
  { href: "/settings/audit", label: "บันทึกการใช้งาน", icon: "list" },
] satisfies NavGroup["items"];

export function AppShell({
  session,
  moduleSettings,
  layout = "rail",
  lights = {},
  children,
}: {
  session: ValidSession;
  moduleSettings: ModuleSettings;
  /** Chosen on the Overview page (cookie); "split" is the icon rail plus module list. */
  layout?: Layout;
  /** Module health for the split layout's lights; a missing entry shows no light. */
  lights?: Partial<Record<ModuleId, Triage>>;
  children: React.ReactNode;
}) {
  // A module link shows only when the module is on and the role may open its page.
  const modules = visibleModules(session.user.role, moduleSettings).filter((m) => can(session.user, m.routePermission));
  const groups: NavGroup[] = [
    { label: "ภาพรวม", items: can(session.user, "incident.read") ? [{ href: "/overview", label: "ภาพรวม", icon: "grid" as const }] : [] },
    { label: "โมดูล", items: modules.map((m) => ({ href: m.href, label: m.name, icon: MODULE_ICON[m.id] })) },
    { label: "ตั้งค่าระบบ", items: can(session.user, "config.manage") ? SETTINGS_NAV : [] },
  ].filter((group) => group.items.length > 0);
  if (layout === "split") {
    const admin = can(session.user, "config.manage");
    const rail = [
      ...(can(session.user, "incident.read") ? [{ href: "/overview", label: "ภาพรวม", icon: "grid" as const, section: "/overview" }] : []),
      ...(modules[0] ? [{ href: modules[0].href, label: "โมดูล", icon: "box" as const, section: "*" }] : []),
      ...(admin ? [{ href: "/settings/modules", label: "ตั้งค่าระบบ", icon: "gear" as const, section: "/settings" }] : []),
    ];
    return (
      <div className="shell layout-split">
        <header className="icon-rail">
          <span className="brand-logo" title={PRODUCT_NAME}>
            <Icon name="shield" size={22} />
            <span className="sr-only">{PRODUCT_NAME}</span>
          </span>
          <IconRail items={rail} />
          <div className="icon-rail-foot">
            <a href="/account" className="avatar" title={`${session.user.displayName} (${ROLE_LABELS[session.user.role]}) บัญชีของฉัน`}>
              <span aria-hidden="true">{initials(session.user.displayName)}</span>
              <span className="sr-only">บัญชีของฉัน</span>
            </a>
            <form action="/logout" method="post">
              <input type="hidden" name="csrf" value={session.csrfToken} />
              <button className="icon-button" type="submit" title="ออกจากระบบ">
                <Icon name="out" size={18} />
                <span className="sr-only">ออกจากระบบ</span>
              </button>
            </form>
          </div>
        </header>
        <SplitNav
          modules={modules.map((m) => ({ href: m.href, label: m.name, icon: MODULE_ICON[m.id], level: lights[m.id]?.level }))}
          settings={admin ? SETTINGS_NAV : []}
        />
        <main>{children}</main>
      </div>
    );
  }
  return (
    <div className="shell">
      <header className="rail">
        <div className="brand">
          <span className="brand-logo" aria-hidden="true">
            <Icon name="shield" size={22} />
          </span>
          <span className="brand-text">
            <strong>{PRODUCT_NAME}</strong>
            <span>โรงพยาบาลวาริชภูมิ</span>
          </span>
        </div>
        <NavLinks groups={groups} />
        <div className="who">
          <span className="avatar" aria-hidden="true">
            {initials(session.user.displayName)}
          </span>
          <span className="who-text">
            <strong>{session.user.displayName}</strong>
            <span>{ROLE_LABELS[session.user.role]}</span>
          </span>
          <div className="who-actions">
            <a href="/account">
              <Icon name="person" size={16} />
              บัญชีของฉัน
            </a>
            <form action="/logout" method="post">
              <input type="hidden" name="csrf" value={session.csrfToken} />
              <button className="secondary" type="submit">
                <Icon name="out" size={16} />
                ออกจากระบบ
              </button>
            </form>
          </div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

// Thai vowels written before their consonant; the avatar shows the consonant instead.
const LEADING_VOWELS = "เแโใไ";

/** Up to two letters for the avatar: first letters of the first two words. */
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w).find((c) => !LEADING_VOWELS.includes(c)) ?? "")
    .join("")
    .toUpperCase();
}

export function CsrfInput({ session }: { session: ValidSession }) {
  return <input type="hidden" name="csrf" value={session.csrfToken} />;
}
