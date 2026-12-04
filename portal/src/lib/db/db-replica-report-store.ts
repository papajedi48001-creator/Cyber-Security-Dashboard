import type { PrismaClient } from "@prisma/client";
import { parseReplicaReport, type ReplicaReport, type StoredReport } from "../db-replica/report";

/** Keeps the latest Replica Status Report per pair and side (ADR 0016). */
export class PrismaDbReplicaReportStore {
  constructor(private readonly db: PrismaClient) {}

  async save(report: ReplicaReport, receivedAt: Date): Promise<void> {
    const data = {
      host: report.host,
      generatedAt: report.generated_at,
      receivedAt,
      report: JSON.stringify({ ...report, generated_at: report.generated_at.toISOString().replace(/\.\d{3}Z$/, "Z") }),
    };
    await this.db.dbReplicaReport.upsert({
      where: { pair_side: { pair: report.pair, side: report.side } },
      create: { pair: report.pair, side: report.side, ...data },
      update: data,
    });
  }

  async all(): Promise<StoredReport[]> {
    const rows = await this.db.dbReplicaReport.findMany({ orderBy: [{ pair: "asc" }, { side: "asc" }] });
    return rows.flatMap((row) => {
      let body: unknown;
      try {
        body = JSON.parse(row.report);
      } catch {
        return [];
      }
      const parsed = parseReplicaReport(body);
      return parsed.ok ? [{ report: parsed.report, receivedAt: row.receivedAt }] : [];
    });
  }
}
