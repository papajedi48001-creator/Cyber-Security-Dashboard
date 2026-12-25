import { describe, expect, it } from "vitest";
import { downloadCommands, evaluateFilesStatus, manualUploadCommands, parseFilesStatus, parseSort, sortFiles, STATUS_STALE_MINUTES } from "./status";

const GIB = 1024 ** 3;
const now = new Date("2026-11-27T04:00:00Z"); // 11:00 Bangkok

function status(overrides: Record<string, unknown> = {}) {
  return {
    schema: 1,
    generated_at: "2026-11-27T03:50:00Z",
    volume: { total_bytes: 440 * GIB, used_bytes: 300 * GIB, free_bytes: 140 * GIB },
    max_use_percent: 85,
    keep_min: 2,
    files: [
      { name: "MySQL_backup_a_20261127000103.ZIP", size_bytes: 35 * GIB, modified_at: "2026-11-26T22:30:00Z", checksum: "verified" },
      { name: "MySQL_backup_a_20261126000103.ZIP", size_bytes: 35 * GIB, modified_at: "2026-11-25T22:30:00Z", checksum: "verified" },
      { name: "MySQL_backup_a_20261124000103.ZIP", size_bytes: 10 * GIB, modified_at: "2026-11-23T22:30:00Z", checksum: "missing" },
      { name: "MySQL_backup_a_20261123000103.ZIP", size_bytes: 34 * GIB, modified_at: "2026-11-22T22:30:00Z", checksum: "verified" },
    ],
    inbox_pending: 0,
    pruned: [{ file: "MySQL_backup_a_20261120000103.ZIP", at: "2026-11-23T03:00:00Z" }],
    corrupt: [],
    requests: [{ id: "r1", file: "MySQL_backup_a_20261121000103.ZIP", outcome: "destroyed", at: "2026-11-24T03:00:00Z" }],
    ...overrides,
  };
}

describe("parseFilesStatus", () => {
  it("accepts the status written by the GDCC store job", () => {
    const parsed = parseFilesStatus(JSON.stringify(status()));
    expect(parsed?.files).toHaveLength(4);
    expect(parsed?.generatedAt.toISOString()).toBe("2026-11-27T03:50:00.000Z");
  });

  it("rejects anything else rather than guessing", () => {
    expect(parseFilesStatus("{not json")).toBeNull();
    expect(parseFilesStatus(JSON.stringify(status({ schema: 2 })))).toBeNull();
    expect(parseFilesStatus(JSON.stringify(status({ files: [{ name: "../etc/passwd", size_bytes: 1, modified_at: "2026-11-26T00:00:00Z", checksum: "verified" }] })))).toBeNull();
    expect(parseFilesStatus(JSON.stringify(status({ generated_at: "yesterday" })))).toBeNull();
  });
});

describe("evaluateFilesStatus", () => {
  it("shows unavailable, never an empty healthy list, when there is no status", () => {
    const view = evaluateFilesStatus(null, now);
    expect(view.state).toBe("unavailable");
    expect(view.files).toEqual([]);
    expect(view.volume).toBeNull();
  });

  it("marks the status stale when the GDCC job has not reported recently", () => {
    const old = new Date(now.getTime() - (STATUS_STALE_MINUTES + 1) * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status({ generated_at: old }))), now);
    expect(view.state).toBe("stale");
    expect(view.files).toHaveLength(4);
  });

  it("protects the newest backups and flags small files and missing checksums", () => {
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status())), now);
    expect(view.state).toBe("fresh");
    expect(view.files.map((f) => f.protected)).toEqual([true, true, false, false]);
    expect(view.files.map((f) => f.small)).toEqual([false, false, true, false]);
    expect(view.files[2]!.checksum).toBe("missing");
    expect(view.files[0]!.backupDate).toBe("2026-11-27");
  });

  it("orders files by backup date, not by name, when the backup moved to another server", () => {
    const files = [
      { name: "MySQL_backup_192.168.1.254_11093_20261125000104.ZIP", size_bytes: 34 * GIB, modified_at: "2026-11-24T22:30:00Z", checksum: "verified" },
      { name: "MySQL_backup_192.168.1.252_hos_20261127000100.ZIP", size_bytes: 36 * GIB, modified_at: "2026-11-26T20:40:00Z", checksum: "verified" },
      { name: "MySQL_backup_192.168.1.254_11093_20261124000104.ZIP", size_bytes: 34 * GIB, modified_at: "2026-11-23T22:30:00Z", checksum: "verified" },
    ];
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status({ files }))), now);
    expect(view.files.map((f) => f.backupDate)).toEqual(["2026-11-27", "2026-11-25", "2026-11-24"]);
    expect(view.files.map((f) => f.protected)).toEqual([true, true, false]);
  });

  it("reports volume use against the GDCC expansion and pruning thresholds", () => {
    const at = (usedGib: number) =>
      evaluateFilesStatus(parseFilesStatus(JSON.stringify(status({ volume: { total_bytes: 100 * GIB, used_bytes: usedGib * GIB, free_bytes: (100 - usedGib) * GIB } }))), now).volume!;
    expect(at(60)).toMatchObject({ usedPercent: 60, level: "ok" });
    expect(at(80)).toMatchObject({ usedPercent: 80, level: "expand" });
    expect(at(90)).toMatchObject({ usedPercent: 90, level: "pruning" });
  });

  it("lists days with no backup between the oldest kept file and today", () => {
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status())), now);
    expect(view.days).toEqual([
      { date: "2026-11-27", state: "present" },
      { date: "2026-11-26", state: "present" },
      { date: "2026-11-25", state: "missing" },
      { date: "2026-11-24", state: "present" },
      { date: "2026-11-23", state: "present" },
    ]);
  });

  it("waits for today's backup instead of calling it missing", () => {
    const files = status().files.slice(1);
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status({ files }))), now);
    expect(view.days[0]).toEqual({ date: "2026-11-27", state: "pending" });
  });

  it("keeps the recent automatic pruning and request outcomes", () => {
    const view = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status())), now);
    expect(view.pruned[0]!.file).toBe("MySQL_backup_a_20261120000103.ZIP");
    expect(view.outcomes.get("r1")?.outcome).toBe("destroyed");
  });
});

