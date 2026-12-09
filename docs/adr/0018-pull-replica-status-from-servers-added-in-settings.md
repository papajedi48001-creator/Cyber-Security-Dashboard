# Pull replica status from servers added in System Settings

- Status: Proposed
- Date: 2026-12-07

The hospital runs a full HOSxP replica on its own server and asked (2026-12-07) for the Portal in Docker to connect to it, show its status on the dashboard, and let an administrator add more replica servers later from a settings menu. ADR 0016 covers replicas that push reports with the Replica Reporter; that needs a script, a token and a firewall opening on each host. Replicas configured by environment variables (ADR 0009, ADR 0010) need a restart to change.

## Decision

- System Settings gets a "เครื่อง replica" page (`config.manage` only). An administrator adds a server with a display name, host, port, a monitor account, its password and the replication connection name. Servers can be edited, stopped ("หยุดตรวจ") and started again. There is no delete, so the audit history of a server stays readable.
- The password is encrypted with `SETTINGS_ENCRYPTION_KEY` (ADR 0014), is write-only, and never appears in views, logs or audit records. Without the key nothing can be saved or checked.
- The worker reads the list on every run (every 5 minutes), connects with the monitor account, runs `SHOW ALL REPLICAS STATUS`, and disconnects. The account has `SLAVE MONITOR` only, restricted to the address the replica sees for the Portal, so it cannot read table data.
- Results are stored as `ReplicaCheck` rows named `replica-server:<id>` and evaluated like the GDCC replicas: healthy, lagging (over 300 seconds or unknown), broken, unreachable; no check within 15 minutes is unknown, never healthy. Two bad checks in a row open a P3 `replica_health` incident titled with the server's name.
- The MariaDB Replica page shows one card per enabled server above the Replica Reporter pairs, and the module's overview tile counts both.
- "ทดสอบการเชื่อมต่อ" reads the status once with the saved values and is audited. The Portal has no control that starts, stops or promotes replication.
- The cycle belongs to the MariaDB Replica module (`db-replica`); turning the module off stops the checks.

## Consequences

- The Portal makes an outbound MariaDB connection to each server, so each replica must accept TCP 3306 from the Portal host only (firewall and account host).
- Changing or adding a server needs no restart.
- A wrong `SETTINGS_ENCRYPTION_KEY` makes the stored passwords unreadable; the checks then fail and show as unreachable until the password is entered again.
