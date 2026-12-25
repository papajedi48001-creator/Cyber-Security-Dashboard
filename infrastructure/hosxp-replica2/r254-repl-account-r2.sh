#!/bin/bash
# HOSxP-Master: replication account for the replica2 VM: repl_r2 (REPLICATION SLAVE only).
# No dump account: replica2 copies its data from the first replica, not from the master.
# Run:  sudo bash r254-repl-account-r2.sh <IP of the replica2 VM>     Safe to run again.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
VMIP=${1:-}; [[ "$VMIP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: sudo bash $0 <replica2 VM IP>"; exit 1; }
install -d -m 700 /etc/hosxp-replica
PASSFILE=/etc/hosxp-replica/repl_r2.pass
[ -s "$PASSFILE" ] || ( umask 077; openssl rand -base64 30 | tr -d '/+=\n' | cut -c1-32 > "$PASSFILE" )
PASS=$(cat "$PASSFILE")
mariadb <<SQL
CREATE USER IF NOT EXISTS 'repl_r2'@'$VMIP' IDENTIFIED BY '$PASS';
ALTER USER 'repl_r2'@'$VMIP' IDENTIFIED BY '$PASS';
GRANT REPLICATION SLAVE ON *.* TO 'repl_r2'@'$VMIP';
SQL
mariadb -e "SHOW GRANTS FOR 'repl_r2'@'$VMIP'"
OWNER="${SUDO_USER:-root}"; OWNER_HOME=$(getent passwd "$OWNER" | cut -d: -f6)
( umask 077; printf 'REPL_PASS=%s\n' "$PASS" > "$OWNER_HOME/r2-handoff.txt" ); chown "$OWNER" "$OWNER_HOME/r2-handoff.txt"
echo "OK: repl_r2@$VMIP. Password in $OWNER_HOME/r2-handoff.txt (copy it to the replica2 VM, then delete it here)."
