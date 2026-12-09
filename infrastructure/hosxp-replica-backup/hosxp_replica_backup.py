#!/usr/bin/env python3
"""Nightly HOSxP backup taken from the replica instead of the master.

Runs on the replica server (root, unix-socket login, so no password is stored).
It replaces the BMS backup task that dumped the master from a Windows server.

- Dumps one database with mariadb-dump --single-transaction: one consistent
  InnoDB snapshot, while replication keeps running (no STOP REPLICA, so the
  replica does not fall behind during the dump).
- Streams the dump into a ZIP (one entry, <database>.sql, ZIP64) in the same
  NAS folder and with the same file names as before:
      MySQL_backup_<host>_<db>_<YYYYMMDDHHMMSS>.ZIP
      MySQL_backup_<host>_<db>_<YYYYMMDDHHMMSS>_log.txt
  so the GDCC upload, the NAS retention task and the Portal keep working.
- The ZIP is written under a hidden name (.<name>.part) and renamed only when
  the dump ended with "-- Dump completed" and the ZIP directory reads back.
  A failed or cut-short dump leaves no ZIP, and the log says FAILED.
- Before dumping it records the replica's state and GTID position in the log.
  A stopped or lagging replica still gets a backup (old data is better than
  none), but the run exits 3 so systemd shows it as failed.

Exit codes: 0 ok, 1 backup failed, 2 another run is active, 3 backup made but
the replica was not healthy. Standard library only; Python 3.6 and later.
"""
import argparse
import contextlib
import datetime as dt
import fcntl
import os
import pathlib
import subprocess
import sys
import tempfile
import zipfile

CHUNK = 4 * 1024 * 1024
COMPLETED_MARK = b"-- Dump completed"
STALE_PART_SECONDS = 2 * 86400
DUMP_ARGS = [
    "--single-transaction",
    "--quick",
    "--routines",
    "--events",
    "--triggers",
    "--hex-blob",
    "--max-allowed-packet=1G",
]


class Options:
    def __init__(self, dest, database="hos", host_label="replica", connection="hosxp", max_lag=300, lock=None, env=None):
        self.dest = pathlib.Path(dest)
        self.database = database
        self.host_label = host_label
        self.connection = connection
        self.max_lag = max_lag
        self.lock = pathlib.Path(lock) if lock else pathlib.Path("/run/hosxp-replica-backup.lock")
        self.env = env


class Log:
    """Appends "YYYY-MM-DD HH:MM:SS.mmm>message" lines, like the BMS log, flushed at once."""

    def __init__(self, path):
        self.path = path

    def __call__(self, message):
        stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        with open(str(self.path), "a", encoding="utf-8") as handle:
            handle.write("{}>{}\n".format(stamp, message))


def replica_state(rows, connection, max_lag):
    """(healthy, description) for one connection of SHOW ALL SLAVES STATUS in --batch output."""
    lines = [line.split("\t") for line in rows.strip().splitlines()]
    if len(lines) < 2:
        return False, "no replication status"
    head = lines[0]
    for values in lines[1:]:
        row = dict(zip(head, values))
        if row.get("Connection_name", "") != connection:
            continue
        io, sql, lag = row.get("Slave_IO_Running"), row.get("Slave_SQL_Running"), row.get("Seconds_Behind_Master")
        text = "IO {} / SQL {}, lag {}".format(io, sql, "unknown" if lag in (None, "", "NULL") else lag + " s")
        error = (row.get("Last_SQL_Error") or "").strip()
        if error:
            text += ", error: " + error[:200]
        healthy = io == "Yes" and sql == "Yes" and lag not in (None, "", "NULL") and int(lag) <= max_lag
        return healthy, text
    return False, "connection {!r} not found".format(connection)


def _query(sql, env):
    result = subprocess.run(["mariadb", "--batch", "-e", sql], stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, check=False)
    return result.stdout.decode("utf-8", "replace") if result.returncode == 0 else ""


def _finish(tmp, final):
    os.replace(str(tmp), str(final))


