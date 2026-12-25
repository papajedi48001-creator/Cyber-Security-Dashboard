# Security Operations Delivery Roadmap

This roadmap decomposes the approved design into independently reviewable implementation plans. Execution must follow plan order; a later plan may not bypass the acceptance gate of an earlier plan.

| Order | Plan | Outcome | Approval gate |
|---:|---|---|---|
| 1 | [Foundation and SIEM Migration](./2026-10-08-siem-foundation-and-migration.md) | Evidence-backed FortiSIEM handover, TLS Log Relay, Wazuh all-in-one on a dedicated VM in parallel with FortiSIEM, and tested cutover | Hospital approves handover, measured VM capacity, the second Sophos Syslog destination, and cutover rehearsal |
| 2 | [Security Operations Portal Core](./2026-10-08-security-operations-portal-core.md) | Restricted Portal with local MFA, roles, asset register, incident workflow, audit trail, Wazuh Indexer pull, and P1/P2 notifications | UAT approves role separation, incident workflow, redaction, and audit evidence |
| 3 | [Operational Integrations](./2026-10-08-security-operations-integrations.md) | Backup Evidence, port monitoring with external scan, Cloudflare sampled WAF, Duo Manual Check, and executive reporting | Module UAT confirms data boundaries, notifications, and operational runbooks |
| 4 | [Cloud Backup](./2026-11-10-cloud-backup.md) | Encrypted daily upload of HOSxP backup files and project systems to GDCC, capacity-based pruning, logs and the Portal cloud backup dashboard | Hospital completes the readiness record and approves the Backup Gateway, retention policy and installation; a restore from GDCC passes |
| 5 | [Core Platform, Provider Sign-in and MariaDB Replica](./2026-11-24-core-platform-and-modules.md) | Waritchaphum Security Dashboard with a module registry, System Settings, Provider ID/ThaID sign-in with break-glass, and the read-only MariaDB Replica module | Hospital registers with both providers, confirms MFA and the permission matrix, and approves the Replica Reporter; UAT passes |

| 4 | [GDCC Offsite Backup and Portal Database Replica](./2026-11-26-gdcc-offsite-backup-and-replica.md) | Encrypted restic backups to GDCC, automatic Backup Evidence import, read-only Portal MariaDB replica with health monitoring (ADR 0009) | Hospital approves GDCC network path, binary logging on the Portal MariaDB, and a passed restore drill |

Deferred capabilities are separate changes requiring separate approval: AD/LDAP identity, Duo API connector after entitlement confirmation, EDR Adapter, Backup File Management, and Wazuh scale-out/high availability.

Provider ID Login ([ADR 0012](../../adr/0012-sign-in-with-provider-id-through-membership-portal.md)) is an approved addition to the Portal identity, planned in [Provider ID Sign-in](./2026-12-08-provider-id-sign-in.md). Since [ADR 0021](../../adr/0021-sign-in-with-provider-id-directly-like-backoffice.md) it signs in with MOPH ID and Provider ID directly, like BackOffice ([plan](./2026-12-25-provider-id-direct.md)); turning it on waits for the callback registration on the MOPH ID client and the hospital's approval of outbound https to the ministry.

