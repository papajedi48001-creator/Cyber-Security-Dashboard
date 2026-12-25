// Thai hints for the settings page's connection test, keyed on the fixed reason codes
// from ProviderUnavailableError (client.ts). Shown to the Security Administrator only.
const CERT_CODES = /^(UNABLE_TO_|SELF_SIGNED_|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_TLS_CERT_ALTNAME_INVALID|CERT_)/;
const NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "timeout"]);

export function unavailableHint(reason: string): string {
  const code = reason.startsWith("unreachable: ") ? reason.slice("unreachable: ".length) : "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN")
    return "เครื่อง Portal หาชื่อ moph.id.th หรือ provider.id.th ไม่เจอ ตรวจ DNS ของเครื่อง Portal (และของ Docker ถ้ารันใน container)";
  if (NETWORK_CODES.has(code))
    return "ต่อออกไปที่ moph.id.th หรือ provider.id.th พอร์ต 443 ไม่ได้ ตรวจ firewall ขาออกและเส้นทางอินเทอร์เน็ตของเครื่อง Portal";
  if (CERT_CODES.test(code))
    return "เครื่อง Portal ไม่เชื่อใบรับรองของกระทรวง มักเกิดจาก firewall ที่ถอดรหัส https ให้ยกเว้น moph.id.th และ provider.id.th";
  if (/^(health|service|profile) 5\d\d$/.test(reason) || reason.endsWith("malformed response"))
    return "บริการของกระทรวงขัดข้องหรือตอบผิดรูปแบบ ลองใหม่ภายหลัง ระหว่างนี้ใช้ชื่อผู้ใช้และรหัสผ่านของ Portal";
  return "ตรวจ DNS, firewall ขาออก และอินเทอร์เน็ตของเครื่อง Portal ไปที่ moph.id.th และ provider.id.th";
}
