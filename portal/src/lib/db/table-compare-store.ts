import { PrismaClient } from "@prisma/client";
import { countSql, STATEMENT_SECONDS, tableKey, type SqlSession, type TableComparePairRecord, type TableCompareStore, type TableRef, type TableResult } from "../replica/table-compare";

export class PrismaTableCompareStore implements TableCompareStore {
  constructor(private readonly db: PrismaClient) {}

  list(): Promise<TableComparePairRecord[]> {
    return this.db.tableComparePair.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
  }

  get(id: string): Promise<TableComparePairRecord | null> {
    return this.db.tableComparePair.findUnique({ where: { id } });
  }

  async put(record: TableComparePairRecord) {
    await this.db.tableComparePair.upsert({ where: { id: record.id }, update: { ...record, sortOrder: undefined }, create: record });
  }

  async setOrder(ids: string[]) {
    await this.db.$transaction(ids.map((id, i) => this.db.tableComparePair.updateMany({ where: { id }, data: { sortOrder: i + 1 } })));
  }
}

const big = (n: number | null) => (n === null ? null : BigInt(Math.trunc(n)));
const num = (n: bigint | null) => (n === null ? null : Number(n));

/** Latest result per compared table; a table no longer chosen keeps its old row but is not shown. */
export class PrismaTableCompareResultStore {
  constructor(private readonly db: PrismaClient) {}

  async save(pairId: string, table: TableRef, result: TableResult) {
    const data = {
      masterRows: big(result.master.rows),
      masterMaxKey: big(result.master.maxKey),
      masterError: result.master.error?.slice(0, 255) ?? null,
      replicaRows: big(result.replica.rows),
      replicaMaxKey: big(result.replica.maxKey),
      replicaError: result.replica.error?.slice(0, 255) ?? null,
      checkedAt: result.checkedAt,
    };
    const tableName = tableKey(table);
    await this.db.tableCompareResult.upsert({ where: { pairId_tableName: { pairId, tableName } }, create: { pairId, tableName, ...data }, update: data });
  }

  async forPair(pairId: string): Promise<Map<string, TableResult>> {
    const rows = await this.db.tableCompareResult.findMany({ where: { pairId } });
    return new Map(
      rows.map((r) => [
        r.tableName,
        {
          master: { rows: num(r.masterRows), maxKey: num(r.masterMaxKey), error: r.masterError },
          replica: { rows: num(r.replicaRows), maxKey: num(r.replicaMaxKey), error: r.replicaError },
          checkedAt: r.checkedAt,
        },
      ]),
    );
  }
}

/** Opens a short-lived connection for one comparison run; closed by runComparison. */
export async function openSqlSession(url: string): Promise<SqlSession> {
  const withTimeout = new URL(url);
  withTimeout.searchParams.set("connect_timeout", "5");
  withTimeout.searchParams.set("connection_limit", "1");
  withTimeout.searchParams.set("socket_timeout", String(90));
  const client = new PrismaClient({ datasourceUrl: withTimeout.toString() });
  await client.$connect();
  // One connection (connection_limit=1), so this cap applies to every count below; a statement
  // that runs longer is stopped by the server instead of loading a production master.
  await client.$executeRawUnsafe(`SET SESSION max_statement_time = ${STATEMENT_SECONDS}`);
  return {
    async autoIncrementKey(table) {
      // Only an auto-increment primary key column: a surrogate number, never a patient identifier.
      const rows = await client.$queryRaw<{ name: string }[]>`
        SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ${table.database} AND TABLE_NAME = ${table.table}
          AND COLUMN_KEY = 'PRI' AND EXTRA LIKE '%auto_increment%'
          AND DATA_TYPE IN ('tinyint', 'smallint', 'mediumint', 'int', 'bigint')
        LIMIT 1`;
      return rows[0]?.name ?? null;
    },
    async count(table, key) {
      const rows = await client.$queryRawUnsafe<{ n: bigint | number; k?: bigint | number | null }[]>(countSql(table, key));
      const row = rows[0];
      return { rows: Number(row?.n ?? 0), maxKey: row?.k === null || row?.k === undefined ? null : Number(row.k) };
    },
    async close() {
      await client.$disconnect();
    },
  };
}
