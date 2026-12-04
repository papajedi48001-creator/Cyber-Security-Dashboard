#!/bin/bash
# Replica Reporter (ADR 0016): sends one db-replica-report/v1 report to the
# Portal. Runs on each database host (master or replica) from a systemd timer.
#
# Reads only:
#   - database directory sizes and .frm counts under DATADIR (file metadata, never file contents)
#   - replication status (replica: SLAVE MONITOR) or binlog status (master: BINLOG MONITOR
#     or REPLICATION CLIENT) through an account with no data privileges
# Sends no row data. Replication error text is masked before sending.
#
# Usage: replica-reporter.sh [--dry-run] [--config FILE]
#   --dry-run  print the report and do not send it
set -euo pipefail
umask 077

CONFIG=/etc/replica-reporter/reporter.conf
DRY_RUN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --config) CONFIG="$2"; shift ;;
    *) echo "unknown option: $1" >&2; exit 64 ;;
  esac
  shift
done

[ -r "$CONFIG" ] || { echo "cannot read $CONFIG" >&2; exit 78; }
# shellcheck source=/dev/null
. "$CONFIG"
: "${PORTAL_URL:?set PORTAL_URL in $CONFIG}"
: "${PAIR:?set PAIR in $CONFIG}"
: "${SIDE:?set SIDE (master or replica) in $CONFIG}"
DATADIR="${DATADIR:-/var/lib/mysql}"
DB_DEFAULTS="${DB_DEFAULTS:-/etc/replica-reporter/my.cnf}"
TOKEN_FILE="${TOKEN_FILE:-/etc/replica-reporter/token}"
CONNECTION="${CONNECTION:-}"
REPLICATED_DATABASES="${REPLICATED_DATABASES:-}"
HOST_LABEL="${HOST_LABEL:-$(hostname -s)}"

