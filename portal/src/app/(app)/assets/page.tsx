import { Board, StatGrid } from "@/components/Board";
import { figure, issues } from "@/lib/ui/stat";
import { ModuleHeader } from "@/components/ModuleHeader";
import { getModule } from "@/lib/modules/registry";
import { can } from "@/lib/auth/authorize";
import { getServices } from "@/lib/server/context";
import { requireModulePage } from "@/lib/server/session";
import { AssetForm } from "./AssetForm";

export default async function AssetsPage() {
  const session = await requireModulePage("assets");
  const assets = await getServices().assets.listAssets(session.user);
  return (
    <>
      <ModuleHeader name={getModule("assets").name} lead="เครื่องและระบบที่ Portal ใช้อ้างอิงกับ incident, backup และพอร์ต" />
      <StatGrid
        stats={[
          { label: "Asset ทั้งหมด", stat: figure({ value: String(assets.length), note: "เครื่องและระบบที่ลงทะเบียน" }) },
          { label: "Critical", stat: figure({ value: String(assets.filter((a) => a.critical).length), note: "ระบบสำคัญที่ต้องดูแลก่อน" }) },
          { label: "ไม่ระบุผู้รับผิดชอบ", stat: issues({ count: assets.filter((a) => !a.owner?.trim()).length, note: "ควรมีผู้รับผิดชอบทุกรายการ", tone: "warn" }) },
        ]}
      />
      <Board icon="box" title="รายการ asset" meta={`${assets.length} รายการ`}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ชื่อ</th>
              <th>หน้าที่</th>
              <th>ผู้รับผิดชอบ</th>
              <th>Critical</th>
            </tr>
          </thead>
          <tbody>
            {assets.map((a) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td>{a.role}</td>
                <td>{a.owner}</td>
                <td>{a.critical ? `ใช่ — ${a.criticalReason}` : "-"}</td>
              </tr>
            ))}
            {assets.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  ยังไม่มี asset
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </Board>
      {can(session.user, "asset.write") && (
        <div className="card">
          <h2>เพิ่ม asset</h2>
          <AssetForm csrf={session.csrfToken} />
        </div>
      )}
    </>
  );
}
