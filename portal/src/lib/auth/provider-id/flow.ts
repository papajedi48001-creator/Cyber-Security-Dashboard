// Provider ID Login and Provider ID Link through the Membership Portal (ADR 0012).
// start() sends the browser to the Membership Portal; callback() finishes either a sign-in
// (an MFA challenge, not yet a session) or a link for the signed-in user who started it.
import { timingSafeEqual } from "node:crypto";
import type { AuditLog } from "../../audit";
import type { AuthService, LinkResult } from "../service";
import {
  newOpaqueValue,
  newPkceVerifier,
  ProviderRejectedError,
  ProviderUnavailableError,
  type ProviderIdClient,
  type ProviderIdentityClaims,
} from "./client";
import type { ActiveProviderId } from "./settings";
import { openTransaction, sealTransaction } from "./transaction";

export type Purpose = "login" | "link";

/** Holds the single-use MFA challenge between the callback and the TOTP page; Lax because the callback is cross-site. */
export const MFA_CHALLENGE_COOKIE = "__Host-portal_mfa_challenge";

export type StartResult =
  | { status: "redirect"; url: string; cookie: string }
  | { status: "disabled" | "bad_request" | "provider_unavailable" };

export type FlowFailure = "bad_request" | "provider_unavailable" | "provider_rejected";

export type CallbackResult =
  | { purpose: "login"; ok: true; challenge: string }
  /** Portal MFA turned off (ADR 0020): a session token, ready for the session cookie. */
  | { purpose: "login"; ok: true; sessionToken: string }
  | { purpose: "login"; ok: false; reason: FlowFailure | "access_requested" | "access_pending" | "invalid_credentials" }
  | { purpose: "link"; ok: true }
  | { purpose: "link"; ok: false; reason: FlowFailure | Exclude<LinkResult, { ok: true }>["reason"] };

export interface ProviderIdFlowDeps {
  active: () => Promise<ActiveProviderId | null>;
  clientFor: (active: ActiveProviderId) => ProviderIdClient;
  auth: Pick<AuthService, "beginExternalLogin" | "externalLoginWithoutMfa" | "requestAccess" | "linkOwnExternalIdentity">;
  audit: AuditLog;
  sessionSecret: string;
  clock?: () => Date;
  /** Server log for why the Membership Portal was unavailable; the page shows only a generic message. */
  warn?: (message: string) => void;
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createProviderIdFlow({
  active,
  clientFor,
  auth,
  audit,
  sessionSecret,
  clock = () => new Date(),
  warn = (message) => console.warn(message),
}: ProviderIdFlowDeps) {
  // The reason is a fixed code from the client (never a secret, code or token).
  const unavailable = (purpose: Purpose, step: string, error: ProviderUnavailableError) =>
    warn(`Provider ID unavailable (${purpose} ${step}): ${error.reason}`);

  async function refuse(purpose: Purpose, reason: FlowFailure, context: { ip: string; correlationId: string }): Promise<CallbackResult> {
    // Neither the code nor anything from the ID token goes into the audit trail.
    await audit.append({
      actor: { id: null, label: "anonymous" },
      action: purpose === "login" ? "auth.login_failed" : "user.external_identity_link_refused",
      target: { type: "User", id: null },
      metadata: { ip: context.ip, reason, method: "provider_id" },
      correlationId: context.correlationId,
    });
    return { purpose, ok: false, reason } as CallbackResult;
  }

  return {
    async start(purpose: Purpose, sessionId?: string): Promise<StartResult> {
      const settings = await active();
      if (!settings) return { status: "disabled" };
      if (purpose === "link" && !sessionId) return { status: "bad_request" };
      const state = newOpaqueValue();
      const nonce = newOpaqueValue();
      const verifier = newPkceVerifier();
      let url: string;
      try {
        url = await clientFor(settings).authorizationUrl({ state, nonce, verifier });
      } catch (error) {
        if (error instanceof ProviderUnavailableError) {
          unavailable(purpose, "start", error);
          return { status: "provider_unavailable" };
        }
        throw error;
      }
      const cookie = sealTransaction({ state, nonce, verifier, purpose, ...(sessionId ? { sessionId } : {}) }, sessionSecret, clock());
      return { status: "redirect", url, cookie };
    },

    async callback(
      query: { code?: string | null; state?: string | null; error?: string | null },
      cookie: string | undefined,
      context: { ip: string; correlationId: string },
    ): Promise<CallbackResult> {
      const tx = openTransaction(cookie, sessionSecret, clock());
      const purpose: Purpose = tx?.purpose ?? "login";
      if (!tx || !query.state || !sameText(query.state, tx.state)) return refuse(purpose, "bad_request", context);
      if (query.error) return refuse(purpose, "provider_rejected", context);
      if (!query.code || query.code.length > 512) return refuse(purpose, "bad_request", context);
      const settings = await active();
      if (!settings) return refuse(purpose, "provider_unavailable", context);

      let claims: ProviderIdentityClaims;
      try {
        claims = await clientFor(settings).exchange({ code: query.code, verifier: tx.verifier, nonce: tx.nonce });
      } catch (error) {
        if (error instanceof ProviderRejectedError) return refuse(purpose, "provider_rejected", context);
        if (error instanceof ProviderUnavailableError) {
          unavailable(purpose, "callback", error);
          return refuse(purpose, "provider_unavailable", context);
        }
        throw error;
      }

      const identity = { issuer: claims.issuer, subject: claims.subject };
      if (tx.purpose === "link") {
        // linkOwnExternalIdentity audits its own outcome.
        const linked = await auth.linkOwnExternalIdentity({ sessionId: tx.sessionId ?? "", ...identity }, context);
        return linked.ok ? { purpose: "link", ok: true } : { purpose: "link", ok: false, reason: linked.reason };
      }
      // Both audit their own refusals (not linked, disabled, locked).
      const result = settings.portalMfa
        ? await auth.beginExternalLogin(identity, context)
        : await auth.externalLoginWithoutMfa(identity, context);
      if (result.ok)
        return "challenge" in result ? { purpose: "login", ok: true, challenge: result.challenge } : { purpose: "login", ok: true, sessionToken: result.token };
      if (result.reason === "not_linked") {
        // A first sign-in becomes an access request for a Security Administrator (ADR 0020).
        const { status } = await auth.requestAccess({ ...identity, name: claims.name, username: claims.username }, context);
        return { purpose: "login", ok: false, reason: status === "requested" ? "access_requested" : "access_pending" };
      }
      return { purpose: "login", ok: false, reason: result.reason };
    },
  };
}

export type ProviderIdFlow = ReturnType<typeof createProviderIdFlow>;
