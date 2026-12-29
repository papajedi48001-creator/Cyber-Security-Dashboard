#!/bin/bash
# Any HOSxP replica with connection 'hosxp' (first replica and replica2): make the ignore list survive restarts.
# Found in the lab (MariaDB 10.11.14): "hosxp.replicate_wild_ignore_table" in my.cnf shows in SHOW SLAVE STATUS
# after a restart but does NOT filter; the first write to test.% then stops replication
# ("Table 'test.tmpdata' doesn't exist"). Only SET GLOBAL under default_master_connection works.
# So: skip_slave_start, and after every start of mariadb.service set the list and start 'hosxp'.
# Run:  sudo bash hosxp-filter-install.sh        Safe to run again.
set -euo pipefail
. "$(dirname "$0")/r2-common.sh"
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
CNF_DIR=/etc/my.cnf.d; [ -d /etc/mysql/mariadb.conf.d ] && CNF_DIR=/etc/mysql/mariadb.conf.d
printf '[mariadb]\n# hosxp-replication-start sets the ignore list, then starts the connection.\nskip_slave_start = ON\n' > "$CNF_DIR/63-hosxp-start.cnf"
cat > /usr/local/sbin/hosxp-replication-start <<SH
#!/bin/bash
# Written by hosxp-filter-install.sh. Runs after mariadb.service starts.
LIST='$R2_IGNORE_LIST'
for i in \$(seq 1 30); do mariadb -N -e 'SELECT 1' >/dev/null 2>&1 && break; sleep 2; done
mariadb -N -e "SHOW ALL SLAVES STATUS" | grep -q . || { echo "no replication connection yet"; exit 0; }
mariadb -e "STOP SLAVE 'hosxp'; SET @@default_master_connection='hosxp'; SET GLOBAL replicate_wild_ignore_table='\$LIST'; SET @@default_master_connection=''; START SLAVE 'hosxp';"
echo "hosxp: ignore list set, replication started"
SH
chmod 755 /usr/local/sbin/hosxp-replication-start
mkdir -p /etc/systemd/system/mariadb.service.d
printf '[Service]\nExecStartPost=-/usr/local/sbin/hosxp-replication-start\n' > /etc/systemd/system/mariadb.service.d/hosxp-replication-start.conf
systemctl daemon-reload
echo "OK: after every MariaDB start the ignore list is set and 'hosxp' is started."
