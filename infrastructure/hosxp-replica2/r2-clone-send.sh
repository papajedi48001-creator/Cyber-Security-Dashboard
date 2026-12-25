#!/bin/bash
# First replica (VM HOSxP-Replica): stream a mariabackup copy of all its data to the replica2 VM.
# HOSxP-Master is not touched. Replication on this replica keeps running; mariabackup pauses its
# writes only while it copies the non-InnoDB (MyISAM) tables, then it catches up by itself.
# Start r2-clone-receive.sh on replica2 FIRST, then here:
#   sudo bash -c 'TARGET_IP=<replica2 VM IP> nohup setsid bash /root/hosxp-replica2/r2-clone-send.sh > /var/log/r2-clone-send.log 2>&1 &'
# Watch:  sudo tail -f /var/log/r2-clone-send.log
# Not systemd-run: on AlmaLinux 9 with SELinux a systemd unit runs mariabackup/mariadbd in the confined
# mysqld_t domain, which then cannot use the socket or the datadir as root ("Permission denied").
set -euo pipefail
. "$(dirname "$0")/r2-common.sh"
TARGET_IP=${TARGET_IP:?set TARGET_IP to the IP of the replica2 VM}
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
command -v mariabackup >/dev/null || { log "mariabackup is missing (dnf install MariaDB-backup)"; exit 1; }
command -v ncat >/dev/null || { (command -v dnf >/dev/null && dnf install -y nmap-ncat) || apt-get install -y ncat; }

ST=$(mariadb -e "SHOW SLAVE 'hosxp' STATUS\G")
grep -q 'Slave_SQL_Running: Yes' <<< "$ST" || { log "replication 'hosxp' is not running here; fix it first"; exit 1; }
HAVE=$(sed -n 's/^ *Replicate_Wild_Ignore_Table: //p' <<< "$ST")
same_list "$HAVE" "$R2_IGNORE_LIST" || { log "ignore list here ($HAVE) differs from R2_IGNORE_LIST ($R2_IGNORE_LIST); send this to Claude"; exit 1; }
if systemctl is-active -q hosxp-replica-backup.service 2>/dev/null; then
  log "the nightly backup is running; start again after it finishes"; exit 1
fi
log "this replica: $(mariadb -N -e "SELECT CONCAT('server_id ', @@server_id, ', gtid_slave_pos ', @@gtid_slave_pos, ', data ', ROUND(SUM(data_length+index_length)/1073741824), ' GB') FROM information_schema.tables")"

TMP=$(mktemp -d /var/tmp/r2-clone.XXXXXX); trap 'rm -rf "$TMP"' EXIT
log "streaming to $TARGET_IP:$R2_PORT (TLS); one to a few hours"
# --slave-info: records this replica's master position (GTID of HOSxP-Master) in xtrabackup_slave_info.
nice -n 10 ionice -c2 -n7 mariabackup --backup --stream=xbstream --target-dir="$TMP" \
    --slave-info --safe-slave-backup --parallel=4 \
  | ncat --ssl --send-only "$TARGET_IP" "$R2_PORT"
log "stream finished; replica2 now prepares the copy and starts replication (see r2-clone-receive there)"
mariadb -e "SHOW SLAVE 'hosxp' STATUS\G" | grep -E 'Slave_IO_Running|Slave_SQL_Running|Seconds_Behind_Master'
