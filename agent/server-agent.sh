#!/usr/bin/env bash
set -euo pipefail
: "${CONTROLLER_URL:?CONTROLLER_URL belum diatur}"
: "${AGENT_TOKEN:?AGENT_TOKEN belum diatur}"
SERVER_ID="${SERVER_ID:-$(hostname)}"
HOSTNAME_VALUE="$(hostname)"

api() { curl --fail --silent --show-error --max-time 20 -H "Authorization: Bearer $AGENT_TOKEN" "$@"; }

report_command() {
  local command_id="$1" ok="$2" result="$3" payload
  payload="$(python3 - "$command_id" "$ok" "$result" <<'PY'
import json,sys
print(json.dumps({"commandId":int(sys.argv[1]),"ok":sys.argv[2]=="true","result":sys.argv[3]}))
PY
)"
  api -X POST "$CONTROLLER_URL/api/agent/commands" -H "Content-Type: application/json" --data "$payload" >/dev/null
}

process_commands() {
  local response command_id action linux_user public_key expires_at access_id result ok home_dir key_core expiry
  response="$(api "$CONTROLLER_URL/api/agent/commands?serverId=$SERVER_ID")" || return 0
  while IFS=$'\t' read -r command_id action linux_user public_key expires_at access_id; do
    [[ -n "$command_id" ]] || continue
    linux_user="$(printf '%s' "$linux_user" | base64 -d)"
    public_key="$(printf '%s' "$public_key" | base64 -d)"
    expires_at="$(printf '%s' "$expires_at" | base64 -d)"
    access_id="$(printf '%s' "$access_id" | base64 -d)"
    ok=true; result=""
    if [[ ! "$linux_user" =~ ^contractor-[a-z0-9][a-z0-9_-]{1,20}$ ]] || [[ ! "$access_id" =~ ^[a-f0-9-]{36}$ ]]; then
      ok=false; result="Identitas akses ditolak oleh validasi agent"
    elif [[ "$action" == "grant" ]]; then
      if ! id "$linux_user" >/dev/null 2>&1; then useradd --create-home --shell /bin/bash "$linux_user"; fi
      # Ubuntu rejects public-key authentication when the shadow account is
      # locked (the default after useradd without a password). Store an
      # unguessable, discarded password hash so the account is unlocked while
      # sshd's PasswordAuthentication=no still enforces key-only access.
      random_password="$(openssl rand -hex 32)"
      usermod --password "$(openssl passwd -6 "$random_password")" "$linux_user"
      unset random_password
      home_dir="$(getent passwd "$linux_user" | cut -d: -f6)"
      install -d -m 700 -o "$linux_user" -g "$linux_user" "$home_dir/.ssh"
      touch "$home_dir/.ssh/authorized_keys"
      sed -i "/server-controller:$access_id$/d" "$home_dir/.ssh/authorized_keys"
      key_core="$(printf '%s' "$public_key" | awk '{print $1" "$2}')"
      # Expiry is enforced by the controller queue below, not through the
      # authorized_keys expiry-time option. Ubuntu OpenSSH 8.9 rejected the
      # otherwise valid RSA entry when that option was present.
      printf '%s server-controller:%s\n' "$key_core" "$access_id" >> "$home_dir/.ssh/authorized_keys"
      chown "$linux_user:$linux_user" "$home_dir/.ssh/authorized_keys"; chmod 600 "$home_dir/.ssh/authorized_keys"
      result="Akses aktif untuk $linux_user"
    elif [[ "$action" == "revoke" ]]; then
      if id "$linux_user" >/dev/null 2>&1; then
        home_dir="$(getent passwd "$linux_user" | cut -d: -f6)"
        [[ ! -f "$home_dir/.ssh/authorized_keys" ]] || sed -i "/server-controller:$access_id$/d" "$home_dir/.ssh/authorized_keys"
        pkill -KILL -u "$linux_user" >/dev/null 2>&1 || true
      fi
      # Remove an explicitly granted per-contractor full-access rule as part
      # of revocation. The validated username keeps this path deterministic.
      rm -f "/etc/sudoers.d/${linux_user}-full-access"
      result="Akses dicabut untuk $linux_user"
    else ok=false; result="Aksi tidak dikenal"; fi
    report_command "$command_id" "$ok" "$result" || true
  done < <(python3 -c 'import base64,json,sys
data=json.load(sys.stdin); enc=lambda v:base64.b64encode(str(v or "").encode()).decode()
for c in data.get("commands",[]): print("\t".join([str(c["id"]),c["action"],enc(c["linux_user"]),enc(c.get("public_key")),enc(c.get("expires_at")),enc(c["access_id"])]))' <<<"$response")
}

process_cleanup() {
  local response command_id action result payload
  response="$(api "$CONTROLLER_URL/api/agent/cleanup?serverId=$SERVER_ID")" || return 0
  read -r command_id action < <(python3 -c 'import json,sys; c=json.load(sys.stdin).get("command") or {}; print(c.get("id", ""), c.get("action", ""))' <<<"$response")
  [[ -n "$command_id" ]] || return 0
  if result="$(/opt/server-controller/server-cleanup.py "$action" 2>&1)"; then
    payload="$(python3 - "$command_id" "$result" <<'PY'
import json,sys
print(json.dumps({"commandId":int(sys.argv[1]),"ok":True,"result":json.loads(sys.argv[2])}))
PY
)"
  else
    payload="$(python3 - "$command_id" "$result" <<'PY'
import json,sys
print(json.dumps({"commandId":int(sys.argv[1]),"ok":False,"error":sys.argv[2]}))
PY
)"
  fi
  api -X POST "$CONTROLLER_URL/api/agent/cleanup" -H "Content-Type: application/json" --data "$payload" >/dev/null || true
}

