import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/auth/network";
import { MFA_CHALLENGE_COOKIE } from "@/lib/auth/provider-id/flow";
import { TRANSACTION_COOKIE } from "@/lib/auth/provider-id/transaction";
import { SESSION_COOKIE } from "@/lib/auth/gate";
import { MFA_CHALLENGE_MS, SESSION_ABSOLUTE_MS } from "@/lib/auth/service";
import { getServices, newCorrelationId } from "@/lib/server/context";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { providerId } = getServices();
  const params = request.nextUrl.searchParams;
  const result = await providerId.callback(
    { code: params.get("code"), state: params.get("state"), error: params.get("error") },
    request.cookies.get(TRANSACTION_COOKIE)?.value,
    { ip: clientIp(request) ?? "unknown", correlationId: newCorrelationId() },
  );
  if (result.purpose === "login" && result.ok && "sessionToken" in result) {
    // Portal MFA is off (ADR 0020). The Strict session cookie is not sent on this cross-site
    // redirect chain, so answer with a page that moves on to / itself: that navigation is same-site.
    const response = new NextResponse(
      '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>กำลังเข้าสู่ระบบ</title></head><body><p>กำลังเข้าสู่ระบบ… <a href="/">ไปต่อ</a></p></body></html>',
      { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } },
    );
    response.cookies.delete({ name: TRANSACTION_COOKIE, path: "/", secure: true });
    response.cookies.set(SESSION_COOKIE, result.sessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_ABSOLUTE_MS / 1000,
    });
    return response;
  }
  const target =
    result.purpose === "link"
      ? `/account?provider_id=${result.ok ? "linked" : result.reason}`
      : result.ok
        ? "/login/mfa"
        : `/login?provider_id=${result.reason}`;
  // A relative Location keeps the browser on the host it used, behind the reverse proxy too.
  const response = new NextResponse(null, { status: 303, headers: { location: target } });
  // A __Host- cookie is only replaced by a Set-Cookie that is also Secure with Path=/.
  response.cookies.delete({ name: TRANSACTION_COOKIE, path: "/", secure: true });
  if (result.purpose === "login" && result.ok && "challenge" in result)
    response.cookies.set(MFA_CHALLENGE_COOKIE, result.challenge, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: MFA_CHALLENGE_MS / 1000,
    });
  return response;
}
