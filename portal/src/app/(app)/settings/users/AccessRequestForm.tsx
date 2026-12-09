"use client";

import { useActionState } from "react";
import { approveAccessRequestAction, rejectAccessRequestAction, type AccessRequestState } from "./actions";

export interface PendingRequest {
  id: string;
  displayName: string;
  suggestedUsername: string | null;
  requestedAt: string;
}

/** One pending first Provider ID sign-in: the Security Administrator picks a username and role, or rejects. */
export function AccessRequestForm({ csrf, request }: { csrf: string; request: PendingRequest }) {
  const [state, approve, pending] = useActionState<AccessRequestState, FormData>(approveAccessRequestAction, {});
  return (
    <form className="access-request" aria-label={`คำขอของ ${request.displayName}`}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="requestId" value={request.id} />
      <p>
        <strong>{request.displayName}</strong> <span className="muted">ขอเมื่อ {request.requestedAt}</span>
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>
          ชื่อผู้ใช้
          <input name="username" required pattern="[a-z0-9._\-]{3,64}" defaultValue={request.suggestedUsername ?? ""} />
        </label>
        <label>
          ชื่อที่แสดง
          <input name="displayName" required defaultValue={request.displayName} />
        </label>
        <label>
          บทบาท
          <select name="role" defaultValue="SECURITY_OPERATOR">
            <option value="SECURITY_OPERATOR">Security Operator</option>
            <option value="SECURITY_ADMINISTRATOR">Security Administrator</option>
            <option value="EXECUTIVE_VIEWER">Executive Viewer</option>
          </select>
        </label>
        <button type="submit" formAction={approve} disabled={pending}>
          อนุมัติ
        </button>
        <button className="secondary" type="submit" formAction={rejectAccessRequestAction} formNoValidate>
          ปฏิเสธ
        </button>
      </div>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
