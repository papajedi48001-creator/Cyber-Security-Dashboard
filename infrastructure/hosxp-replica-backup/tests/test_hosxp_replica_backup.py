"""Tests for the nightly HOSxP backup taken from the replica.

Run: python3 -m unittest discover -s infrastructure/hosxp-replica-backup/tests
Fake `mariadb` and `mariadb-dump` on PATH stand for the replica. No real data.
"""
import datetime as dt
import os
import pathlib
import stat
import sys
import tempfile
import textwrap
import unittest
import zipfile

TOOL_DIR = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOL_DIR))

import hosxp_replica_backup as hb  # noqa: E402

FAKE_MARIADB = textwrap.dedent(
    """\
    #!/usr/bin/env python3
    import os, sys
    args = " ".join(sys.argv[1:])
    if "SHOW ALL SLAVES STATUS" in args:
        print("Connection_name\\tSlave_IO_Running\\tSlave_SQL_Running\\tSeconds_Behind_Master\\tLast_SQL_Error")
        print("hosxp\\t" + os.environ.get("FAKE_REPLICA", "Yes\\tYes\\t0\\t"))
    elif "gtid_slave_pos" in args:
        print("0-1-42")
    """
)

FAKE_DUMP = textwrap.dedent(
    """\
    #!/usr/bin/env python3
    import os, sys
    with open(os.environ["FAKE_DUMP_ARGS"], "w") as f:
        f.write(" ".join(sys.argv[1:]))
    out = sys.stdout
    out.write("-- synthetic dump\\nCREATE TABLE t (id int);\\n")
    out.write("INSERT INTO t VALUES (1);\\n" * int(os.environ.get("FAKE_ROWS", "10")))
    if os.environ.get("FAKE_DUMP_CUT") != "1":
        out.write("-- Dump completed on 2026-12-09  1:30:00\\n")
    out.flush()
    sys.exit(int(os.environ.get("FAKE_DUMP_EXIT", "0")))
    """
)


class BackupTest(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        for name, body in (("mariadb", FAKE_MARIADB), ("mariadb-dump", FAKE_DUMP)):
            path = self.bin / name
            path.write_text(body)
            path.chmod(path.stat().st_mode | stat.S_IEXEC)
        self.dest = self.tmp / "nas"
        self.dest.mkdir()
        self.env = dict(os.environ, PATH=str(self.bin) + os.pathsep + os.environ["PATH"], FAKE_DUMP_ARGS=str(self.tmp / "args"))
        self.now = dt.datetime(2026, 12, 9, 0, 1, 4)

    def run_backup(self, **env):
        self.env.update(env)
        options = hb.Options(dest=self.dest, database="hos", host_label="192.0.2.52", connection="hosxp", lock=self.tmp / "lock", env=self.env)
        return hb.backup(options, now=self.now)

    def files(self):
        return sorted(p.name for p in self.dest.iterdir())

    def test_writes_a_zip_and_log_named_like_the_old_backup(self):
        self.assertEqual(self.run_backup(), 0)
        self.assertEqual(
            self.files(),
            ["MySQL_backup_192.0.2.52_hos_20261209000104.ZIP", "MySQL_backup_192.0.2.52_hos_20261209000104_log.txt"],
        )
        with zipfile.ZipFile(str(self.dest / self.files()[0])) as archive:
            self.assertEqual(archive.namelist(), ["hos.sql"])
            self.assertIn(b"-- Dump completed", archive.read("hos.sql"))
        log = (self.dest / self.files()[1]).read_text()
        self.assertIn("Backup Process Start", log)
        self.assertIn("gtid_slave_pos 0-1-42", log)
        self.assertIn("Backup Process Complete", log)

    def test_dumps_one_consistent_snapshot_without_stopping_replication(self):
        self.run_backup()
        args = (self.tmp / "args").read_text()
        self.assertIn("--single-transaction", args)
        self.assertIn("--routines", args)
        self.assertNotIn("--dump-slave", args)
        self.assertTrue(args.endswith("hos"))

    def test_a_failed_dump_leaves_no_zip_and_says_failed(self):
        self.assertEqual(self.run_backup(FAKE_DUMP_EXIT="2"), 1)
        names = self.files()
        self.assertFalse([n for n in names if n.endswith(".ZIP")])
        self.assertFalse([n for n in names if n.startswith(".")], "temporary file must be removed")
        log = (self.dest / names[0]).read_text()
        self.assertIn("FAILED", log)

    def test_a_dump_cut_short_is_not_kept(self):
        self.assertEqual(self.run_backup(FAKE_DUMP_CUT="1"), 1)
        self.assertFalse([n for n in self.files() if n.endswith(".ZIP")])

    def test_an_unhealthy_replica_still_gets_a_backup_but_the_run_reports_it(self):
        code = self.run_backup(FAKE_REPLICA="No\tYes\tNULL\tsynthetic error")
        self.assertEqual(code, 3)
        self.assertTrue([n for n in self.files() if n.endswith(".ZIP")])
        log = next(p for p in self.dest.iterdir() if p.name.endswith("_log.txt")).read_text()
        self.assertIn("WARNING", log)
        self.assertIn("replica", log)

    def test_the_zip_is_written_under_a_hidden_name_until_complete(self):
        seen = []
        original = hb._finish

        def spy(tmp, final):
            seen.append((tmp.name, final.name))
            return original(tmp, final)

        hb._finish = spy
        try:
            self.run_backup()
        finally:
            hb._finish = original
        self.assertTrue(seen[0][0].startswith("."))
        self.assertTrue(seen[0][1].startswith("MySQL_backup_"))

    def test_old_leftover_temporary_files_are_cleaned(self):
        stale = self.dest / ".MySQL_backup_192.0.2.52_hos_20261201000104.ZIP.part"
        stale.write_text("x")
        old = self.now.timestamp() - 3 * 86400
        os.utime(str(stale), (old, old))
        self.run_backup()
        self.assertFalse(stale.exists())


class ReplicaStateTest(unittest.TestCase):
    def test_reads_the_named_connection(self):
        rows = "Connection_name\tSlave_IO_Running\tSlave_SQL_Running\tSeconds_Behind_Master\tLast_SQL_Error\nhosxp\tYes\tYes\t12\t\n"
        self.assertEqual(hb.replica_state(rows, "hosxp", 300), (True, "IO Yes / SQL Yes, lag 12 s"))

    def test_lag_over_the_limit_or_unknown_is_not_healthy(self):
        head = "Connection_name\tSlave_IO_Running\tSlave_SQL_Running\tSeconds_Behind_Master\tLast_SQL_Error\n"
        self.assertFalse(hb.replica_state(head + "hosxp\tYes\tYes\t900\t\n", "hosxp", 300)[0])
        self.assertFalse(hb.replica_state(head + "hosxp\tYes\tYes\tNULL\t\n", "hosxp", 300)[0])
        self.assertFalse(hb.replica_state(head + "other\tYes\tYes\t0\t\n", "hosxp", 300)[0])


if __name__ == "__main__":
    unittest.main()
