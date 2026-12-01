#!/bin/bash
# GDCC VM: resume a seed load that stopped part-way (01/12: ERROR 1118 at line 91218178).
# Restarts from the start of the table whose statement failed, re-sending the dump's
# session header first; then starts replication exactly as vm-seed-load.sh does.
# Run: systemd-run --unit=hos-seed-resume bash /usr/local/sbin/vm-seed-resume.sh
set -euo pipefail
INBOX=/srv/secure/sftp/hosxp/inbox; TUNNEL_PORT=3317; NAME=hos-seed.sql.gz
FAILED_LINE=${FAILED_LINE:-91218178}
log() { echo "$(date '+%F %T') $*"; }
cd "$INBOX"
GTID=$(cat hos-seed.gtid)
[[ "$GTID" =~ ^[0-9]+-[0-9]+-[0-9]+(,[0-9]+-[0-9]+-[0-9]+)*$ ]] || { log "bad GTID '$GTID'"; exit 1; }
log "finding the table that failed (reads the dump up to line $FAILED_LINE)"
set +o pipefail
FIRST=$(gzip -dc "$NAME" | grep -n -m1 '^-- Table structure for table' | cut -d: -f1)
START=$(gzip -dc "$NAME" | head -n "$FAILED_LINE" | grep -n '^-- Table structure for table' | tail -1)
set -o pipefail
START_LINE=${START%%:*}; TABLE=${START#*:}
[ -n "$FIRST" ] && [ -n "$START_LINE" ] && [ "$START_LINE" -gt "$FIRST" ] || { log "could not find resume point"; exit 1; }
log "header lines 1-$((FIRST-1)); resuming at line $START_LINE: $TABLE"
log "loading from there (several hours)"
set +o pipefail
{ gzip -dc "$NAME" | head -n $((FIRST-1)); gzip -dc "$NAME" | tail -n +"$START_LINE"; } \
  | mariadb --default-character-set=binary --max-allowed-packet=1G
RC=${PIPESTATUS[1]}
set -o pipefail
[ "$RC" = 0 ] || { log "load failed (mariadb exit $RC)"; exit 1; }
log "load done; tables in hos: $(mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='hos'")"

PASS=$(cat /root/.hosxp-repl.pass)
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
