"""Replica Reporter dry runs against a fake data directory and a stub database client (ADR 0016)."""
import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "replica-reporter.sh"

STUB = r"""#!/bin/bash
# Stub mariadb client: answers the reporter's queries with synthetic values.
args="$*"
case "$args" in
  *"SHOW SLAVE 'hosxp' STATUS"*)
    cat <<'OUT'
*************************** 1. row ***************************
               Slave_IO_Running: Yes
              Slave_SQL_Running: No
                Replicate_Do_DB: hos
       Replicate_Wild_Do_Table: hos_extra.%
                Last_IO_Errno: 0
                Last_IO_Error:
               Last_SQL_Errno: 1062
               Last_SQL_Error: Duplicate entry '0012345' for key 'PRIMARY' "x" 1234567
          Seconds_Behind_Master: NULL
                Master_Log_File: mysql-bin.000007
            Read_Master_Log_Pos: 4242
          Relay_Master_Log_File: mysql-bin.000007
            Exec_Master_Log_Pos: 4000
                    Gtid_IO_Pos: 0-1-77
OUT
    ;;
  *"gtid_slave_pos"*) echo "0-1-70" ;;
  *"SHOW MASTER STATUS"*) printf 'mysql-bin.000007\t4242\t\t\n' ;;
  *"gtid_binlog_pos"*) echo "0-1-77" ;;
  *"SHOW BINARY LOGS"*) printf 'mysql-bin.000006\t1000\tNo\nmysql-bin.000007\t4242\tNo\n' ;;
  *) exit 1 ;;
esac
"""


class ReporterTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.datadir = root / "data"
        for db, tables in {"hos": 2, "mysql": 1, "#innodb_temp": 0, "odd@002dname": 1}.items():
            (self.datadir / db).mkdir(parents=True)
            for i in range(tables):
                (self.datadir / db / f"t{i}.frm").write_bytes(b"x" * 10)
                (self.datadir / db / f"t{i}.ibd").write_bytes(b"x" * 1000)
        bin_dir = root / "bin"
        bin_dir.mkdir()
        stub = bin_dir / "mariadb"
        stub.write_text(STUB)
        stub.chmod(stub.stat().st_mode | stat.S_IEXEC)
        self.env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"}
        self.root = root

    def tearDown(self):
        self.tmp.cleanup()

    def run_side(self, side, extra=""):
        conf = self.root / f"{side}.conf"
        conf.write_text(
            f"PORTAL_URL=http://portal.invalid:8089/api/replica-reports\nPAIR=hos-test\nSIDE={side}\n"
            f"CONNECTION=hosxp\nDATADIR={self.datadir}\nDB_DEFAULTS=/dev/null\nHOST_LABEL=test-host\n{extra}"
        )
        out = subprocess.run(["bash", str(SCRIPT), "--dry-run", "--config", str(conf)], env=self.env, capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_replica_report(self):
        report = self.run_side("replica")
        self.assertEqual(report["format"], "db-replica-report/v1")
        self.assertEqual(report["side"], "replica")
        repl = report["replication"]
        self.assertTrue(repl["io_running"])
        self.assertFalse(repl["sql_running"])
        self.assertIsNone(repl["seconds_behind_master"])
        self.assertEqual(repl["last_errno"], 1062)
        self.assertNotIn("0012345", repl["last_error"])
        self.assertNotIn("1234567", repl["last_error"])
        self.assertEqual(repl["gtid_slave_pos"], "0-1-70")
        self.assertEqual(repl["exec_master_log_pos"], 4000)
        self.assertEqual(report["replicated_databases"], ["hos", "hos_extra"])
        names = {d["name"]: d for d in report["databases"]}
        self.assertEqual(sorted(names), ["hos", "mysql"])
        self.assertEqual(names["hos"]["tables"], 2)
        self.assertGreater(names["hos"]["bytes"], 2000)

    def test_configured_databases_override_the_filter(self):
        self.assertEqual(self.run_side("replica", "REPLICATED_DATABASES=hos\n")["replicated_databases"], ["hos"])

    def test_master_report(self):
        report = self.run_side("master")
        self.assertEqual(report["binlog"], {"file": "mysql-bin.000007", "position": 4242, "gtid_binlog_pos": "0-1-77", "files": 2, "total_bytes": 5242})
        self.assertNotIn("replication", report)


if __name__ == "__main__":
    unittest.main()
