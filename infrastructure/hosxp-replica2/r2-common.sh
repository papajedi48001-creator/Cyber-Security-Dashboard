# Shared by r2-clone-send.sh (first replica) and r2-clone-receive.sh (replica2).
# Tables the first replica does not have or does not replicate (see its 61-hosxp-ignore.cnf):
#   mysql.%            each server keeps its own system schema
#   hos.replicate_log% large and unused (hospital decision 2026-11-26)
#   test.%, testdb.%   report scratch databases, dropped/recreated all day (ERROR 1412 during the dump)
#   aaa.reportcovidall, hos.metformin, palliative.c349  Thai column names; the dump could not copy them
# replica2 is a copy of the first replica, so it must ignore exactly the same tables.
R2_IGNORE_LIST=${R2_IGNORE_LIST:-mysql.%,hos.replicate_log%,test.%,testdb.%,aaa.reportcovidall,hos.metformin,palliative.c349}
R2_PORT=${R2_PORT:-9999}
log() { echo "$(date '+%F %T') $*"; }
# Same set of patterns, any order.
same_list() { [ "$(tr ',' '\n' <<< "$1" | sed '/^$/d' | sort -u)" = "$(tr ',' '\n' <<< "$2" | sed '/^$/d' | sort -u)" ]; }
