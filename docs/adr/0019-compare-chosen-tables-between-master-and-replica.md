# Compare chosen tables between master and replica

- Status: Proposed
- Date: 2026-12-07

The hospital asked (2026-12-07) for the dashboard to compare tables between a master and its replica, with the administrator choosing the databases and tables, more than one at a time. Three ways were offered: file sizes from the Replica Reporter, row counts with the largest key, or a nightly `CHECKSUM TABLE`. The hospital chose row counts with the largest key.

## Decision

- System Settings gets a "เทียบตาราง" page (`config.manage` only). An administrator adds a comparison pair: a name, the master and the replica (host, port, account, password each), up to 50 tables as `database.table`, and an interval of 15 to 1440 minutes. Pairs can be edited, stopped and dragged into order; there is no delete. The order is stored with the pairs, applies to everyone, and sets the column order on the MariaDB Replica page.
- Every minute the worker looks for pairs whose interval has passed. For each table it reads the master's auto-increment primary key column (integer types only) from `information_schema`, then runs `SELECT COUNT(*)` and `MAX(key)` on both sides at the same time. Each connection sets `max_statement_time = 60`, so a slow count is stopped by the server. A pair is marked as run before it starts, so a failure waits a full interval instead of retrying.
- Table and column names must be plain identifiers (`[A-Za-z0-9_$]`) and are quoted; nothing else from the form reaches SQL.
- Only numbers are stored (`TableCompareResult`): row counts, the largest auto-increment key and short error text with URLs and credentials removed. A key that is not an auto-increment integer, such as a patient number, is never read.
- States: match (same rows and key), behind (replica has fewer rows and an older key: normal while it lags), mismatch (replica has more rows or a newer key), error, and stale when there is no result within two intervals plus five minutes. Stale is never shown as a match. On the overview tile a mismatch asks for a check and an error or stale result is unknown; comparisons open no incidents.
- The accounts need `SELECT` on exactly the chosen tables, restricted to the Portal's address. Passwords are encrypted with `SETTINGS_ENCRYPTION_KEY` and are write-only.

## Consequences

- The comparison account can read the rows of the chosen tables if it is misused. Creating it on a production master is a production change that needs hospital approval; grant table by table, never `*.*`.
- `COUNT(*)` on a large InnoDB table scans an index and loads the master. The 60-second cap, a long interval and choosing only key tables keep that bounded.
- The two counts are taken at nearly, not exactly, the same moment, so a replica a few rows behind is expected; the dashboard says so.
