# Monitor the in-hospital HOSxP replica on the Portal

- Status: Proposed
- Date: 2026-12-04

The hospital built a second, full replica of the HOSxP MariaDB on its own Proxmox server inside the hospital (2026-12-04). Unlike the GDCC copy of ADR 0010, it follows every HOSxP database, not only `hos`, through one named replication connection (`hosxp`). It holds patient data, but the data never leaves the hospital network. The hospital asked for its status on the Portal dashboard next to the GDCC replicas.

## Decision

- The Portal watches this replica the same way as the GDCC replicas (ADR 0009, ADR 0010): the worker runs `SHOW ALL REPLICAS STATUS` every 5 minutes with a monitor-only account that has the `SLAVE MONITOR` privilege and nothing else, restricted to the Portal server's address. It reads replication status only, never table data.
- It has its own setting, `HOSXP_LOCAL_REPLICA_MONITOR_URL`, because it is a different server from the GDCC replica. `HOSXP_LOCAL_REPLICA_CONNECTION` names the connection and defaults to `hosxp`. Nothing is monitored and no card is shown while the URL is unset.
- Its checks and incidents use the source name `hosxp-local-replica`, so they never mix with `hosxp-db-replica` on GDCC. Titles and cards name the site ("ในโรงพยาบาล" or "ที่ GDCC").
- The Overview board gets one "Replica ฐานข้อมูล" tile covering every listed replica. A replica that is not configured or has no check in 15 minutes makes the tile "ไม่ทราบสถานะ", never "ปกติ".
- The Portal adds no controls for this replica: no start, stop, failover or promote.

## Consequences

- The monitor account's password lives in the Portal environment file only, like the GDCC one, and is never echoed in errors or logs.
- Two consecutive bad checks (10 minutes) open a P3 `replica_health` incident, as for the GDCC replicas.
- The replica copies mistakes and deletions immediately; it does not replace HOSxP backups.