def _clean_stale_parts(dest, now):
    for part in dest.glob(".MySQL_backup_*.part"):
        with contextlib.suppress(OSError):
            if now.timestamp() - part.stat().st_mtime > STALE_PART_SECONDS:
                part.unlink()


@contextlib.contextmanager
def _single_run(lock):
    handle = open(str(lock), "w")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        yield False
        return
    try:
        yield True
    finally:
        handle.close()


def _dump_to_zip(options, tmp):
    """Streams mariadb-dump into tmp. Returns (ok, detail)."""
    command = ["mariadb-dump"] + DUMP_ARGS + [options.database]
    tail = b""
    size = 0
    # stderr goes to a file, not a pipe, so a chatty dump can never block on a full pipe.
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=errors, env=options.env)
        try:
            with zipfile.ZipFile(str(tmp), "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
                with archive.open(options.database + ".sql", "w", force_zip64=True) as entry:
                    while True:
                        chunk = process.stdout.read(CHUNK)
                        if not chunk:
                            break
                        entry.write(chunk)
                        size += len(chunk)
                        tail = (tail + chunk)[-512:]
        finally:
            process.stdout.close()
            code = process.wait()
        errors.seek(0)
        error = errors.read().decode("utf-8", "replace").strip()
    if code != 0:
        return False, "mariadb-dump exited {}: {}".format(code, error[:500])
    if COMPLETED_MARK not in tail:
        return False, "dump ended without '-- Dump completed' (cut short)"
    try:
        with zipfile.ZipFile(str(tmp)) as archive:
            if not archive.namelist():
                return False, "ZIP is empty"
    except (zipfile.BadZipFile, OSError) as exc:
        return False, "ZIP does not read back: {}".format(exc)
    return True, "dump {:,} bytes, ZIP {:,} bytes".format(size, tmp.stat().st_size)


def backup(options, now=None):
    now = now or dt.datetime.now()
    with _single_run(options.lock) as mine:
        if not mine:
            print("another backup is running", file=sys.stderr)
            return 2
        stem = "MySQL_backup_{}_{}_{}".format(options.host_label, options.database, now.strftime("%Y%m%d%H%M%S"))
        final = options.dest / (stem + ".ZIP")
        tmp = options.dest / ("." + stem + ".ZIP.part")
        log = Log(options.dest / (stem + "_log.txt"))
        _clean_stale_parts(options.dest, now)
        log("Backup Process Start (replica backup, database {})".format(options.database))
        healthy, state = replica_state(_query("SHOW ALL SLAVES STATUS", options.env), options.connection, options.max_lag)
        log("Replica {}: {}".format(options.connection, state))
        if not healthy:
            log("WARNING replica is not healthy: this backup may hold old data")
        gtid = _query("SELECT @@gtid_slave_pos", options.env).strip().splitlines()
        log("gtid_slave_pos {}".format(gtid[-1] if gtid else "unknown"))
        try:
            ok, detail = _dump_to_zip(options, tmp)
        except Exception as exc:  # noqa: BLE001 - any failure must leave no partial ZIP
            ok, detail = False, "{}: {}".format(type(exc).__name__, exc)
        if not ok:
            with contextlib.suppress(OSError):
                tmp.unlink()
            log("Backup Process FAILED: " + detail)
            return 1
        _finish(tmp, final)
        log("Backup Process Complete: {} -> {}".format(detail, final.name))
        return 0 if healthy else 3


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dest", required=True, help="NAS folder, e.g. /mnt/hosxp-backup/HOSxP_Backup_Daily")
    parser.add_argument("--database", default="hos")
    parser.add_argument("--host-label", required=True, help="name used in file names, e.g. this server's IP")
    parser.add_argument("--connection", default="hosxp", help="replication connection name")
    parser.add_argument("--max-lag", type=int, default=300)
    args = parser.parse_args(argv)
    if not os.path.ismount(str(pathlib.Path(args.dest).parent)) and not os.path.ismount(args.dest):
        print("destination is not on a mounted NAS share: " + args.dest, file=sys.stderr)
        return 1
    return backup(Options(args.dest, args.database, args.host_label, args.connection, args.max_lag))


if __name__ == "__main__":
    sys.exit(main())
