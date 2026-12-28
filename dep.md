# Sync AI on Altare

The Singapore Ubuntu sandbox runs an independent Supervisor for Sync AI. The public HTTPS domain is `sync-ai.live`. Altare should terminate TLS and send HTTP to Nginx on 27980. Only Nginx needs an Altare web allocation. Leave SSH, Cinewatch and Portfolio allocations unchanged. Register the HTTPS origin in Google OAuth and use the DNS target the Altare console provides.

| Service | Listener | Supervisor program |
| --- | --- | --- |
| Nginx | 0.0.0.0:27980 | syncai-nginx |
| Next.js | 127.0.0.1:3002 | syncai-web |
| FastAPI | 127.0.0.1:8001 | syncai-api |
| PostgreSQL 16 with vector | 127.0.0.1:5432 | syncai-postgres |
| Release poller | outbound HTTPS | syncai-pull |

## Automatic startup on the shared sandbox

This Altare Ubuntu sandbox starts a root login shell (`/bin/bash -l`) from its entrypoint on every successful boot. The shell reads `/etc/profile`, which sources the readable `/etc/profile.d/*.sh` files. No SSH connection or open browser console is required.

| Application | Startup script on the sandbox | Supervisor configuration |
| --- | --- | --- |
| Cinewatch | `/etc/profile.d/cinewatch.sh` | `/etc/cinewatch/supervisord.conf` |
| Portfolio | `/etc/profile.d/portfolio.sh` | `/etc/portfolio/supervisord.conf` |
| Sync AI | [`/etc/profile.d/syncai.sh`](deploy/altare/syncai.sh) | [`/etc/syncai/supervisord.conf`](deploy/altare/supervisord.conf) |

Each script takes its own lock and checks the Supervisor PID before starting it. A later root login can recover a missing Supervisor without duplicating a running one. Each Supervisor starts its programs with `autostart=true` and restarts them after an exit with `autorestart=true`. These hooks only run once Altare starts the sandbox itself.

After a planned restart, allow the apps to initialize and check the public homepages **before logging in**. From outside Altare, expect HTTP 200 for each.

```bash
for host in cinewatch.doodle-ai.me akash.doodle-ai.me sync-ai.live; do
    curl -sS --max-time 20 -o /dev/null -w '%{url_effective} %{http_code}\n' "https://$host/"
done
```

If a site stays down, check the sandbox status in Altare. Once it is running, compare the boot time and Supervisor startup times to distinguish boot from later login recovery.

```bash
ps -p 1 -o lstart,comm
for app in cinewatch portfolio syncai; do
    echo "$app"
    grep 'supervisord started with pid' "/var/log/$app/supervisord.log" | tail -1
    supervisorctl -c "/etc/$app/supervisord.conf" status
done
```

### After adding an Altare port

In the sandbox's **Network → Domains**, confirm that `sync-ai.live` uses HTTPS and points to the allocation on port `27980`. An **Active** domain can still return Altare's 502 page if the running sandbox has not picked up the new allocation.

Run the internal checks below first. If they pass, run these from outside the sandbox, using the host shown in **Network → Allocations**.

```bash
curl -sSI --connect-timeout 8 --max-time 15 -H 'Host: sync-ai.live' http://sg-sgp11.altare.global:27980/
curl -sSI --max-time 20 https://sync-ai.live/
```

If the direct port times out and the HTTPS request never appears in `/var/log/syncai/nginx.log`, check whether the allocation was added since the last sandbox start. [Altare recommends restarting after adding a port](https://altare.gg/en/help/getting-started/port-allocations). Schedule this separately from releases and get approval for downtime on Cinewatch, Portfolio and SSH. After restarting, check public availability, log in as root to trigger the recovery hooks if needed, then verify all three sites and repeat the internal checks.

If the Altare console reports `adding interface ... to bridge docker0 failed: exchange full`, the host could not attach the sandbox to its network. Wait for capacity and use **Start** if the sandbox is still stopped. If the error persists, give Altare support the node name and the console error. Reinstalling the sandbox risks losing the database and application files.

## Configuration

The initial local build lives in `/opt/syncai/bootstrap`. The relative symlink `/opt/syncai/current` selects the live version. Each build runs under the syncai account. Keep secrets outside Git in mode 600 files under `/opt/syncai`. The backend links to `backend.env`. Each build copies `frontend.env` into `Frontend/.env.local` before compiling. Changes to public frontend variables need a rebuild.

```dotenv
FRONTEND_ORIGIN=https://sync-ai.live
BACKEND_CORS_ORIGINS=["https://sync-ai.live"]
COOKIE_SECURE=true
```

Use a dedicated signing secret and the application role in DATABASE_URL. Omit COOKIE_DOMAIN for host-only cookies. The frontend uses BACKEND_BASE_URL=http://127.0.0.1:8001 and NEXT_PUBLIC_GOOGLE_CLIENT_ID matching the backend. The private cluster in `/var/lib/postgresql/syncai` uses SCRAM. Keep the cluster administrator password separate from application files. Store verified database backups off the sandbox before migrations.

## Pull-based deployment

[GitHub Actions](.github/workflows/syncai.yml) tests pull requests and master pushes using a disposable PostgreSQL database with pgvector, then builds Next.js. No deployment key or production secrets go to Actions. The [watcher](deploy/altare/watch.sh) polls the public repository every 120 seconds. Only successful push CI for the exact current master SHA qualifies. A PR run or manual run cannot deploy.

The inactive blue or green directory is rebuilt by [build.sh](deploy/altare/build.sh). The watcher rechecks CI and master, switches the current link and restarts only the Sync AI API and web workers. Expect a short interruption during that restart. It checks database health, the homepage through Nginx and the unauthenticated identity endpoint. Failure after switching triggers application rollback and pauses deployment. Database changes require their own recovery plan.

The files under `/etc/syncai` are installed separately by the administrator. Review updates to the deployment scripts and Supervisor or Nginx configuration before installing them. The watcher does not replace its own privileged scripts.

## Checks and recovery

Run on the sandbox as root.

```bash
conf=/etc/syncai/supervisord.conf
supervisorctl -c "$conf" status
cat /etc/syncai/deployed
readlink /opt/syncai/current
tail -n 20 /var/log/syncai/pull.log
curl -fsS --max-time 15 http://127.0.0.1:8001/health
curl -fsSI --max-time 15 http://127.0.0.1:27980/
curl -sS --max-time 15 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:27980/api/auth/me
```

Expect healthy, HTTP 200, and HTTP 401 respectively. Verify HTTPS, Google login, streaming and PDF upload separately from outside Altare. If deployment pauses, inspect the log, fix the failure and restore the marker with `touch /etc/syncai/enabled`. A failed CI run never switches the live release. Never restart the shared sandbox as part of a release.