process_commands
process_cleanup
read -r _ u n s i w irq sirq st _ < /proc/stat; total1=$((u+n+s+i+w+irq+sirq+st)); idle1=$((i+w)); sleep 1
read -r _ u n s i w irq sirq st _ < /proc/stat; total2=$((u+n+s+i+w+irq+sirq+st)); idle2=$((i+w))
cpu=$(awk -v dt="$((total2-total1))" -v di="$((idle2-idle1))" 'BEGIN{printf "%.1f",dt?100*(dt-di)/dt:0}')
mem_total=$(awk '/MemTotal/{printf "%d",$2/1024}' /proc/meminfo); mem_avail=$(awk '/MemAvailable/{printf "%d",$2/1024}' /proc/meminfo)
mem_used=$((mem_total-mem_avail)); mem_pct=$(awk -v u="$mem_used" -v t="$mem_total" 'BEGIN{printf "%.1f",100*u/t}')
read -r _ blocks used avail pct _ < <(df -P / | tail -1)
disk_total=$(awk -v x="$blocks" 'BEGIN{printf "%.2f",x/1048576}'); disk_used=$(awk -v x="$used" 'BEGIN{printf "%.2f",x/1048576}'); disk_pct="${pct%%%}"
load1=$(awk '{print $1}' /proc/loadavg); uptime=$(awk '{printf "%d",$1}' /proc/uptime)
ssh_sessions="$(who | python3 -c 'import json,sys
rows=[]
for line in sys.stdin:
 p=line.split()
 if len(p)>=4: rows.append({"user":p[0],"tty":p[1],"since":" ".join(p[2:4]),"source":p[4].strip("()") if len(p)>4 else "local"})
print(json.dumps(rows))')"
payload=$(python3 - "$SERVER_ID" "$HOSTNAME_VALUE" "$cpu" "$mem_pct" "$mem_used" "$mem_total" "$disk_pct" "$disk_used" "$disk_total" "$load1" "$uptime" "$ssh_sessions" <<'PY'
import json,sys
p=sys.argv
print(json.dumps({"serverId":p[1],"hostname":p[2],"cpuPercent":float(p[3]),"memoryPercent":float(p[4]),"memoryUsedMb":int(p[5]),"memoryTotalMb":int(p[6]),"diskPercent":float(p[7]),"diskUsedGb":float(p[8]),"diskTotalGb":float(p[9]),"load1":float(p[10]),"uptimeSeconds":int(p[11]),"services":{},"sshSessions":json.loads(p[12])}))
PY
)
api -X POST "$CONTROLLER_URL/api/heartbeat" -H "Content-Type: application/json" --data "$payload" >/dev/null
