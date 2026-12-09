#!/usr/bin/env bash
# GDCC VM (ADR 0017): a read-only SFTP account hosxp-restore for downloading HOSxP backup ZIPs.
# Run as root after copying hosxp_offsite.py and the operator's public key to /tmp:
#   restore-account-setup.sh /tmp/gdcc_restore.pub <hospital source address, e.g. 203.0.113.10>
# The account: key login only, from the hospital address only, SFTP read-only (-R) chrooted to
# /srv/secure/hosxp-backups. It cannot write, delete, open a shell or forward ports. The store job
# then writes stored files as 0640 root:hosxp-restore. A production change: needs hospital approval.
set -euo pipefail
KEY_FILE="${1:?ต้องระบุไฟล์ public key}"
FROM="${2:?ต้องระบุ IP ขาออกของโรงพยาบาล}"
[[ "$FROM" =~ ^[0-9a-fA-F:.,/]+$ ]] || { echo "IP ไม่ถูกรูปแบบ" >&2; exit 1; }
[ -f /tmp/hosxp_offsite.py ] || { echo "ไม่พบ /tmp/hosxp_offsite.py" >&2; exit 1; }
STORE=/srv/secure/hosxp-backups
UNIT=/etc/systemd/system/hosxp-offsite-store.service
SSHD=/etc/ssh/sshd_config.d/20-hosxp-upload.conf

getent group hosxp-restore >/dev/null || groupadd --system hosxp-restore
id hosxp-restore >/dev/null 2>&1 || useradd -m -g hosxp-restore -s /sbin/nologin hosxp-restore
usermod -p '*' hosxp-restore
install -d -m 700 -o hosxp-restore -g hosxp-restore /home/hosxp-restore/.ssh
printf 'from="%s",restrict %s\n' "$FROM" "$(tr -d '\r' < "$KEY_FILE" | head -1)" > /home/hosxp-restore/.ssh/authorized_keys
chown hosxp-restore:hosxp-restore /home/hosxp-restore/.ssh/authorized_keys
chmod 600 /home/hosxp-restore/.ssh/authorized_keys
restorecon -R /home/hosxp-restore/.ssh

# The chroot must stay root-owned and not group-writable; the group may only list and read.
chown root:hosxp-restore "$STORE" && chmod 750 "$STORE"
find "$STORE" -maxdepth 1 -type f \( -name 'MySQL_backup_*' \) -exec chown root:hosxp-restore {} + -exec chmod 640 {} +

install -m 755 /tmp/hosxp_offsite.py /opt/hosxp-offsite/hosxp_offsite.py
grep -q -- '--reader-group' "$UNIT" || sed -i 's|^\(ExecStart=.*hosxp_offsite.py store .*\)$|\1 --reader-group hosxp-restore|' "$UNIT"
systemctl daemon-reload

if ! grep -q "Match User hosxp-restore" "$SSHD"; then
  cp "$SSHD" "$SSHD.bak-restore"
  printf '%s\n' "" "# Read-only download of backup ZIPs (ADR 0017)." "Match User hosxp-restore" \
    "    ForceCommand internal-sftp -R" "    ChrootDirectory $STORE" "    AllowTcpForwarding no" \
    "    PermitTTY no" "    X11Forwarding no" >> "$SSHD"
fi
if ! sshd -t; then mv "$SSHD.bak-restore" "$SSHD"; echo "sshd config ผิด คืนค่าเดิมแล้ว" >&2; exit 1; fi
systemctl reload sshd
rm -f "$SSHD.bak-restore" /tmp/hosxp_offsite.py "$KEY_FILE"

echo "== ตรวจผล"
grep -c -- '--reader-group hosxp-restore' "$UNIT"
ls -l "$STORE" | head -5
sshd -T -C user=hosxp-restore,host=x,addr="${FROM%%[,/]*}" | grep -iE '^(forcecommand|chrootdirectory|allowtcpforwarding) '
