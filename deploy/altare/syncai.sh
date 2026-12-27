# Root login recovery on Altare (no systemd).
if [ "$(id -u)" = 0 ] && [ -f /etc/syncai/supervisord.conf ]; then
    /usr/bin/flock -n -o /run/syncai-boot.lock /bin/sh -c '
        conf=/etc/syncai/supervisord.conf
        if ! /usr/bin/supervisorctl -c "$conf" pid 2>/dev/null | grep -Eq "^[1-9][0-9]*$"; then
            /usr/bin/supervisord -c "$conf"
        fi
    ' </dev/null >>/var/log/syncai/startup.log 2>&1 || true
fi
