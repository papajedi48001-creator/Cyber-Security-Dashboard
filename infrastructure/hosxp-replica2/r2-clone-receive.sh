#!/bin/bash
# replica2 VM: receive the mariabackup stream from the first replica into an EMPTY MariaDB, prepare it,
# then start replication 'hosxp' straight from HOSxP-Master at the GTID the copy was taken at.
# Needs: r2-vm-setup.sh done, /root/.r2-repl.pass (from r2-handoff.txt), no database hos yet.
# Start this FIRST (it waits for the sender):
#   sudo bash -c 'SOURCE_IP=<first replica IP> MASTER_IP=<HOSxP-Master IP> nohup setsid bash /root/hosxp-replica2/r2-clone-receive.sh > /var/log/r2-clone.log 2>&1 &'
# Watch:  sudo tail -f /var/log/r2-clone.log
# Not systemd-run: see r2-clone-send.sh (SELinux confines mariabackup/mariadbd started from a unit).
set -euo pipefail
. "$(dirname "$0")/r2-common.sh"
SOURCE_IP=${SOURCE_IP:?set SOURCE_IP to the IP of the first replica}
MASTER_IP=${MASTER_IP:?set MASTER_IP to the IP of HOSxP-Master}
MASTER_PORT=${MASTER_PORT:-3306}
DATADIR=${DATADIR:-/var/lib/mysql}
SERVICE=${SERVICE:-mariadb}
MIN_FREE_GB=${MIN_FREE_GB:-400}
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }

