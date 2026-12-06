# cPanel deployment (static frontend + PHP API proxy)

Full runbook: [docs/CPANEL_DEPLOYMENT.md](../../docs/CPANEL_DEPLOYMENT.md).

The game backend is a Cloudflare Worker with D1. Shared cPanel hosting cannot run
Workers (no Node.js runtime), so this deployment serves the built React app from
`public_html` and proxies `/api/*` to the Worker through `_dominion_proxy.php`.
The browser sees a single origin, so the `__Host-` session cookie and CSRF
checks work normally.

```
browser ──https──> cPanel (static assets)
        └─/api/*─> _dominion_proxy.php ──https──> Worker ──> D1
```

## Files

| Local | Server |
|---|---|
| `apps/web/dist/*` | `~/public_html/` |
| `deploy/cpanel/_dominion_proxy.php` | `~/public_html/_dominion_proxy.php` |
| `deploy/cpanel/.htaccess` | `~/public_html/.htaccess` |
| generated key | `~/dominion-proxy.key` (outside `public_html`, mode 600) |

The Worker must have a matching `TRUSTED_PROXY_KEY` secret and
`PUBLIC_ORIGINS` must contain the public origin(s), e.g.
`https://mozmox.anony.ir,https://www.mozmox.anony.ir`.

## Update

1. `pnpm --filter @dominion/web build`
2. Upload `apps/web/dist` contents to `public_html` (keep `_dominion_proxy.php`,
   `.htaccess` and `cgi-bin`).
3. If the proxy key rotates: `wrangler secret put TRUSTED_PROXY_KEY` and update
   `~/dominion-proxy.key` on the server.
4. Purge the browser cache or bump asset hashes by rebuilding.

## Limitations

- Shared PHP-FPM pool (`pm_max_children = 5` on this host) caps concurrent API
  requests; fine for tens of players, not for a large launch.
- Every API call adds one cPanel → Cloudflare hop (roughly 100–300 ms).
- Static assets are served by Apache; only `/api/*` touches PHP.
- The admin app stays on `dominion-admin.*.workers.dev` and is **not** proxied.
- The 5-minute scheduler remains in GitHub Actions; cPanel cron can be added as a
  redundant caller of `POST /api/internal/tick` with the `x-scheduler-secret`
  header if desired.
