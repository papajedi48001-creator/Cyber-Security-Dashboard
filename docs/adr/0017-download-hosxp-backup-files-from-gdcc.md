# Download HOSxP backup files from GDCC

- Status: Proposed
- Date: 2026-12-02

The hospital administrator asked (2026-12-02) to download a HOSxP backup ZIP from GDCC in two ways: a command to copy and run, and a download button on the Backup files page like any other file. ADR 0011 keeps every backup file out of the Portal's reach: `portal-ops` cannot see them and the store job makes each stored file root-only (`0600`). Each ZIP is the whole HOSxP database, about 35 GB, so this ADR changes who can read patient data and needs the hospital's approval before anything is set up.

## Decision

- **One read-only account on GDCC.** A new SFTP-only account `hosxp-restore`, key login only, chrooted to `/srv/secure/hosxp-backups` (made `750 root:hosxp-restore`) with `internal-sftp -R`, so it can only list and read. The store job writes stored files as `0640 root:hosxp-restore` instead of `0600 root:root`. The account cannot write, delete, open a shell or forward ports, and sshd allows it only from the hospital's address. The inbox, `ops/` and the replica stay out of its reach.
- **Command (A).** Each file's menu shows an `sftp` command for the operator to run on the machine that should hold the copy, with the operator's own `hosxp-restore` key. The host comes from Portal configuration, never from git. The file goes from GDCC straight to that machine; the Portal never handles it. The command also checks the SHA-256 sidecar after the copy.
- **Browser download (B).** Only a Security Administrator sees the button. Each download needs a reason, a fresh MFA check (within 5 minutes) and, when the hospital sets `GDCC_DOWNLOAD_REQUIRES_APPROVAL=true`, a second Security Administrator's approval. The Portal then streams the file from GDCC through `hosxp-restore` to that browser session only, one download at a time, for one hour. Every request, approval, start, finish and byte count is audited and raises a P4 notice. The Portal keeps no copy on its own disk.
- The NAS in the hospital keeps 15 sets and is the first place to restore from. GDCC downloads are for when the NAS copy is lost or damaged.

## Consequences

- B puts a key that can read every patient backup on the Portal server. Anyone who takes over the Portal server or a Security Administrator session with MFA can take the whole HOSxP database. The approval switch, MFA check, audit and notice make this visible and slower, not impossible. A alone avoids this risk; the hospital may approve A and leave B off (`GDCC_DOWNLOAD_ENABLED` unset).
- A 35 GB download over the GDCC link takes hours and competes with the nightly upload and the replica. Downloads should run outside 22:00–06:00.
- Creating `hosxp-restore`, its keys, the bind mount and the store job change on the GDCC VM are production changes that need hospital approval. This repository only prepares them.
- ADR 0011 still holds for `portal-ops`, requests and deletion; this ADR only adds reading.