# Password from the handoff file made on the master (moved to /root, then shredded).
for f in /root/r2-handoff.txt /home/*/r2-handoff.txt; do
  [ -f "$f" ] || continue
  P=$(sed -n 's/^REPL_PASS=//p' "$f"); [ ${#P} -ge 20 ] && ( umask 077; printf '%s' "$P" > /root/.r2-repl.pass )
  shred -u "$f"
done
[ -s /root/.r2-repl.pass ] || { log "no replication password: copy r2-handoff.txt from the master first"; exit 1; }
PASS=$(cat /root/.r2-repl.pass)

# A failed earlier run may have left MariaDB stopped with an empty datadir: make a fresh, empty server again.
if ! systemctl is-active -q "$SERVICE" && [ -z "$(ls -A "$DATADIR" 2>/dev/null)" ]; then
  log "datadir is empty (earlier run stopped part-way): creating a fresh empty server"
  mariadb-install-db --user=mysql --datadir="$DATADIR" --skip-test-db >/dev/null
  chown -R mysql:mysql "$DATADIR"; command -v restorecon >/dev/null && restorecon -R "$DATADIR" || true
  systemctl start "$SERVICE"
fi
log "checks"
SID=$(mariadb -N -e "SELECT @@server_id")
case "$SID" in 1|154|1001) log "server_id $SID is taken by another server; run r2-vm-setup.sh"; exit 1;; esac
[ "$(mariadb -N -e 'SELECT @@lower_case_table_names')" = 1 ] || { log "lower_case_table_names is not 1; run r2-vm-setup.sh"; exit 1; }
[ -z "$(mariadb -N -e "SHOW DATABASES LIKE 'hos'")" ] || { log "database hos already exists; this script only fills an empty server"; exit 1; }
mariadb -h"$MASTER_IP" -P"$MASTER_PORT" -urepl_r2 -p"$PASS" -N -e "SELECT CONCAT('master ', @@hostname, ', server_id ', @@server_id)" \
  || { log "cannot log in to $MASTER_IP as repl_r2 (account, IP or firewall)"; exit 1; }
FREE_GB=$(df -BG --output=avail "$DATADIR" | tail -1 | tr -dc 0-9)
[ "$FREE_GB" -ge "$MIN_FREE_GB" ] || { log "only ${FREE_GB} GB free in $DATADIR"; exit 1; }
command -v mbstream >/dev/null && command -v ncat >/dev/null || { log "mbstream or ncat missing; run r2-vm-setup.sh"; exit 1; }

command -v openssl >/dev/null || { log "openssl is missing (dnf install openssl)"; exit 1; }

log "stopping MariaDB and emptying $DATADIR (fresh server, no hos)"
systemctl stop "$SERVICE"
find "$DATADIR" -mindepth 1 -delete

FW=0
if command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
  RULE="rule family=ipv4 source address=$SOURCE_IP port port=$R2_PORT protocol=tcp accept"
  firewall-cmd --add-rich-rule="$RULE" >/dev/null; FW=1   # runtime only, removed below
fi
close_fw() { [ "$FW" = 1 ] && firewall-cmd --remove-rich-rule="$RULE" >/dev/null 2>&1; FW=0; }
trap close_fw EXIT

# Own throw-away certificate: ncat's built-in one uses SHA-1, which AlmaLinux 9 refuses ("invalid digest").
TLS=$(mktemp -d); trap 'close_fw; rm -rf "$TLS"' EXIT
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 2 -subj "/CN=$(hostname)" \
  -keyout "$TLS/key.pem" -out "$TLS/cert.pem" 2>"$TLS/err" || { log "openssl failed: $(cat "$TLS/err")"; exit 1; }
log "waiting for $SOURCE_IP on port $R2_PORT (start r2-clone-send.sh there now)"
ncat --ssl --ssl-cert "$TLS/cert.pem" --ssl-key "$TLS/key.pem" -l --allow "$SOURCE_IP" --recv-only "$R2_PORT" \
  | mbstream -x -C "$DATADIR"
close_fw
[ -f "$DATADIR/xtrabackup_checkpoints" ] || { log "stream incomplete: no xtrabackup_checkpoints"; exit 1; }
log "received $(du -sh "$DATADIR" | cut -f1)"
GTID=$(grep -o "gtid_slave_pos *= *'[^']*'" "$DATADIR/xtrabackup_slave_info" 2>/dev/null | head -1 | sed "s/.*'\(.*\)'/\1/" || true)
[[ "$GTID" =~ ^[0-9]+-[0-9]+-[0-9]+(,[0-9]+-[0-9]+-[0-9]+)*$ ]] || { log "no GTID in xtrabackup_slave_info: $(cat "$DATADIR/xtrabackup_slave_info" 2>/dev/null)"; exit 1; }
log "copy taken at master GTID $GTID"

log "preparing (applies the redo log)"
mariabackup --prepare --target-dir="$DATADIR" --use-memory=4G
chown -R mysql:mysql "$DATADIR"
command -v restorecon >/dev/null && restorecon -R "$DATADIR" || true
# No replication until it is configured below (the copied mysql schema has no master.info).
CNF_DIR=/etc/my.cnf.d; [ -d /etc/mysql/mariadb.conf.d ] && CNF_DIR=/etc/mysql/mariadb.conf.d
printf '[mariadb]\nhosxp.replicate_wild_ignore_table = %s\nslave_exec_mode = STRICT\n' "$R2_IGNORE_LIST" > "$CNF_DIR/61-hosxp-ignore.cnf"
systemctl start "$SERVICE"
mariadb -e "SELECT table_schema, COUNT(*) AS tables FROM information_schema.tables WHERE table_schema NOT IN ('mysql','sys','information_schema','performance_schema') GROUP BY 1"

log "starting replication 'hosxp' from $MASTER_IP at $GTID"
mariadb <<SQL
STOP ALL SLAVES;
SET GLOBAL gtid_slave_pos = '$GTID';
CHANGE MASTER 'hosxp' TO MASTER_HOST='$MASTER_IP', MASTER_PORT=$MASTER_PORT, MASTER_USER='repl_r2',
  MASTER_PASSWORD='$PASS', MASTER_USE_GTID=slave_pos, MASTER_CONNECT_RETRY=30;
SET @@default_master_connection = 'hosxp';
SET GLOBAL replicate_wild_ignore_table = '$R2_IGNORE_LIST';
SET @@default_master_connection = '';
SET GLOBAL slave_exec_mode = 'STRICT';
START SLAVE 'hosxp';
SQL
# The my.cnf ignore list does not filter after a restart (see hosxp-filter-install.sh); set it on every start.
bash "$(dirname "$0")/hosxp-filter-install.sh"
sleep 20
mariadb -e "SHOW SLAVE 'hosxp' STATUS\G" | grep -E 'Slave_IO_Running|Slave_SQL_Running|Seconds_Behind_Master|Gtid_IO_Pos|Replicate_Wild_Ignore|Last_.*Error'
rm -f "$DATADIR"/xtrabackup_* 2>/dev/null || true
log "DONE: replica2 replicates from $MASTER_IP (STRICT). Seconds_Behind_Master falls to 0 as it catches up."
