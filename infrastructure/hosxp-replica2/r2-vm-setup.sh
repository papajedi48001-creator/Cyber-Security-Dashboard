#!/bin/bash
# replica2 VM: data disk + MariaDB 10.11 for a second read-only copy of HOSxP-Master.
# Same settings as the first replica (r154-vm-setup.sh) except server_id and relay log name.
# Run inside the new VM:  sudo bash r2-vm-setup.sh /dev/sdb
#   /dev/sdb = the empty data disk of the VM (check with lsblk). It is formatted ONLY if it is empty.
# SERVER_ID (default 1002) must differ from the master (1), GDCC (1001) and the first replica (154).
# Safe to run again.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
DISK=${1:-}; [ -b "$DISK" ] || { echo "usage: sudo bash $0 /dev/sdX  (the empty data disk)"; lsblk; exit 1; }
. /etc/os-release
SERVER_ID=${SERVER_ID:-1002}
case "$SERVER_ID" in 1|154|1001) echo "server_id $SERVER_ID is taken"; exit 1;; esac
log() { echo "== $*"; }

log "1. data disk $DISK -> /var/lib/mysql (XFS, noatime)"
if ! blkid "$DISK" >/dev/null 2>&1; then
  [ -z "$(lsblk -no MOUNTPOINT "$DISK" | tr -d ' \n')" ] || { echo "$DISK is in use"; exit 1; }
  case "$ID" in ubuntu|debian) apt-get install -y xfsprogs >/dev/null;; *) dnf install -y xfsprogs >/dev/null;; esac
  mkfs.xfs -L mysqldata "$DISK"
elif [ "$(blkid -o value -s LABEL "$DISK")" != mysqldata ]; then
  echo "$DISK already has data and is not the mysqldata disk; refusing to format"; exit 1
fi
mkdir -p /var/lib/mysql
grep -q 'LABEL=mysqldata' /etc/fstab || echo 'LABEL=mysqldata /var/lib/mysql xfs defaults,noatime 0 0' >> /etc/fstab
systemctl daemon-reload; mountpoint -q /var/lib/mysql || mount /var/lib/mysql
df -h /var/lib/mysql | tail -1

log "2. MariaDB 10.11 (same major version as .254)"
if ! command -v mariadbd >/dev/null; then
  case "$ID" in ubuntu|debian) apt-get update -q; apt-get install -y curl ca-certificates pigz zstd;;
               *) dnf install -y curl zstd;; esac
  curl -LsS https://r.mariadb.com/downloads/mariadb_repo_setup | bash -s -- --mariadb-server-version=mariadb-10.11 --skip-maxscale
  case "$ID" in ubuntu|debian) DEBIAN_FRONTEND=noninteractive apt-get install -y mariadb-server mariadb-backup;;
               *) dnf install -y MariaDB-server MariaDB-backup;; esac
fi
# ncat receives the clone stream from the first replica (r2-clone-receive.sh).
command -v openssl >/dev/null || case "$ID" in ubuntu|debian) apt-get install -y openssl;; *) dnf install -y openssl;; esac
command -v ncat >/dev/null || case "$ID" in ubuntu|debian) apt-get install -y ncat;; *) dnf install -y nmap-ncat;; esac
mariadbd --version

log "3. config"
CNF_DIR=/etc/my.cnf.d; [ -d /etc/mysql/mariadb.conf.d ] && CNF_DIR=/etc/mysql/mariadb.conf.d
RAM_GB=$(free -g | awk '/^Mem:/{print $2}')
# Small VMs (under 32 GB): smaller share for the buffer pool and a 1 GB MyISAM key buffer, so the two fit in RAM.
if [ "$RAM_GB" -ge 32 ]; then BP=$(( RAM_GB * 72 / 100 )); KB=4; else BP=$(( RAM_GB * 55 / 100 )); KB=1; fi
[ "$BP" -ge 1 ] || BP=1
cat > "$CNF_DIR/60-hosxp-replica.cnf" <<CNF
# replica2: read-only replica of HOSxP-Master. Written by r2-vm-setup.sh.
[mariadb]
datadir            = /var/lib/mysql
server_id          = ${SERVER_ID}
read_only          = ON
gtid_strict_mode   = ON
relay_log          = r2-relay
relay_log_recovery = ON
log_slave_updates  = OFF
skip_name_resolve  = ON
# Must match the master. lower_case_table_names is fixed when the data directory is created.
lower_case_table_names = 1
character_set_server   = tis620
collation_server       = tis620_thai_ci
sql_mode               = NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION
# Some old HOSxP tables (e.g. opdscreen) are wider than strict mode allows: ERROR 1118 on load.
innodb_strict_mode     = OFF
# All databases of the master (connection 'hosxp'); ignore list is added by r2-clone-receive.sh.
# Sized for ${RAM_GB} GB RAM.
innodb_buffer_pool_size        = ${BP}G
innodb_log_file_size           = 4G
innodb_flush_log_at_trx_commit = 2
innodb_flush_method            = O_DIRECT
innodb_io_capacity             = 2000
key_buffer_size                = ${KB}G
max_allowed_packet             = 1G
table_open_cache               = 16000
table_definition_cache         = 16000
open_files_limit               = 65535
slave_parallel_threads         = 8
slave_parallel_mode            = optimistic
CNF
mkdir -p /etc/systemd/system/mariadb.service.d
printf '[Service]\nLimitNOFILE=65535\nTimeoutStartSec=0\n' > /etc/systemd/system/mariadb.service.d/limits.conf
systemctl daemon-reload

log "4. data directory with lower_case_table_names=1"
LCN=$(mariadb -N -e "SELECT @@lower_case_table_names" 2>/dev/null || echo none)
if [ "$LCN" != 1 ]; then
  [ ! -d /var/lib/mysql/hos ] || { echo "/var/lib/mysql/hos exists; not touching the data directory. Send this to Claude"; exit 2; }
  if [ -n "$(mariadb -N -e "SHOW DATABASES LIKE 'hos'" 2>/dev/null)" ]; then echo "hos exists but lower_case_table_names=$LCN; stop and send this to Claude"; exit 2; fi
  systemctl stop mariadb 2>/dev/null || true
  find /var/lib/mysql -mindepth 1 -delete
  mariadb-install-db --user=mysql --datadir=/var/lib/mysql --skip-test-db >/dev/null
  chown -R mysql:mysql /var/lib/mysql
fi
command -v restorecon >/dev/null && restorecon -R /var/lib/mysql || true
systemctl enable --now mariadb
mariadb -e "SELECT @@version, @@server_id, @@lower_case_table_names, @@character_set_server, @@innodb_strict_mode, @@innodb_buffer_pool_size/1073741824 AS bp_gb, @@read_only\G"
echo; echo "DONE. MariaDB is ready (server_id $SERVER_ID). Next: r2-clone-receive.sh copies the data from the first replica."
