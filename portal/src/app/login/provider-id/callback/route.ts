import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/auth/network";
import { MFA_CHALLENGE_COOKIE } from "@/lib/auth/provider-id/flow";
import { TRANSACTION_COOKIE } from "@/lib/auth/provider-id/transaction";
import { MFA_CHALLENGE_MS } from "@/lib/auth/service";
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
  if (result.purpose === "login" && result.ok)
    response.cookies.set(MFA_CHALLENGE_COOKIE, result.challenge, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: MFA_CHALLENGE_MS / 1000,
    });
  return response;
}
