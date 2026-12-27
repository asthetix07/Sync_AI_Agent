#!/bin/bash
# Installed and controlled by root. Repository code and builds run as syncai.
set -euo pipefail
cd /etc/syncai
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
app() {
    runuser -u syncai -- env HOME=/opt/syncai GIT_TERMINAL_PROMPT=0 \
        NEXT_TELEMETRY_DISABLED=1 RAYON_NUM_THREADS=1 NODE_OPTIONS=--max-old-space-size=1536 "$@"
}
control() { supervisorctl -c /etc/syncai/supervisord.conf "$@"; }
switch_to() {
    ln -sfnT "$1" /opt/syncai/next-release || return 1
    mv -Tf /opt/syncai/next-release /opt/syncai/current || return 1
    control restart syncai-api syncai-web
}
healthy() {
    for i in {1..30}; do
        if curl -fsS --max-time 5 http://127.0.0.1:8001/health | grep -q '"status":"healthy"' &&
           curl -fsS --max-time 10 http://127.0.0.1:27980/ -o /dev/null &&
           [[ $(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' http://127.0.0.1:27980/api/auth/me) == 401 ]]; then
            return 0
        fi
        sleep 3
    done
    return 1
}
deploy() {
    local target=$1 previous slot=blue
    previous=$(readlink /opt/syncai/current) || return 1
    [[ $previous =~ ^(bootstrap|blue|green)$ ]] || return 1
    if [[ $previous == blue ]]; then slot=green; fi
    echo "$(date -Is) Building $target in $slot"
    app nice -n 15 timeout 3600 bash /etc/syncai/build.sh "$slot" "$target" || return 1
    [[ -f enabled && $(app python3 -I release.py "$(cat deployed)") == "$target" ]] || return 1
    echo "$previous" > rollback || return 1
    if switch_to "$slot" && healthy; then
        echo "$target" > deployed.next || return 1
        mv deployed.next deployed || return 1
        echo "$(date -Is) Healthy $target"
    else
        echo "Restoring $previous"
        switch_to "$previous" && healthy || echo "Check rollback immediately"
        return 1
    fi
}
exec 9>/run/syncai-pull.lock
flock -n 9 || exit 1
while true; do
    if [[ -f enabled ]] && target=$(app python3 -I release.py "$(cat deployed)") &&
       [[ $target =~ ^[0-9a-f]{40}$ ]]; then
        if ! deploy "$target"; then
            mv -f enabled paused || true
            echo "$(date -Is) Paused after failed deployment"
        fi
    fi
    sleep 120
done