case "$SIDE" in master|replica) ;; *) echo "SIDE must be master or replica" >&2; exit 78 ;; esac
[[ "$PAIR" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || { echo "PAIR must be lowercase letters, digits and -" >&2; exit 78; }
[[ "$CONNECTION" =~ ^[A-Za-z0-9_-]{0,64}$ ]] || { echo "CONNECTION must be letters, digits, _ or -" >&2; exit 78; }
[[ "$HOST_LABEL" =~ ^[A-Za-z0-9._-]{1,128}$ ]] || HOST_LABEL=unknown-host

DB_CLIENT=$(command -v mariadb || command -v mysql || true)
[ -n "$DB_CLIENT" ] || { echo "mariadb/mysql client not found" >&2; exit 69; }
sql() { "$DB_CLIENT" --defaults-file="$DB_DEFAULTS" --connect-timeout=5 "$@"; }

# JSON string: drop control characters, mask quoted literals and long digit runs, escape.
json_str() {
  local s
  s=$(printf '%s' "$1" | tr -d '\000-\037' | sed -E "s/'[^']*'/'…'/g; s/\"[^\"]*\"/'…'/g; s/[0-9]{5,}/#/g; s/\\\\/\//g" | cut -c1-300)
  printf '"%s"' "$s"
}
json_num_or_null() { [[ "$1" =~ ^[0-9]+$ ]] && printf '%s' "$1" || printf 'null'; }
json_bool() { [ "$1" = "Yes" ] && printf 'true' || printf 'false'; }
gtid_or_null() { local g; g=$(printf '%s' "$1" | tr -d ' \n\r\t'); [[ "$g" =~ ^[0-9,-]{1,512}$ ]] && printf '"%s"' "$g" || printf 'null'; }
file_or_null() { [[ "$1" =~ ^[A-Za-z0-9._-]{1,128}$ ]] && printf '"%s"' "$1" || printf 'null'; }

# --- databases: one directory per database under DATADIR ---------------------
databases=""
for dir in "$DATADIR"/*/; do
  name=$(basename "$dir")
  [[ "$name" =~ ^[A-Za-z0-9_\$-]{1,64}$ ]] || continue   # skips #innodb_*, lost+found, encoded names
  bytes=$(du -sb "$dir" 2>/dev/null | cut -f1)
  tables=$(find "$dir" -maxdepth 1 -name '*.frm' 2>/dev/null | wc -l)
  [[ "$bytes" =~ ^[0-9]+$ ]] || continue
  databases+="${databases:+,}{\"name\":\"$name\",\"bytes\":$bytes,\"tables\":$tables}"
done

disk="null"
read -r used total < <(df -B1 --output=used,size "$DATADIR" 2>/dev/null | tail -1) || true
[[ "${total:-}" =~ ^[1-9][0-9]*$ && "${used:-}" =~ ^[0-9]+$ ]] && disk="{\"used_bytes\":$used,\"total_bytes\":$total}"

side_fields=""
if [ "$SIDE" = replica ]; then
  declare -A st=()
  if [ -n "$CONNECTION" ]; then status_sql="SHOW SLAVE '$CONNECTION' STATUS"; else status_sql="SHOW SLAVE STATUS"; fi
  while IFS= read -r line; do
    key=$(printf '%s' "$line" | sed -E 's/^ *([A-Za-z_]+): ?.*$/\1/')
    [ "$key" = "$line" ] && continue
    st[$key]=$(printf '%s' "$line" | sed -E 's/^ *[A-Za-z_]+: ?//')
  done < <(sql -E -e "$status_sql" 2>/dev/null || true)
  if [ -z "${st[Slave_IO_Running]:-}" ]; then
    side_fields='"replication":null'
  else
    errno=${st[Last_SQL_Errno]:-0}; err=${st[Last_SQL_Error]:-}
    if [ "$errno" = 0 ]; then errno=${st[Last_IO_Errno]:-0}; err=${st[Last_IO_Error]:-}; fi
    [[ "$errno" =~ ^[0-9]+$ ]] || errno=0
    slave_pos=$(sql -N -B -e "SELECT @@gtid_slave_pos" 2>/dev/null || true)
    side_fields="\"replication\":{\"connection\":\"$CONNECTION\""
    side_fields+=",\"io_running\":$(json_bool "${st[Slave_IO_Running]}")"
    side_fields+=",\"sql_running\":$(json_bool "${st[Slave_SQL_Running]:-}")"
    side_fields+=",\"seconds_behind_master\":$(json_num_or_null "${st[Seconds_Behind_Master]:-}")"
    side_fields+=",\"gtid_io_pos\":$(gtid_or_null "${st[Gtid_IO_Pos]:-}")"
    side_fields+=",\"gtid_slave_pos\":$(gtid_or_null "$slave_pos")"
    side_fields+=",\"last_errno\":$errno,\"last_error\":$(json_str "$err")"
    side_fields+=",\"master_log_file\":$(file_or_null "${st[Master_Log_File]:-}")"
    side_fields+=",\"read_master_log_pos\":$(json_num_or_null "${st[Read_Master_Log_Pos]:-}")"
    side_fields+=",\"relay_master_log_file\":$(file_or_null "${st[Relay_Master_Log_File]:-}")"
    side_fields+=",\"exec_master_log_pos\":$(json_num_or_null "${st[Exec_Master_Log_Pos]:-}")}"
  fi
  # Replicated databases: the config wins; otherwise the connection's own filter.
  filter="$REPLICATED_DATABASES"
  if [ -z "$filter" ]; then
    filter="${st[Replicate_Do_DB]:-}"
    wild=$(printf '%s' "${st[Replicate_Wild_Do_Table]:-}" | tr ',' '\n' | sed -nE 's/^([A-Za-z0-9_$-]+)\.%$/\1/p' | paste -sd, -)
    filter="${filter}${filter:+${wild:+,}}${wild}"
  fi
  if [ -n "$filter" ]; then
    list=$(printf '%s' "$filter" | tr ',' '\n' | grep -E '^[A-Za-z0-9_$-]{1,64}$' | sort -u | sed 's/.*/"&"/' | paste -sd, -)
    side_fields+=",\"replicated_databases\":[${list}]"
  else
    side_fields+=',"replicated_databases":null'
  fi
else
  read -r bfile bpos _ < <(sql -N -B -e "SHOW MASTER STATUS" 2>/dev/null || true) || true
  if [[ "${bfile:-}" =~ ^[A-Za-z0-9._-]{1,128}$ && "${bpos:-}" =~ ^[0-9]+$ ]]; then
    gtid=$(sql -N -B -e "SELECT @@gtid_binlog_pos" 2>/dev/null || true)
    read -r nfiles nbytes < <(sql -N -B -e "SHOW BINARY LOGS" 2>/dev/null | awk '{n++; s+=$2} END {printf "%d %d\n", n, s}') || true
    side_fields="\"binlog\":{\"file\":\"$bfile\",\"position\":$bpos,\"gtid_binlog_pos\":$(gtid_or_null "$gtid"),\"files\":${nfiles:-0},\"total_bytes\":${nbytes:-0}}"
  else
    side_fields='"binlog":null'
  fi
fi

report="{\"format\":\"db-replica-report/v1\",\"pair\":\"$PAIR\",\"side\":\"$SIDE\",\"host\":\"$HOST_LABEL\""
report+=",\"generated_at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",$side_fields,\"databases\":[${databases}],\"disk\":$disk}"

if [ "$DRY_RUN" = 1 ]; then printf '%s\n' "$report"; exit 0; fi

[ -r "$TOKEN_FILE" ] || { echo "cannot read $TOKEN_FILE" >&2; exit 78; }
# The token goes in a header file so it never appears in the process list.
hdr=$(mktemp); resp=$(mktemp); trap 'rm -f "$hdr" "$resp"' EXIT
printf 'Authorization: Bearer %s\nContent-Type: application/json\n' "$(tr -d ' \r\n' < "$TOKEN_FILE")" > "$hdr"
code=$(printf '%s' "$report" | curl -sS --max-time 20 -o "$resp" -w '%{http_code}' -H @"$hdr" --data-binary @- "$PORTAL_URL" || echo 000)
if [ "$code" != 200 ]; then
  echo "Portal answered HTTP $code: $(head -c 300 "$resp")" >&2
  exit 1
fi
echo "sent $SIDE report for pair $PAIR"
