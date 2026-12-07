// Receives Replica Status Reports from the Replica Reporter on each database host
// (ADR 0016). Authenticated with REPLICA_REPORT_TOKEN; no session, no UI.

import { NextResponse, type NextRequest } from "next/server";
import { MAX_REPORT_BYTES, parseReplicaReport, tokenMatches } from "@/lib/db-replica/report";
import { getServices } from "@/lib/server/context";

export const dynamic = "force-dynamic";

const reply = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const { config, replicaReports } = getServices();
  if (!config.replicaReportToken) return reply(503, { error: "REPLICA_REPORT_TOKEN is not set on the Portal" });
  if (!tokenMatches(request.headers.get("authorization"), config.replicaReportToken)) return reply(401, { error: "invalid token" });

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_REPORT_BYTES) return reply(413, { error: "report too large" });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, { error: "not JSON" });
  }
  const parsed = parseReplicaReport(body);
  if (!parsed.ok) return reply(400, { error: parsed.error });

  await replicaReports.save(parsed.report, new Date());
  return reply(200, { ok: true, pair: parsed.report.pair, side: parsed.report.side });
}
