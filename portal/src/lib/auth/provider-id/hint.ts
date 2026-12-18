// Thai hints for the settings page's connection check, keyed on the fixed reason codes
// from ProviderUnavailableError (client.ts). Shown to the Security Administrator only.
const CERT_CODES = /^(UNABLE_TO_|SELF_SIGNED_|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_TLS_CERT_ALTNAME_INVALID|CERT_)/;

export function unavailableHint(reason: string): string {
  const code = reason.startsWith("unreachable: ") ? reason.slice("unreachable: ".length) : "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN")
    return "เครื่อง Portal หาชื่อ portal ไม่เจอ ตรวจ DNS ของเครื่อง Portal (และของ Docker ถ้ารันใน container)";
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "timeout")
    return "ต่อไปที่ portal ไม่ได้หรือไม่ตอบ ตรวจ firewall และเส้นทางเครือข่ายจากเครื่อง Portal ไปที่ portal พอร์ต 443";
  if (code === "CERT_HAS_EXPIRED") return "ใบรับรองของ portal หมดอายุ ให้แอดมิน portal ต่ออายุใบรับรอง";
  if (CERT_CODES.test(code))
    return "Portal ไม่เชื่อใบรับรองของ portal วางใบรับรอง CA (PEM) ของ portal ในช่องใบรับรอง CA แล้วทดสอบใหม่";
  if (reason === "discovery 403")
    return "portal ปฏิเสธเครื่องนี้ ให้แอดมิน portal เพิ่ม IP ของเครื่อง Portal ใน nginx allow list ของ portal";
  if (reason.startsWith("discovery does not match"))
    return "ที่อยู่ portal ไม่ตรงกับค่า issuer ที่ portal ประกาศ ตรวจว่าพิมพ์ตรงทุกตัว ไม่มี path ต่อท้าย";
  return "ตรวจ DNS, firewall, nginx allow list ของ portal และใบรับรอง CA";
}
