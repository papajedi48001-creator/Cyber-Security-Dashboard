import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/gate";
import { TRANSACTION_COOKIE, TRANSACTION_MAX_AGE_SECONDS } from "@/lib/auth/provider-id/transaction";
import type { StartResult } from "@/lib/auth/provider-id/flow";
import { getServices } from "@/lib/server/context";

export const dynamic = "force-dynamic";

/** A relative Location keeps the browser on the host it used, behind the reverse proxy too. */
const localRedirect = (target: string) => new NextResponse(null, { status: 303, headers: { location: target } });

function respond(result: StartResult, back: string): NextResponse {
  if (result.status === "disabled") return new NextResponse("Not Found", { status: 404 });
  if (result.status !== "redirect") return localRedirect(`${back}?provider_id=${result.status}`);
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

/**
 * Provider ID Login (ADR 0012), or with ?purpose=link a Provider ID Link for the signed-in user.
 * A plain GET link, not a form post: CSP form-action 'self' blocks a form whose redirect leaves the
 * Portal. Linking needs the Strict session cookie, which a cross-site page cannot make the browser send,
 * and it can only ever link the person's own Membership Portal identity to their own session.
 */
export async function GET(request: NextRequest) {
  const { auth, providerId } = getServices();
  if (request.nextUrl.searchParams.get("purpose") !== "link")
    return respond(await providerId.start("login"), "/login");
  const session = await auth.validateSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return localRedirect("/login");
  return respond(await providerId.start("link", session.id), "/account");
}