describe("sortFiles", () => {
  const files = evaluateFilesStatus(parseFilesStatus(JSON.stringify(status())), now).files;
  it("sorts by backup date, name or size in either direction and ignores unknown keys", () => {
    expect(sortFiles(files, "date", "desc").map((f) => f.backupDate)).toEqual(["2026-11-27", "2026-11-26", "2026-11-24", "2026-11-23"]);
    expect(sortFiles(files, "size", "asc")[0]!.sizeBytes).toBe(10 * GIB);
    expect(sortFiles(files, "name", "asc")[0]!.name).toBe("MySQL_backup_a_20261123000103.ZIP");
    expect(parseSort({ sort: "evil", dir: "x" })).toEqual({ key: "date", dir: "desc" });
  });
});

describe("manualUploadCommands", () => {
  it("names the HOSxP-server unit for a backup date or a file", () => {
    expect(manualUploadCommands("2026-11-28")).toEqual({
      start: "sudo systemctl start hosxp-offsite-upload-file@2026-11-28.service",
      log: "sudo journalctl -u hosxp-offsite-upload-file@2026-11-28.service",
    });
    expect(manualUploadCommands("MySQL_backup_a_20261128000103.ZIP")?.start).toBe(
      "sudo systemctl start hosxp-offsite-upload-file@MySQL_backup_a_20261128000103.ZIP.service",
    );
  });

  it("refuses anything that is not a date or a backup file name", () => {
    for (const bad of ["", "2026-11-2", "../MySQL_backup_a.ZIP", "MySQL_backup_a.ZIP; rm -rf /", "patient.sql", "MySQL_backup_a b.ZIP"]) {
      expect(manualUploadCommands(bad)).toBeNull();
    }
  });
});

describe("downloadCommands", () => {
  const file = "MySQL_backup_a_20261202000108.ZIP";
  const destination = "hosxp-restore@gdcc.example";

  it("copies the file and its checksum straight from GDCC with the operator's own key, then checks it", () => {
    const lines = downloadCommands(file, destination)!;
    expect(lines).toEqual([
      '$d = "$env:USERPROFILE\\Downloads\\hosxp-restore"; New-Item -ItemType Directory -Force $d | Out-Null',
      `sftp -a -i "$env:USERPROFILE\\.ssh\\gdcc_restore" ${destination}:/${file} $d\\`,
      `sftp -i "$env:USERPROFILE\\.ssh\\gdcc_restore" ${destination}:/${file}.sha256 $d\\`,
      `if ((Get-FileHash "$d\\${file}" -Algorithm SHA256).Hash.ToLower() -eq (Get-Content "$d\\${file}.sha256").Split(" ")[0].ToLower()) { "checksum ตรง" } else { "checksum ไม่ตรง ห้ามใช้ไฟล์นี้" }`,
    ]);
  });

  it("gives nothing without a configured destination or for a name that is not a backup file", () => {
    expect(downloadCommands(file, undefined)).toBeNull();
    for (const bad of ["../x.ZIP", "MySQL_backup_a.ZIP; rm -rf /", "patient.sql", "2026-12-02"]) expect(downloadCommands(bad, destination)).toBeNull();
    for (const badDest of ["root@host; rm", "host", "-oProxyCommand=x@h"]) expect(downloadCommands(file, badDest)).toBeNull();
  });
});
