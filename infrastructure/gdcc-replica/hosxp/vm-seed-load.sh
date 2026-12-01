#!/bin/bash
# GDCC VM: load the first copy of hos and start replication connection 'hosxp' (ADR 0010).
# Start detached:  sudo systemd-run --unit=hos-seed-load bash /usr/local/sbin/vm-seed-load.sh
# Watch:           sudo journalctl -u hos-seed-load -f
# Catch-up runs with slave_exec_mode=IDEMPOTENT (the MyISAM log tables were dumped
# without a lock); switch to STRICT once Seconds_Behind_Master reaches 0.
set -euo pipefail
INBOX=${SEED_INBOX:-/srv/secure/sftp/hosxp/inbox}
TUNNEL_PORT=${SEED_TUNNEL_PORT:-3317}
log() { echo "$(date '+%F %T') $*"; }

cd "$INBOX"
NAME=""
for f in hos-seed.sql.zst hos-seed.sql.gz; do [ -f "$f" ] && NAME=$f && break; done
[ -n "$NAME" ] && [ -f "$NAME.sha256" ] && [ -f hos-seed.gtid ] || { log "seed files not complete in $INBOX"; exit 1; }
GTID=$(cat hos-seed.gtid)
[[ "$GTID" =~ ^[0-9]+-[0-9]+-[0-9]+(,[0-9]+-[0-9]+-[0-9]+)*$ ]] || { log "bad GTID '$GTID'"; exit 1; }
log "checking SHA-256 of $NAME"
sha256sum -c --quiet "$NAME.sha256"
if [ -n "$(mariadb -N -e "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='hos'")" ]; then
  log "database hos already exists on the replica; drop it first if a reload is intended"; exit 1
fi
case "$NAME" in *.zst) DECOMP=(zstd -dc);; *) DECOMP=(gzip -dc);; esac

log "loading $NAME (several hours)"
"${DECOMP[@]}" "$NAME" | mariadb --default-character-set=binary --max-allowed-packet=1G
log "load done; tables in hos: $(mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='hos'")"

PASS=$(cat /root/.hosxp-repl.pass)
# replicate_log tables are left out of the seed; ignore them for connection 'hosxp'
# now and after restarts (the unprefixed filters in replica.cnf belong to the default connection).
# Tables the dump had to skip (listed in hos-seed.skip) are ignored as well.
IGNORE_LIST="hos.replicate_log%"
# Exact names too: MariaDB checks replicate_wild_do_table (hos.%) before the wild
# ignore list, so only replicate_ignore_table can keep these tables out.
EXACT_IGNORE="hos.replicate_log${HOSXP_EXTRA_IGNORE:+,$HOSXP_EXTRA_IGNORE}"
# Renamed copies such as hos.replicate_log_old_<date> go in HOSXP_EXTRA_IGNORE (comma list).
if [ -f hos-seed.skip ]; then
  while read -r t; do
    if [[ "$t" =~ ^[A-Za-z0-9_]+$ ]]; then IGNORE_LIST="$IGNORE_LIST,hos.$t"; EXACT_IGNORE="$EXACT_IGNORE,hos.$t"; fi
  done < hos-seed.skip
fi
log "replication 'hosxp' will ignore: $IGNORE_LIST"
printf '[mariadb]\nhosxp.replicate_wild_do_table = hos.%%\nhosxp.replicate_wild_ignore_table = %s\nhosxp.replicate_ignore_table = %s\n' "$IGNORE_LIST" "$EXACT_IGNORE" > /etc/my.cnf.d/hosxp-replica.cnf
mariadb <<SQL
STOP ALL SLAVES;
SET GLOBAL gtid_slave_pos = '$GTID';
CHANGE MASTER 'hosxp' TO MASTER_HOST='127.0.0.1', MASTER_PORT=$TUNNEL_PORT, MASTER_USER='repl_gdcc',
  MASTER_PASSWORD='$PASS', MASTER_USE_GTID=slave_pos, MASTER_CONNECT_RETRY=30;
SET @@default_master_connection = 'hosxp';
-- HOSxP also writes other databases (e.g. RCMDB); the replica holds only hos.
SET GLOBAL replicate_wild_do_table = 'hos.%';
SET GLOBAL replicate_wild_ignore_table = '$IGNORE_LIST';
SET GLOBAL replicate_ignore_table = '$EXACT_IGNORE';
SET @@default_master_connection = '';
SET GLOBAL slave_exec_mode = 'IDEMPOTENT';
START SLAVE 'hosxp';
SQL
sleep 20
mariadb -e "SHOW SLAVE 'hosxp' STATUS\G" | grep -E 'Slave_IO_Running|Slave_SQL_Running|Seconds_Behind_Master|Gtid_IO_Pos|Last_.*Error'
log "replication 'hosxp' started from $GTID (IDEMPOTENT catch-up)"
