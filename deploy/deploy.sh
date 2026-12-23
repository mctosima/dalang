#!/usr/bin/env bash
# Builds and ships the backend and the speech service.
#   deploy/deploy.sh build              vet, test and build both images; prints the tag
#   deploy/deploy.sh trial TAG          run both images on this computer and check them
#   deploy/deploy.sh env                upload the settings file (values are never printed)
#   deploy/deploy.sh production TAG     replace the running containers, keep the old ones
#   deploy/deploy.sh rollback           put the previous containers back
#   deploy/deploy.sh status
# Server details live in deploy/local.sh; see local.example.sh.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/deploy/local.sh"
R=$DOCKER_REMOTE
hard='--read-only --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=10m --log-opt max-file=3'

checked_tag() { [[ ${1:-} =~ ^[a-zA-Z0-9._-]+$ ]] || { echo "tag missing" >&2; exit 2; }; }

case "${1:-}" in
build)
	cd "$root/backend"
	go vet ./... >&2
	go test -count=1 ./... >&2
	tag=$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M)
	git diff --quiet HEAD -- "$root/backend" "$root/tts" 2>/dev/null || tag="$tag-dirty"
	"${DOCKER_BUILD[@]}" build --platform linux/amd64 -q -t "dalang-api:$tag" "$root/backend" >&2 &
	api=$!
	"${DOCKER_BUILD[@]}" build --platform linux/amd64 -q -t "dalang-tts:$tag" "$root/tts" >&2
	wait $api
	echo "$tag"
	;;
trial)
	checked_tag "${2:-}"
	D=("${DOCKER_BUILD[@]}")
	clean() { "${D[@]}" rm -f dalang-api-trial dalang-tts-trial >/dev/null 2>&1 || true; "${D[@]}" volume rm dalang-trial >/dev/null 2>&1 || true; "${D[@]}" network rm dalang-trial >/dev/null 2>&1 || true; }
	clean
	trap clean EXIT
	"${D[@]}" network create dalang-trial >/dev/null
	"${D[@]}" run -d --name dalang-tts-trial --platform linux/amd64 --network dalang-trial $hard --tmpfs /tmp --memory 192m "dalang-tts:$2" >/dev/null
	"${D[@]}" run -d --name dalang-api-trial --platform linux/amd64 --network dalang-trial $hard --memory 192m -p 127.0.0.1:3119:3109 \
		--tmpfs /data:uid=65532,gid=65532 -e ORIGINS=http://localhost:5199 -e TTS_URL=http://dalang-tts-trial:8080 "dalang-api:$2" >/dev/null
	curl --retry 20 --retry-all-errors --retry-delay 1 --max-time 3 -fsS http://127.0.0.1:3119/health
	echo
	curl -fsS http://127.0.0.1:3119/api/config
	[[ $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: http://localhost:5199' -d '{"name":"x"}' http://127.0.0.1:3119/api/auth/dev) == 404 ]] || { echo "the test login must not exist in the image" >&2; exit 1; }
	"${D[@]}" exec dalang-tts-trial python -c "
import json, urllib.request
r = urllib.request.Request('http://127.0.0.1:8080/tts', json.dumps({'text': 'Selamat malam, selamat datang di panggung.', 'voice': 'gadis'}).encode(), {'Content-Type': 'application/json'})
print('speech bytes', len(urllib.request.urlopen(r, timeout=15).read()))"
	"${D[@]}" stats --no-stream --format '{{.Name}} {{.MemUsage}}' dalang-api-trial dalang-tts-trial || true
	;;
env)
	[[ $(stat -f %Lp "$ENV_FILE" 2>/dev/null || stat -c %a "$ENV_FILE") == 600 ]] || { echo "$ENV_FILE must be chmod 600" >&2; exit 1; }
	for key in ORIGINS AI_MODEL; do grep -Eq "^$key=.+" "$ENV_FILE" || { echo "missing $key" >&2; exit 1; }; done
	tmp=$(ssh "$SSH_HOST" 'umask 077; mktemp /tmp/dalang-env.XXXXXXXX')
	[[ $tmp =~ ^/tmp/dalang-env\.[A-Za-z0-9]+$ ]] || exit 1
	ssh "$SSH_HOST" "cat > $tmp" < "$ENV_FILE"
	remote_sudo "set -e; install -d -m 700 /etc/dalang; install -m 600 -o root -g root $tmp /etc/dalang/container.env; rm -f $tmp"
	echo "settings uploaded"
	;;
production)
	checked_tag "${2:-}"
	stage=$(ssh "$SSH_HOST" 'mktemp -d /tmp/dalang.XXXXXXXX')
	[[ $stage =~ ^/tmp/dalang\.[A-Za-z0-9]+$ ]] || exit 1
	trap 'ssh "$SSH_HOST" "rm -rf -- $stage" || true' EXIT
	"${DOCKER_BUILD[@]}" save "dalang-api:$2" "dalang-tts:$2" | gzip -1 | ssh "$SSH_HOST" "cat > $stage/images.gz"
	remote_sudo "set -eu
	 test -f /etc/dalang/container.env || { echo 'run deploy.sh env first' >&2; exit 1; }
	 gzip -dc $stage/images.gz | $R load >/dev/null
	 $R network inspect dalang-net >/dev/null 2>&1 || $R network create dalang-net >/dev/null
	 install -d -m 700 -o 65532 -g 65532 /var/lib/dalang
	 for n in dalang-tts dalang-api; do
	   $R rm -f \$n-previous >/dev/null 2>&1 || true
	   if $R inspect \$n >/dev/null 2>&1; then $R stop \$n >/dev/null; $R rename \$n \$n-previous; fi
	 done
	 $R run -d --name dalang-tts --restart unless-stopped --network dalang-net $hard --tmpfs /tmp --memory 192m --pids-limit 64 dalang-tts:$2 >/dev/null
	 if ! $R run -d --name dalang-api --restart unless-stopped --network dalang-net $hard --memory 256m --pids-limit 128 \
	      -p 127.0.0.1:$API_PORT:3109 -v /var/lib/dalang:/data --env-file /etc/dalang/container.env \
	      -e TRUST_PROXY=1 -e TTS_URL=http://dalang-tts:8080 dalang-api:$2 >/dev/null \
	    || ! curl --retry 12 --retry-all-errors --retry-delay 1 --max-time 3 -fsS http://127.0.0.1:$API_PORT/health; then
	   $R logs --tail 20 dalang-api 2>&1 | grep -v -i -e secret -e token -e key || true
	   for n in dalang-tts dalang-api; do
	     $R rm -f \$n >/dev/null 2>&1 || true
	     if $R inspect \$n-previous >/dev/null 2>&1; then $R rename \$n-previous \$n; $R start \$n >/dev/null; fi
	   done
	   exit 1
	 fi"
	echo
	echo "OK: $2 is running"
	;;
rollback)
	remote_sudo "set -eu
	 $R inspect dalang-api-previous >/dev/null
	 for n in dalang-tts dalang-api; do $R rm -f \$n >/dev/null 2>&1 || true; $R rename \$n-previous \$n; $R start \$n >/dev/null; done
	 curl --retry 12 --retry-all-errors --retry-delay 1 --max-time 3 -fsS http://127.0.0.1:$API_PORT/health"
	echo
	;;
status)
	remote_sudo "$R ps --filter name=dalang --format '{{.Names}} {{.Image}} {{.Status}}'; $R stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' dalang-api dalang-tts; curl -fsS http://127.0.0.1:$API_PORT/health"
	echo
	;;
*)
	sed -n '2,10p' "$0"
	exit 2
	;;
esac
