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
  | { purpose: "login"; ok: false; reason: FlowFailure | "not_linked" | "invalid_credentials" }
  | { purpose: "link"; ok: true }
  | { purpose: "link"; ok: false; reason: FlowFailure | Exclude<LinkResult, { ok: true }>["reason"] };

export interface ProviderIdFlowDeps {
  active: () => Promise<ActiveProviderId | null>;
  clientFor: (active: ActiveProviderId) => ProviderIdClient;
  auth: Pick<AuthService, "beginExternalLogin" | "linkOwnExternalIdentity">;
  audit: AuditLog;
  sessionSecret: string;
  clock?: () => Date;
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createProviderIdFlow({ active, clientFor, auth, audit, sessionSecret, clock = () => new Date() }: ProviderIdFlowDeps) {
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
        if (error instanceof ProviderUnavailableError) return { status: "provider_unavailable" };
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

      let identity: ProviderIdentityClaims;
      try {
        identity = await clientFor(settings).exchange({ code: query.code, verifier: tx.verifier, nonce: tx.nonce });
      } catch (error) {
        if (error instanceof ProviderRejectedError) return refuse(purpose, "provider_rejected", context);
        if (error instanceof ProviderUnavailableError) return refuse(purpose, "provider_unavailable", context);
        throw error;
      }

      if (tx.purpose === "link") {
        // linkOwnExternalIdentity audits its own outcome.
        const linked = await auth.linkOwnExternalIdentity({ sessionId: tx.sessionId ?? "", ...identity }, context);
        return linked.ok ? { purpose: "link", ok: true } : { purpose: "link", ok: false, reason: linked.reason };
      }
      // beginExternalLogin audits its own refusals (not linked, disabled, locked).
      const begun = await auth.beginExternalLogin(identity, context);
      return begun.ok ? { purpose: "login", ok: true, challenge: begun.challenge } : { purpose: "login", ok: false, reason: begun.reason };
    },
  };
}

export type ProviderIdFlow = ReturnType<typeof createProviderIdFlow>;
