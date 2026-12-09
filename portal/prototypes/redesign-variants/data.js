// PROTOTYPE — throwaway. Synthetic data only: no patient data, no real IPs
// (192.0.2.0/24 and 198.51.100.0/24 are documentation ranges), no real hosts.
// Every page of the Portal as a spec; each variant renders the same spec its own way.
window.P = window.P || {};
(() => {
  const NOW = "9 ธ.ค. 2569 13:40";

  const NAV = [
    { group: "ภาพรวม", items: [["overview", "ภาพรวม", "grid"]] },
    {
      group: "โมดูล",
      items: [
        ["incidents", "เหตุการณ์ความปลอดภัย", "shield"],
        ["assets", "ทะเบียนทรัพย์สิน", "box"],
        ["sources", "สุขภาพแหล่ง Log", "pulse"],
        ["backups", "Backup และ Cloud Backup", "cloud"],
        ["replica", "MariaDB Replica", "db"],
        ["ports", "พอร์ตเปิดสู่ภายนอก", "plug"],
        ["waf", "Cloudflare WAF", "wall"],
        ["duo", "Duo MFA", "key"],
        ["executive", "รายงานผู้บริหาร", "doc"],
      ],
    },
    {
      group: "ตั้งค่าระบบ",
      items: [
        ["set-modules", "โมดูล", "toggle"],
        ["set-users", "ผู้ใช้และสิทธิ์", "users"],
        ["set-provider", "เข้าสู่ระบบด้วย Provider ID", "id"],
        ["set-notify", "การแจ้งเตือน", "bell"],
        ["set-connectors", "การเชื่อมต่อ", "link"],
        ["set-replicas", "เครื่อง replica", "server"],
        ["set-compare", "เทียบตาราง", "cols"],
        ["set-audit", "บันทึกการใช้งาน", "list"],
      ],
    },
  ];

  // Module health for the overview. tone: ok | warn | bad | unknown
  const MODULES = [
    { id: "incidents", name: "เหตุการณ์ความปลอดภัย", tone: "warn", value: "3 เปิดอยู่", note: "P2 3 รายการ อยู่ในกำหนด SLA", fill: 0.7 },
    { id: "backups", name: "Backup และ Cloud Backup", tone: "bad", value: "1 ขาดรอบ", note: "hosxp-nightly ไม่มีผลเกิน 26 ชม.", fill: 0.66 },
    { id: "replica", name: "MariaDB Replica", tone: "ok", value: "2 / 2", note: "ล่าช้าสูงสุด 0 วิ", fill: 1 },
    { id: "ports", name: "พอร์ตเปิดสู่ภายนอก", tone: "bad", value: "1 ไม่อนุมัติ", note: "22/TCP เปิดสู่ Internet", fill: 0.9 },
    { id: "sources", name: "สุขภาพแหล่ง Log", tone: "warn", value: "5 / 6", note: "Sophos XGS ล่าช้า 42 นาที", fill: 0.83 },
    { id: "waf", name: "Cloudflare WAF", tone: "unknown", value: "ไม่ทราบ", note: "ดึงข้อมูลล่าสุดไม่สำเร็จ ข้อมูลอายุ 3 วัน", fill: 0 },
    { id: "duo", name: "Duo MFA", tone: "ok", value: "ปกติ", note: "ตรวจด้วยมือ 8 ธ.ค. 2569", fill: 1 },
    { id: "assets", name: "ทะเบียนทรัพย์สิน", tone: "ok", value: "48 รายการ", note: "ทบทวนครบทุกรายการ", fill: 1 },
  ];

  const ACTIONS = [
    { tone: "bad", page: "backups", title: "Backup hosxp-nightly ขาดรอบ", why: "สำเร็จล่าสุด 8 ธ.ค. 2569 01:12 เกินรอบ 24 ชม.", time: "26 ชม." },
    { tone: "bad", page: "ports", title: "พอร์ต 22/TCP เปิดสู่ Internet โดยไม่ได้อนุมัติ", why: "พบจากการสแกนภายนอก 9 ธ.ค. 2569 06:00", time: "7 ชม." },
    { tone: "warn", page: "incidents", title: "INC-2026-0031 ใกล้ครบ SLA รับทราบ", why: "P2 ครบกำหนด 14:10", time: "30 นาที" },
    { tone: "warn", page: "sources", title: "Sophos XGS ส่ง Log ล่าช้า", why: "Event ล่าสุด 12:58", time: "42 นาที" },
    { tone: "unknown", page: "waf", title: "Cloudflare WAF ไม่ทราบสถานะ", why: "ดึงข้อมูลไม่สำเร็จตั้งแต่ 6 ธ.ค. 2569", time: "3 วัน" },
  ];

  const ok = (t) => ({ t, tone: "ok" });
  const warn = (t) => ({ t, tone: "warn" });
  const bad = (t) => ({ t, tone: "bad" });
  const unk = (t) => ({ t, tone: "unknown" });
  const P = (p) => ({ badge: p });
  const link = (t, page) => ({ t, link: page });
  const mono = (t) => ({ t, mono: true });

  const PAGES = {
    incidents: {
      title: "เหตุการณ์ความปลอดภัย",
      lead: "Security Incident ที่ต้องมีผู้รับผิดชอบ และ Security Event จาก Wazuh ที่รอคัดกรอง",
      stats: [
        { label: "ยังไม่ปิด", value: "3", note: "P2 ทั้งหมด", tone: "warn", fill: 0.3 },
        { label: "ใกล้ครบ SLA", value: "1", note: "ภายใน 30 นาที", tone: "warn", fill: 0.5 },
        { label: "ปิดแล้วเดือนนี้", value: "6", note: "รับทราบทัน SLA 6/6", tone: "ok", fill: 1 },
        { label: "Event รอคัดกรอง", value: "4", note: "จาก Wazuh ล่าสุด 13:32", tone: "ok", fill: 0.4 },
      ],
      blocks: [
        {
          type: "table", icon: "shield", title: "Incident ที่ยังไม่ปิด", meta: "เรียงตาม SLA", link: "เปิด incident ใหม่",
          tabs: ["ยังไม่ปิด 3", "ปิดแล้ว 6", "ทั้งหมด 9"],
          cols: ["เลขที่", "ระดับ", "หัวข้อ", "สถานะ", "ผู้รับผิดชอบ", { h: "SLA รับทราบ", align: "end" }],
          rows: [
            [link("INC-2026-0031", "incident"), P("P2"), "พอร์ต 22/TCP เปิดสู่ Internet (ข้อยกเว้นหมดอายุ)", "ใหม่", "-", warn("อีก 30 นาที")],
            [link("INC-2026-0029", "incident"), P("P2"), "บัญชีผู้ดูแลเข้าระบบผิดพลาดซ้ำ 25 ครั้ง", "กำลังตรวจสอบ", "ผู้ดูแลระบบ ก", ok("รับทราบแล้ว")],
            [link("INC-2026-0027", "incident"), P("P2"), "มัลแวร์ถูกกักกันที่เครื่อง WS-OPD-07", "ควบคุมแล้ว", "ผู้ดูแลระบบ ข", ok("รับทราบแล้ว")],
          ],
        },
        {
          type: "table", icon: "pulse", title: "Security Event รอคัดกรอง", meta: "Alert ต่ำกว่า P2 ที่ยังไม่อยู่ใน incident",
          cols: ["ตรวจพบ", "หมวด", "รายละเอียด", "แหล่ง", { h: "", align: "end" }],
          rows: [
            ["13:32", "การยืนยันตัวตน", "เข้าสู่ระบบล้มเหลว 6 ครั้งใน 5 นาที", "Wazuh rule 5710", link("ยกระดับ", "incident")],
            ["12:47", "ไฟร์วอลล์", "ปฏิเสธการเชื่อมต่อขาออกไปพอร์ตต้องห้าม", "Sophos XGS", link("ยกระดับ", "incident")],
            ["11:05", "ไฟล์", "ไฟล์ระบบถูกแก้ไขบน srv-app-02", "Wazuh FIM", link("ยกระดับ", "incident")],
            ["09:21", "Web", "คำขอผิดรูปแบบไปยังเว็บไซต์โรงพยาบาล", "Cloudflare", link("ยกระดับ", "incident")],
          ],
        },
      ],
    },

    incident: {
      title: "INC-2026-0031",
      crumb: ["incidents", "เหตุการณ์ความปลอดภัย"],
      lead: "พอร์ต 22/TCP เปิดสู่ Internet (ข้อยกเว้นหมดอายุ)",
      stats: [
        { label: "ระดับ", value: "P2", note: "สูง", tone: "warn", fill: 0.75 },
        { label: "สถานะ", value: "ใหม่", note: "ยังไม่มีผู้รับ", tone: "warn", fill: 0.15 },
        { label: "SLA รับทราบ", value: "30 นาที", note: "ครบกำหนด 14:10", tone: "warn", fill: 0.5 },
        { label: "แจ้งเตือน", value: "ส่งแล้ว", note: "LINE OA 13:10", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "split",
          blocks: [
            {
              type: "timeline", icon: "list", title: "ลำดับเหตุการณ์",
              items: [
                { time: "13:10", text: "ระบบเปิด incident จากผลสแกนพอร์ต", who: "Portal", tone: "bad" },
                { time: "13:10", text: "ส่งแจ้งเตือนทาง LINE OA (Notification Summary)", who: "Portal", tone: "ok" },
                { time: "13:25", text: "บันทึก: ตรวจสอบกับผู้ดูแลเครือข่ายแล้ว รอปิดกฎบน Sophos", who: "ผู้ดูแลระบบ ก", tone: "idle" },
              ],
            },
            {
              type: "form", icon: "doc", title: "อัปเดต incident",
              fields: [
                { label: "สถานะ", type: "select", options: ["ใหม่", "กำลังตรวจสอบ", "ควบคุมแล้ว", "ปิด"] },
                { label: "ผู้รับผิดชอบ", type: "select", options: ["ผู้ดูแลระบบ ก", "ผู้ดูแลระบบ ข"] },
                { label: "บันทึก (ห้ามใส่ข้อมูลผู้ป่วย)", type: "textarea" },
              ],
              submit: "บันทึก",
            },
          ],
        },
        {
          type: "kv", icon: "link", title: "อ้างอิง",
          items: [["Alert ใน Wazuh", mono("alert ref a1f3…9c2e")], ["Asset", link("fw-edge-01", "assets")], ["หมวด", "การเปิดเผยพอร์ต"], ["ตรวจพบ", "9 ธ.ค. 2569 13:10"]],
        },
      ],
    },

    assets: {
      title: "ทะเบียนทรัพย์สิน",
      lead: "เครื่องและระบบที่ Portal ใช้อ้างอิงกับ incident, backup และพอร์ต",
      stats: [
        { label: "ทั้งหมด", value: "48", note: "เครื่องและบริการ", tone: "ok", fill: 1 },
        { label: "สำคัญสูง", value: "9", note: "ระบบ HOSxP และเครือข่าย", tone: "ok", fill: 0.19 },
        { label: "ทบทวนเกินกำหนด", value: "0", note: "ทบทวนทุก 90 วัน", tone: "ok", fill: 1 },
        { label: "ไม่มีเจ้าของ", value: "2", note: "ควรระบุผู้ดูแล", tone: "warn", fill: 0.96 },
      ],
      blocks: [
        {
          type: "table", icon: "box", title: "รายการทรัพย์สิน", meta: "48 รายการ", link: "เพิ่มทรัพย์สิน",
          cols: ["ชื่อ", "ประเภท", "ความสำคัญ", "ที่อยู่", "ผู้ดูแล", { h: "ทบทวนล่าสุด", align: "end" }],
          rows: [
            ["hosxp-db-master", "ฐานข้อมูล", bad("สูง"), mono("192.0.2.10"), "ทีม IT", "2 ธ.ค. 2569"],
            ["hosxp-db-replica1", "ฐานข้อมูล", bad("สูง"), mono("192.0.2.11"), "ทีม IT", "2 ธ.ค. 2569"],
            ["fw-edge-01", "ไฟร์วอลล์", bad("สูง"), mono("192.0.2.1"), "ทีมเครือข่าย", "28 พ.ย. 2569"],
            ["wazuh-manager", "SIEM", warn("กลาง"), mono("192.0.2.40"), "ทีม IT", "20 พ.ย. 2569"],
            ["nas-backup-01", "จัดเก็บข้อมูล", warn("กลาง"), mono("192.0.2.50"), "ทีม IT", "20 พ.ย. 2569"],
            ["ws-opd-07", "เครื่องลูกข่าย", "ต่ำ", mono("192.0.2.107"), warn("ยังไม่ระบุ"), "15 พ.ย. 2569"],
          ],
        },
      ],
    },

    sources: {
      title: "สุขภาพแหล่ง Log",
      lead: "แหล่งที่ส่ง Log เข้า Wazuh ดูจากเวลาของ Event ล่าสุด แหล่งที่ไม่ส่งข้อมูลแสดงเป็นไม่ทราบสถานะ ไม่ใช่ปกติ",
      stats: [
        { label: "ส่งตามปกติ", value: "5 / 6", note: "ภายในเกณฑ์ 15 นาที", tone: "warn", fill: 0.83 },
        { label: "ล่าช้าที่สุด", value: "42 นาที", note: "Sophos XGS", tone: "warn", fill: 0.6 },
        { label: "Event วันนี้", value: "184,220", note: "ถึง 13:40", tone: "ok", fill: 0.8 },
        { label: "ดึงจาก Indexer", value: "13:39", note: "บัญชีอ่านอย่างเดียว", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "rows", icon: "pulse", title: "แหล่ง Log", meta: "ตรวจทุก 5 นาที", link: "ลงทะเบียนแหล่ง",
          rows: [
            { name: "Sophos XGS", sub: "ไฟร์วอลล์ · syslog", tone: "warn", cells: ["Event ล่าสุด 12:58", "ล่าช้า 42 นาที"], status: "ล่าช้า" },
            { name: "Windows AD", sub: "Wazuh agent · 2 เครื่อง", tone: "ok", cells: ["Event ล่าสุด 13:39", "ล่าช้า 1 นาที"], status: "ปกติ" },
            { name: "HOSxP DB master", sub: "Wazuh agent", tone: "ok", cells: ["Event ล่าสุด 13:38", "ล่าช้า 2 นาที"], status: "ปกติ" },
            { name: "srv-app-02", sub: "Wazuh agent", tone: "ok", cells: ["Event ล่าสุด 13:37", "ล่าช้า 3 นาที"], status: "ปกติ" },
            { name: "NAS backup", sub: "syslog", tone: "ok", cells: ["Event ล่าสุด 13:31", "ล่าช้า 9 นาที"], status: "ปกติ" },
            { name: "Cloudflare", sub: "Logpush", tone: "ok", cells: ["Event ล่าสุด 13:35", "ล่าช้า 5 นาที"], status: "ปกติ" },
          ],
        },
        {
          type: "bars", icon: "cols", title: "Event 24 ชั่วโมงแยกตามแหล่ง",
          items: [
            { label: "Windows AD", value: 71240 }, { label: "Sophos XGS", value: 52930, tone: "warn" },
            { label: "Cloudflare", value: 31880 }, { label: "HOSxP DB master", value: 14410 },
            { label: "srv-app-02", value: 9370 }, { label: "NAS backup", value: 4390 },
          ],
        },
      ],
    },

    backups: {
      title: "Backup และ Cloud Backup",
      lead: "ผล backup ตามที่ระบบรายงาน สำเร็จไม่ได้แปลว่ากู้คืนได้ ต้องมีผลทดสอบกู้คืนแยก Portal ไม่มีปุ่มสั่ง backup, กู้คืน หรือลบไฟล์",
      tabs: [["backups", "งาน backup"], ["backup-files", "ไฟล์ backup HOSxP"]],
      stats: [
        { label: "งานตามรอบ", value: "5 / 6", note: "1 งานขาดรอบ", tone: "bad", fill: 0.83 },
        { label: "ยืนยันกู้คืนได้", value: "4 / 6", note: "ทดสอบภายใน 90 วัน", tone: "warn", fill: 0.66 },
        { label: "GDCC ใช้พื้นที่", value: "61%", note: "1.22 TB จาก 2 TB", tone: "ok", fill: 0.61 },
        { label: "เข้ารหัสก่อนส่ง", value: "6 / 6", note: "ทุกงาน", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "rows", icon: "cloud", title: "งาน backup", meta: "รอบ 24 ชม.", link: "เพิ่มงานที่ติดตาม",
          rows: [
            { name: "hosxp-nightly", sub: "HOSxP · ไป GDCC", tone: "bad", cells: ["สำเร็จล่าสุด 8 ธ.ค. 01:12", "อายุ 36 ชม."], status: "ขาดรอบ", extra: warn("ยังไม่ยืนยันการกู้คืน") },
            { name: "hosxp-replica-dump", sub: "Replica1 · ไป NAS", tone: "ok", cells: ["สำเร็จล่าสุด 9 ธ.ค. 01:40", "48.2 GB"], status: "ตามรอบ", extra: ok("ทดสอบกู้คืนผ่าน 30 พ.ย.") },
            { name: "file-server", sub: "ไฟล์เอกสาร · ไป NAS", tone: "ok", cells: ["สำเร็จล่าสุด 9 ธ.ค. 02:05", "212 GB"], status: "ตามรอบ", extra: ok("ทดสอบกู้คืนผ่าน 12 พ.ย.") },
            { name: "ad-system-state", sub: "Windows AD · ไป NAS", tone: "ok", cells: ["สำเร็จล่าสุด 9 ธ.ค. 03:00", "18.4 GB"], status: "ตามรอบ", extra: ok("ทดสอบกู้คืนผ่าน 3 ต.ค.") },
            { name: "wazuh-config", sub: "SIEM · ไป GDCC", tone: "ok", cells: ["สำเร็จล่าสุด 9 ธ.ค. 03:30", "1.1 GB"], status: "ตามรอบ", extra: warn("ยังไม่ยืนยันการกู้คืน") },
            { name: "portal-db", sub: "Portal · ไป GDCC", tone: "ok", cells: ["สำเร็จล่าสุด 9 ธ.ค. 04:00", "0.3 GB"], status: "ตามรอบ", extra: ok("ทดสอบกู้คืนผ่าน 25 พ.ย.") },
          ],
        },
        {
          type: "split",
          blocks: [
            {
              type: "bars", icon: "cloud", title: "พื้นที่ปลายทาง", unit: "%",
              items: [{ label: "GDCC", value: 61, max: 100, note: "1.22 / 2 TB" }, { label: "NAS backup", value: 74, max: 100, tone: "warn", note: "5.9 / 8 TB" }],
            },
            {
              type: "form", icon: "doc", title: "บันทึกผลทดสอบกู้คืน",
              fields: [{ label: "งาน", type: "select", options: ["hosxp-nightly", "wazuh-config"] }, { label: "ทดสอบเมื่อ (เวลาไทย)", type: "datetime-local" }, { label: "ผล", type: "select", options: ["กู้คืนได้", "กู้คืนไม่ได้"] }],
              submit: "บันทึกผลทดสอบ",
            },
          ],
        },
      ],
    },

    "backup-files": {
      title: "ไฟล์ backup HOSxP",
      crumb: ["backups", "Backup และ Cloud Backup"],
      lead: "ไฟล์ที่อยู่บน GDCC และ NAS ดูได้อย่างเดียว การเก็บถาวรหรือทำลายต้องผ่านคำขอและการอนุมัติ",
      tabs: [["backups", "งาน backup"], ["backup-files", "ไฟล์ backup HOSxP"]],
      stats: [
        { label: "ไฟล์บน GDCC", value: "30", note: "เก็บ 30 วัน", tone: "ok", fill: 1 },
        { label: "ไฟล์บน NAS", value: "14", note: "เก็บ 14 วัน", tone: "ok", fill: 1 },
        { label: "ไฟล์ล่าสุด", value: "8 ธ.ค.", note: "ขาดของ 9 ธ.ค.", tone: "bad", fill: 0.5 },
        { label: "ขนาดเฉลี่ย", value: "47.9 GB", note: "เทียบกับเครื่องเดียวกัน", tone: "ok", fill: 0.7 },
      ],
      blocks: [
        {
          type: "table", icon: "cloud", title: "ไฟล์บน GDCC", meta: "/backup/hosxp", link: "อัปโหลดด้วยมือ (จากเครื่อง HOSxP)",
          cols: ["วันที่", "ไฟล์", { h: "ขนาด", align: "end" }, "เทียบครั้งก่อน", "เข้ารหัส", "สถานะ"],
          rows: [
            ["9 ธ.ค. 2569", bad("ไม่มีไฟล์"), "-", "-", "-", bad("ขาดรอบ")],
            ["8 ธ.ค. 2569", mono("hosxp-20261208.sql.gz.enc"), "48.1 GB", ok("+0.4%"), "ใช่", ok("ครบ")],
            ["7 ธ.ค. 2569", mono("hosxp-20261207.sql.gz.enc"), "47.9 GB", ok("+0.2%"), "ใช่", ok("ครบ")],
            ["6 ธ.ค. 2569", mono("hosxp-20261206.sql.gz.enc"), "47.8 GB", ok("+0.1%"), "ใช่", ok("ครบ")],
            ["5 ธ.ค. 2569", mono("hosxp-20261205.sql.gz.enc"), "41.2 GB", warn("−13.8%"), "ใช่", warn("ขนาดลดผิดปกติ")],
          ],
        },
      ],
    },

    replica: {
      title: "MariaDB Replica",
      lead: "สถานะการทำสำเนาฐานข้อมูล HOSxP และการเทียบจำนวนแถวระหว่าง master กับ replica",
      stats: [
        { label: "replica ทำงานปกติ", value: "2 / 2", note: "ทุกเครื่องทำงานปกติ", tone: "ok", fill: 1 },
        { label: "ล่าช้าสูงสุด", value: "0 วิ", note: "เกณฑ์ 300 วินาที", tone: "ok", fill: 1 },
        { label: "ตารางที่ตรงกัน", value: "12 / 12", note: "จาก 2 คู่เทียบ", tone: "ok", fill: 1 },
        { label: "ต้องดู", value: "0", note: "ไม่มีเรื่องต้องดู", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "flow", icon: "radar", title: "เครื่อง replica", meta: "ตรวจทุก 5 นาที", link: "จัดการเครื่อง replica",
          rows: [
            { name: "GDCC Replica · ฐานข้อมูล HOSxP", sub: "GDCC (ผ่าน tunnel) · hosxp", detail: "IO Yes / SQL Yes · binlog mysql-bin.000328 : 6,330,301", lag: "0 วิ", at: "13:36", tone: "ok", status: "ทำงานปกติ" },
            { name: "HOSxP Replica 1", sub: "192.0.2.11:3306 · hosxp", detail: "IO Yes / SQL Yes · binlog mysql-bin.000328 : 29,384,639", lag: "0 วิ", at: "13:39", tone: "ok", status: "ทำงานปกติ" },
          ],
        },
        {
          type: "table", icon: "cols", title: "เทียบตาราง master / replica", meta: "ชี้ช่องเพื่อดูจำนวนแถวสองฝั่ง", link: "ตั้งค่าการเทียบ",
          cols: ["ตาราง", { h: "แถว master", align: "end" }, "→ Replica1 · ทุก 60 นาที · 12:54", "→ GDCC Replica · ทุก 60 นาที · 12:57"],
          rows: [
            ["hos.ovst", "1,726,908", ok("ตรงกัน"), ok("ตรงกัน")],
            ["hos.ovstdiag", "4,273,013", ok("ตรงกัน"), ok("ตรงกัน")],
            ["hos.ipt", "55,704", ok("ตรงกัน"), ok("ตรงกัน")],
            ["hos.iptdiag", "162,687", ok("ตรงกัน"), ok("ตรงกัน")],
            ["hos.opitemrece", "11,969,864", ok("ตรงกัน"), ok("ตรงกัน")],
            ["hos.lab_order", "3,402,118", ok("ตรงกัน"), ok("ตรงกัน")],
          ],
          note: "จำนวนแถวสองฝั่งนับเกือบพร้อมกัน replica ที่ตามหลังไม่กี่แถวจึงเป็นเรื่องปกติเมื่อมี lag",
        },
        { type: "note", tone: "unknown", icon: "doc", title: "รายงานจาก Replica Reporter", text: "รอข้อมูล: ยังไม่มีคู่ master/replica ที่ส่งรายงานเข้ามา หน้านี้จะแสดงเปอร์เซ็นต์ข้อมูล replica เทียบ master เมื่อติดตั้ง Reporter แล้ว" },
      ],
    },

    ports: {
      title: "พอร์ตเปิดสู่ภายนอก",
      lead: "ผลสแกนจากภายนอกเทียบกับรายการพอร์ตที่อนุมัติ และการเชื่อมต่อขาออกไปยังพอร์ตต้องห้าม",
      stats: [
        { label: "พอร์ตที่พบ", value: "4", note: "สแกนล่าสุด 06:00", tone: "ok", fill: 1 },
        { label: "ไม่ได้อนุมัติ", value: "1", note: "ความเสี่ยงสูง", tone: "bad", fill: 0.25 },
        { label: "ข้อยกเว้นใกล้หมดอายุ", value: "1", note: "ภายใน 7 วัน", tone: "warn", fill: 0.5 },
        { label: "ขาออกต้องห้าม", value: "0", note: "24 ชม. ล่าสุด", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "table", icon: "plug", title: "พอร์ตที่เปิดสู่ Internet", meta: "สแกนจากภายนอกทุก 6 ชม.", link: "ขอข้อยกเว้น",
          cols: ["ที่อยู่", "พอร์ต", "บริการ", "การอนุมัติ", "พบครั้งแรก", { h: "สถานะ", align: "end" }],
          rows: [
            [mono("198.51.100.20"), "443/TCP", "เว็บไซต์โรงพยาบาล", "อนุมัติถาวร", "1 ต.ค. 2569", ok("อนุมัติ")],
            [mono("198.51.100.20"), "80/TCP", "redirect ไป https", "อนุมัติถาวร", "1 ต.ค. 2569", ok("อนุมัติ")],
            [mono("198.51.100.21"), "1194/UDP", "VPN", "ข้อยกเว้นถึง 14 ธ.ค.", "3 พ.ย. 2569", warn("ใกล้หมดอายุ")],
            [mono("198.51.100.22"), "22/TCP", "SSH", "ข้อยกเว้นหมดอายุ 8 ธ.ค.", "9 ธ.ค. 2569", bad("ไม่ได้อนุมัติ")],
          ],
        },
      ],
    },

    waf: {
      title: "Cloudflare WAF",
      lead: "สรุปการป้องกันเว็บไซต์จาก Cloudflare (ข้อมูลสุ่มตัวอย่าง) ข้อมูลที่ไม่เป็นปัจจุบันแสดงเป็นไม่ทราบสถานะ",
      stale: "ดึงข้อมูลจาก Cloudflare ไม่สำเร็จตั้งแต่ 6 ธ.ค. 2569 10:00 ตัวเลขด้านล่างเป็นข้อมูลเก่า ไม่ใช่สถานะปัจจุบัน",
      stats: [
        { label: "สถานะข้อมูล", value: "ไม่ทราบ", note: "ข้อมูลอายุ 3 วัน", tone: "unknown", fill: 0 },
        { label: "คำขอถูกบล็อก", value: "—", note: "ไม่มีข้อมูลปัจจุบัน", tone: "unknown", fill: 0 },
        { label: "Challenge", value: "—", note: "ไม่มีข้อมูลปัจจุบัน", tone: "unknown", fill: 0 },
        { label: "กฎที่ทำงาน", value: "—", note: "ไม่มีข้อมูลปัจจุบัน", tone: "unknown", fill: 0 },
      ],
      blocks: [
        {
          type: "table", icon: "wall", title: "กฎที่ทำงานบ่อยที่สุด (ข้อมูลเก่า 6 ธ.ค.)", meta: "ไม่ใช่สถานะปัจจุบัน", stale: true,
          cols: ["กฎ", "การกระทำ", { h: "จำนวน", align: "end" }],
          rows: [["Managed: SQLi", "Block", "1,204"], ["Rate limit /login", "Challenge", "388"], ["Bot fight", "Challenge", "211"]],
        },
      ],
    },

    duo: {
      title: "Duo MFA",
      lead: "ตรวจด้วยมือตามรอบ บันทึกผลการตรวจบัญชีและการลงทะเบียน MFA",
      stats: [
        { label: "ตรวจล่าสุด", value: "8 ธ.ค.", note: "ตามรอบ 7 วัน", tone: "ok", fill: 1 },
        { label: "ผู้ใช้ลงทะเบียน", value: "112 / 115", note: "3 รอลงทะเบียน", tone: "warn", fill: 0.97 },
        { label: "Bypass ค้าง", value: "0", note: "ไม่มี", tone: "ok", fill: 1 },
        { label: "สิ่งที่ต้องติดตาม", value: "1", note: "อุปกรณ์เก่า", tone: "warn", fill: 0.5 },
      ],
      blocks: [
        {
          type: "split",
          blocks: [
            {
              type: "timeline", icon: "key", title: "ประวัติการตรวจ",
              items: [
                { time: "8 ธ.ค.", text: "ตามรอบ · พบอุปกรณ์ระบบปฏิบัติการเก่า 1 เครื่อง", who: "ผู้ดูแลระบบ ก", tone: "warn" },
                { time: "1 ธ.ค.", text: "ตามรอบ · ไม่พบสิ่งผิดปกติ", who: "ผู้ดูแลระบบ ก", tone: "ok" },
                { time: "24 พ.ย.", text: "ตามรอบ · ปิด bypass ที่ค้าง 1 รายการ", who: "ผู้ดูแลระบบ ข", tone: "ok" },
              ],
            },
            {
              type: "form", icon: "doc", title: "บันทึกผลตรวจ",
              fields: [{ label: "ตรวจเมื่อ (เวลาไทย)", type: "datetime-local" }, { label: "ผล", type: "select", options: ["ไม่พบสิ่งผิดปกติ", "พบสิ่งที่ต้องติดตาม"] }, { label: "หมายเหตุ", type: "textarea" }],
              submit: "บันทึกผลตรวจ",
            },
          ],
        },
      ],
    },

    executive: {
      title: "รายงานผู้บริหาร",
      lead: "ตั้งแต่ 1 ธ.ค. 2569 00:00 ถึง 9 ธ.ค. 2569 13:40 ข้อมูลที่ขาดหายหรือไม่ทราบสถานะไม่ได้หมายความว่าปลอดภัย",
      stats: [
        { label: "Incident เดือนนี้", value: "9", note: "ปิดแล้ว 6", tone: "warn", fill: 0.66 },
        { label: "รับทราบทัน SLA", value: "100%", note: "6 จาก 6", tone: "ok", fill: 1 },
        { label: "Backup ยืนยันกู้คืน", value: "4 / 6", note: "งาน", tone: "warn", fill: 0.66 },
        { label: "พอร์ตไม่อนุมัติ", value: "1", note: "ความเสี่ยงสูง", tone: "bad", fill: 0.25 },
      ],
      blocks: [
        {
          type: "list", icon: "doc", title: "เรื่องที่ควรติดตาม",
          items: [
            bad("Backup ฐานข้อมูล HOSxP ไปยัง GDCC ขาดรอบ 1 วัน"),
            bad("พอร์ต SSH เปิดสู่ Internet โดยไม่ได้รับอนุมัติ 1 รายการ"),
            warn("Incident ระดับสูงที่ยังไม่ปิด 3 รายการ"),
            warn("งาน backup ที่ยังไม่ยืนยันว่ากู้คืนได้ 2 งาน"),
            unk("ข้อมูล Cloudflare WAF ไม่เป็นปัจจุบัน"),
          ],
        },
        {
          type: "table", icon: "shield", title: "Incident ตามระดับ",
          cols: ["ระดับ", { h: "ยังไม่ปิด", align: "end" }, { h: "เกิดขึ้นเดือนนี้", align: "end" }],
          rows: [[{ badge: "P1", t: "วิกฤต" }, "0", "0"], [{ badge: "P2", t: "สูง" }, "3", "5"], [{ badge: "P3", t: "ปานกลาง" }, "0", "3"], [{ badge: "P4", t: "ต่ำ" }, "0", "1"]],
        },
      ],
    },

    "set-modules": {
      title: "โมดูล", settings: true,
      lead: "เปิดหรือปิดโมดูล โมดูลหลักปิดไม่ได้ สิทธิ์ของแต่ละบทบาทกำหนดในโค้ดและทบทวนตอน UAT",
      blocks: [
        {
          type: "table", icon: "toggle", title: "โมดูลทั้งหมด",
          cols: ["โมดูล", "ประเภท", "Admin", "Operator", "ผู้บริหาร", { h: "เปิดใช้", align: "end" }],
          rows: [
            ["เหตุการณ์ความปลอดภัย", "หลัก", "จัดการ", "ดำเนินการ", "ดู", { toggle: true, on: true, lock: true }],
            ["ทะเบียนทรัพย์สิน", "หลัก", "จัดการ", "ดำเนินการ", "-", { toggle: true, on: true, lock: true }],
            ["สุขภาพแหล่ง Log", "เสริม", "จัดการ", "ดำเนินการ", "-", { toggle: true, on: true }],
            ["Backup และ Cloud Backup", "เสริม", "จัดการ", "ดู", "ดู", { toggle: true, on: true }],
            ["MariaDB Replica", "เสริม", "จัดการ", "ดู", "-", { toggle: true, on: true }],
            ["พอร์ตเปิดสู่ภายนอก", "เสริม", "จัดการ", "ดำเนินการ", "-", { toggle: true, on: true }],
            ["Cloudflare WAF", "เสริม", "จัดการ", "ดำเนินการ", "-", { toggle: true, on: true }],
            ["Duo MFA", "เสริม", "จัดการ", "ดำเนินการ", "-", { toggle: true, on: false }],
          ],
        },
      ],
    },

    "set-users": {
      title: "ผู้ใช้และสิทธิ์", settings: true,
      lead: "บัญชีผู้ใช้ Portal บทบาท และคำขอเข้าใช้จากการเข้าสู่ระบบด้วย Provider ID ครั้งแรก",
      stats: [
        { label: "ผู้ใช้", value: "7", note: "ใช้งานอยู่", tone: "ok", fill: 1 },
        { label: "คำขอรออนุมัติ", value: "1", note: "จาก Provider ID", tone: "warn", fill: 0.5 },
        { label: "เปิด MFA ของ Portal", value: "5 / 7", note: "ไม่บังคับ", tone: "ok", fill: 0.71 },
        { label: "ล็อกอยู่", value: "0", note: "บัญชี", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "rows", icon: "users", title: "คำขอเข้าใช้", meta: "รออนุมัติ",
          rows: [{ name: "ผู้ใช้ใหม่ (Provider ID)", sub: "ขอเข้าใช้ 9 ธ.ค. 2569 11:20", tone: "warn", cells: ["บทบาทที่ขอ: Security Operator", ""], status: "รออนุมัติ", actions: ["อนุมัติ", "ปฏิเสธ"] }],
        },
        {
          type: "table", icon: "users", title: "ผู้ใช้", link: "เพิ่มผู้ใช้",
          cols: ["ชื่อ", "บทบาท", "Provider ID", "MFA", { h: "เข้าใช้ล่าสุด", align: "end" }],
          rows: [
            ["Admin Waritchaphum", "Security Administrator", ok("เชื่อมแล้ว"), ok("เปิด"), "13:12"],
            ["ผู้ดูแลระบบ ก", "Security Operator", ok("เชื่อมแล้ว"), ok("เปิด"), "13:25"],
            ["ผู้ดูแลระบบ ข", "Security Operator", "ยังไม่เชื่อม", ok("เปิด"), "8 ธ.ค."],
            ["ผู้บริหาร 1", "Executive Viewer", ok("เชื่อมแล้ว"), "ปิด", "5 ธ.ค."],
          ],
        },
      ],
    },

    "set-provider": {
      title: "เข้าสู่ระบบด้วย Provider ID", settings: true,
      lead: "ให้บุคลากรเข้าสู่ระบบผ่าน Membership Portal ค่าความลับเก็บในไฟล์ .env ของเครื่อง ไม่แสดงในหน้านี้",
      blocks: [
        {
          type: "split",
          blocks: [
            { type: "kv", icon: "id", title: "สถานะการเชื่อมต่อ", items: [["สถานะ", ok("เปิดใช้งาน")], ["Issuer", mono("https://provider.example")], ["Client ID", mono("portal-example")], ["Client secret", "ตั้งค่าแล้ว (ไม่แสดง)"], ["ทดสอบล่าสุด", ok("สำเร็จ 9 ธ.ค. 09:00")]] },
            {
              type: "form", icon: "toggle", title: "การตั้งค่า",
              fields: [{ label: "แสดงปุ่มเข้าสู่ระบบด้วย Provider ID", type: "checkbox", checked: true }, { label: "ผู้ใช้ใหม่ต้องรออนุมัติก่อนเข้าใช้", type: "checkbox", checked: true }, { label: "บทบาทเริ่มต้นของคำขอ", type: "select", options: ["Security Operator", "Executive Viewer"] }],
              submit: "บันทึก",
            },
          ],
        },
      ],
    },

    "set-notify": {
      title: "การแจ้งเตือน", settings: true,
      lead: "ช่องทางแจ้งเตือน incident ข้อความมีเฉพาะ Notification Summary ไม่มีรายละเอียด Log",
      stats: [
        { label: "LINE OA", value: "พร้อม", note: "ส่งล่าสุด 13:10", tone: "ok", fill: 1 },
        { label: "Email", value: "พร้อม", note: "ส่งล่าสุด 8 ธ.ค.", tone: "ok", fill: 1 },
        { label: "ส่งไม่สำเร็จ 7 วัน", value: "0", note: "ครั้ง", tone: "ok", fill: 1 },
        { label: "ระดับที่แจ้ง", value: "P1–P2", note: "ทันที", tone: "ok", fill: 1 },
      ],
      blocks: [
        {
          type: "table", icon: "bell", title: "การส่งล่าสุด",
          cols: ["เวลา", "incident", "ช่องทาง", { h: "ผล", align: "end" }],
          rows: [["13:10", "INC-2026-0031", "LINE OA", ok("ส่งแล้ว")], ["13:10", "INC-2026-0031", "Email", ok("ส่งแล้ว")], ["8 ธ.ค. 21:44", "INC-2026-0029", "LINE OA", ok("ส่งแล้ว (ลองครั้งที่ 2)")]],
        },
        { type: "form", icon: "bell", title: "ทดสอบช่องทาง", fields: [{ label: "ช่องทาง", type: "select", options: ["LINE OA", "Email"] }], submit: "ส่งข้อความทดสอบ" },
      ],
    },

    "set-connectors": {
      title: "การเชื่อมต่อ", settings: true,
      lead: "แหล่งข้อมูลที่ Portal ดึงมาแสดง Wazuh อ่านผ่าน Indexer ด้วยบัญชีอ่านอย่างเดียวเท่านั้น",
      blocks: [
        {
          type: "rows", icon: "link", title: "ตัวเชื่อมต่อ", meta: "ทดสอบอัตโนมัติทุก 5 นาที",
          rows: [
            { name: "Wazuh Indexer", sub: "อ่านอย่างเดียว · ทุก 1 นาที", tone: "ok", cells: ["ดึงล่าสุด 13:39", ""], status: "เชื่อมต่อได้" },
            { name: "GDCC backup", sub: "SFTP อ่านรายการไฟล์", tone: "ok", cells: ["ดึงล่าสุด 13:30", ""], status: "เชื่อมต่อได้" },
            { name: "Replica monitor", sub: "อ่าน SHOW REPLICA STATUS", tone: "ok", cells: ["ดึงล่าสุด 13:39", ""], status: "เชื่อมต่อได้" },
            { name: "Exposure scanner", sub: "ผลสแกนภายนอก", tone: "ok", cells: ["ดึงล่าสุด 06:00", ""], status: "เชื่อมต่อได้" },
            { name: "Cloudflare", sub: "API token อ่านอย่างเดียว", tone: "bad", cells: ["ล้มเหลวตั้งแต่ 6 ธ.ค. 10:00", "HTTP 403"], status: "ล้มเหลว" },
            { name: "Replica Reporter", sub: "รับรายงานเข้า", tone: "unknown", cells: ["ยังไม่เคยได้รับรายงาน", ""], status: "ไม่ทราบ" },
          ],
        },
      ],
    },

    "set-replicas": {
      title: "เครื่อง replica", settings: true,
      lead: "เครื่องที่ Portal เข้าไปตรวจสถานะ replica ใช้บัญชีที่มีสิทธิ์ REPLICATION CLIENT เท่านั้น",
      blocks: [
        {
          type: "table", icon: "server", title: "เครื่องที่ตรวจ", link: "เพิ่มเครื่อง",
          cols: ["ชื่อ", "ที่อยู่", "ฐานข้อมูล", "รอบตรวจ", { h: "สถานะ", align: "end" }],
          rows: [["GDCC Replica", "ผ่าน tunnel", "hosxp", "5 นาที", ok("ตรวจอยู่")], ["HOSxP Replica 1", mono("192.0.2.11:3306"), "hosxp", "5 นาที", ok("ตรวจอยู่")]],
        },
        { type: "form", icon: "server", title: "เพิ่มเครื่อง replica", fields: [{ label: "ชื่อ", type: "text" }, { label: "ที่อยู่ (host:port)", type: "text" }, { label: "ชื่อบัญชี", type: "text" }, { label: "รหัสผ่าน (เก็บแบบเข้ารหัส)", type: "password" }], submit: "เพิ่มและทดสอบ" },
      ],
    },

    "set-compare": {
      title: "เทียบตาราง", settings: true,
      lead: "เลือกตารางที่จะนับแถวเทียบ master กับ replica และรอบการเทียบ",
      blocks: [
        {
          type: "split",
          blocks: [
            { type: "form", icon: "db", title: "HOSxP master → Replica1", fields: [{ label: "ตาราง (คั่นด้วยบรรทัด)", type: "textarea", value: "hos.ovst\nhos.ovstdiag\nhos.ipt\nhos.iptdiag\nhos.opitemrece\nhos.lab_order" }, { label: "รอบ (นาที)", type: "text", value: "60" }], submit: "บันทึก" },
            { type: "form", icon: "db", title: "HOSxP master → GDCC Replica", fields: [{ label: "ตาราง (คั่นด้วยบรรทัด)", type: "textarea", value: "hos.ovst\nhos.ovstdiag\nhos.ipt\nhos.iptdiag\nhos.opitemrece\nhos.lab_order" }, { label: "รอบ (นาที)", type: "text", value: "60" }], submit: "บันทึก" },
          ],
        },
      ],
    },

    "set-audit": {
      title: "บันทึกการใช้งาน", settings: true,
      lead: "ทุกการเปลี่ยนแปลงใน Portal ถูกบันทึก แก้ไขหรือลบไม่ได้",
      blocks: [
        {
          type: "table", icon: "list", title: "รายการล่าสุด", meta: "100 รายการล่าสุด",
          cols: ["เวลา", "ผู้ใช้", "การกระทำ", "เป้าหมาย"],
          rows: [
            ["13:25", "ผู้ดูแลระบบ ก", "เพิ่มบันทึก incident", "INC-2026-0031"],
            ["13:12", "Admin Waritchaphum", "เข้าสู่ระบบ (Provider ID + MFA)", "-"],
            ["11:42", "Admin Waritchaphum", "เปิดโมดูล", "MariaDB Replica"],
            ["09:00", "Admin Waritchaphum", "ทดสอบ Provider ID", "สำเร็จ"],
            ["8 ธ.ค. 17:03", "ผู้ดูแลระบบ ข", "บันทึกผลตรวจ Duo", "พบสิ่งที่ต้องติดตาม"],
          ],
        },
      ],
    },

    account: {
      title: "บัญชีของฉัน",
      lead: "ข้อมูลบัญชี การเชื่อม Provider ID และ MFA ของ Portal",
      blocks: [
        {
          type: "split",
          blocks: [
            { type: "kv", icon: "id", title: "บัญชี", items: [["ชื่อ", "Admin Waritchaphum"], ["บทบาท", "Security Administrator"], ["Provider ID", ok("เชื่อมแล้ว")], ["MFA ของ Portal", ok("เปิดอยู่")]] },
            { type: "form", icon: "key", title: "เปลี่ยนรหัสผ่าน", fields: [{ label: "รหัสผ่านเดิม", type: "password" }, { label: "รหัสผ่านใหม่", type: "password" }], submit: "เปลี่ยนรหัสผ่าน" },
          ],
        },
      ],
    },
  };

  Object.assign(window.P, { NOW, NAV, MODULES, ACTIONS, PAGES });
})();
