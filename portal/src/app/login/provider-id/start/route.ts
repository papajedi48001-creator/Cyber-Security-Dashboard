import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/gate";
import { TRANSACTION_COOKIE, TRANSACTION_MAX_AGE_SECONDS } from "@/lib/auth/provider-id/transaction";
import type { StartResult } from "@/lib/auth/provider-id/flow";
import { getServices } from "@/lib/server/context";

export const dynamic = "force-dynamic";

function respond(result: StartResult, base: string, back: string): NextResponse {
  if (result.status === "disabled") return new NextResponse("Not Found", { status: 404 });
  if (result.status !== "redirect") return NextResponse.redirect(new URL(`${back}?provider_id=${result.status}`, base), 303);
  const response = NextResponse.redirect(result.url, 303);
  // Lax: the Membership Portal sends the browser back cross-site, where a Strict cookie is not sent.
  response.cookies.set(TRANSACTION_COOKIE, result.cookie, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: TRANSACTION_MAX_AGE_SECONDS,
  });
  return response;
}

/** Provider ID Login (ADR 0012). */
export async function GET() {
  const { providerId, config } = getServices();
  return respond(await providerId.start("login"), config.portalBaseUrl, "/login");
}

/** Provider ID Link for the signed-in user; a form post with the session's CSRF token. */
export async function POST(request: NextRequest) {
  const { auth, providerId, config } = getServices();
  const session = await auth.validateSession(request.cookies.get(SESSION_COOKIE)?.value);
  const form = await request.formData();
  if (!session || !auth.verifyCsrf(session, form.get("csrf")?.toString())) return new NextResponse("Forbidden", { status: 403 });
  return respond(await providerId.start("link", session.id), config.portalBaseUrl, "/account");
}
