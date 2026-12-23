#!/usr/bin/env bash
# Adds the backend's address to a locally managed Cloudflare Tunnel that runs in a container named
# "cloudflared" on the server:  deploy/tunnel-route.sh HOSTNAME
# Backs up the config, puts the rule before the 404 catch-all, validates it, restarts the tunnel and
# restores the backup if the tunnel does not come back. If other sites share the tunnel, set
# TUNNEL_RELOAD in local.sh to a command that swaps the connector without a gap.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/deploy/local.sh"
host=${1:?hostname}
[[ $host =~ ^[a-z0-9.-]+$ ]] || { echo "bad hostname" >&2; exit 2; }
remote_sudo "$(sed -e "s|@RESTART@|${TUNNEL_RELOAD:+no}|; s|@HOST@|$host|; s|@PORT@|$API_PORT|; s|@DOCKER@|$DOCKER_REMOTE|" <<'SERVER'
set -euo pipefail
HOST=@HOST@
SERVICE=http://127.0.0.1:@PORT@
D="@DOCKER@"
CFG=/etc/cloudflared/config.yml
IMG=$($D inspect cloudflared --format '{{.Config.Image}}')
cf() { $D run --rm --network none -v /etc/cloudflared:/etc/cloudflared:ro "$IMG" "$@"; }
if grep -q "hostname: $HOST$" "$CFG"; then echo "already there: $HOST"; exit 0; fi
BAK="$CFG.bak-$(date -u +%Y%m%d-%H%M%S)"
cp -p "$CFG" "$BAK"
python3 - "$CFG" "$HOST" "$SERVICE" <<'PY'
import sys
cfg, host, service = sys.argv[1:]
lines = open(cfg).read().split("\n")
i = next(k for k, l in enumerate(lines) if l.strip().startswith("- service: http_status:404"))
indent = lines[i][: len(lines[i]) - len(lines[i].lstrip())]
lines[i:i] = [f"{indent}- hostname: {host}", f"{indent}  service: {service}"]
open(cfg, "w").write("\n".join(lines))
PY
if ! cf tunnel --config "$CFG" ingress validate; then
	cp -p "$BAK" "$CFG"
	echo "invalid config, restored" >&2
	exit 1
fi
cf tunnel --config "$CFG" ingress rule "https://$HOST/health"
if [ "@RESTART@" = no ]; then echo "rule added (backup $BAK)"; exit 0; fi
$D restart cloudflared >/dev/null
for _ in 1 2 3 4 5 6 7 8 9 10; do
	if curl -fs http://127.0.0.1:20242/ready >/dev/null; then echo "OK: $HOST -> $SERVICE (backup $BAK)"; exit 0; fi
	sleep 1
done
cp -p "$BAK" "$CFG"
$D restart cloudflared >/dev/null
echo "the tunnel did not come back, config restored" >&2
exit 1
SERVER
)"
[[ -z ${TUNNEL_RELOAD:-} ]] || eval "$TUNNEL_RELOAD"
