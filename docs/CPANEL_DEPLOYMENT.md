# cPanel deployment (optional)

The game runs on Cloudflare Workers + D1. Shared cPanel hosting cannot run the
Worker runtime, so this deployment serves the built React app from `public_html`
and reverse-proxies `/api/*` to the Worker through a small PHP script. The
browser keeps a single origin, so the `__Host-` session cookie, CSRF check and
rate limiting behave exactly as on `workers.dev`.

```
browser ──https──> cPanel / Apache ──static──> assets, index.html
                       └──/api/*──> _dominion_proxy.php ──https──> Worker ──> D1
```

The admin console is **not** proxied. It stays on its own Worker origin with its
own cookie, session table and mandatory TOTP.

## Live example

| Surface | URL |
| --- | --- |
| Player (cPanel) | https://mozmox.anony.ir |
| Player (Cloudflare) | https://dominion-player.z-e-u-s-r2oat3.workers.dev |
| Admin (Cloudflare only) | https://dominion-admin.z-e-u-s-r2oat3.workers.dev |

## Worker configuration

`apps/player-worker/wrangler.jsonc`:

```jsonc
"vars": {
  "PUBLIC_ORIGINS": "https://mozmox.anony.ir,https://www.mozmox.anony.ir"
}
```

Worker secret:

```bash
openssl rand -hex 32 | npx wrangler secret put TRUSTED_PROXY_KEY
```

- `PUBLIC_ORIGINS` is the CSRF origin allowlist. Without it every mutation sent
  through the proxy fails with `origin_failed`.
- `TRUSTED_PROXY_KEY` lets the proxy pass `X-DMN-Client-IP` together with
  `X-DMN-Proxy-Key`. The Worker only trusts the IP when the key matches, so
  registration/login limits stay per player instead of per cPanel server.

## Server layout

| Local | Server |
| --- | --- |
| `apps/web/dist/*` | `~/public_html/` |
| `deploy/cpanel/_dominion_proxy.php` | `~/public_html/_dominion_proxy.php` |
| `deploy/cpanel/.htaccess` | `~/public_html/.htaccess` |
| generated key | `~/dominion-proxy.key` (outside `public_html`, mode 600) |

The proxy forwards only `GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS` under `/api/`,
caps the body at 256 KiB, times out after 22 s, forwards only the game session
cookie (`__Host-dmn_sid` / `dmn_sid`), and strips hop-by-hop plus Cloudflare
response headers. `.htaccess` forces HTTPS, canonicalises `www`, serves the SPA
fallback and sets the security headers that the Worker normally sets.

## Deploy / update

```bash
pnpm --filter @dominion/web build
# upload the contents of apps/web/dist, then _dominion_proxy.php and .htaccess
```

The current host is managed through the cPanel API (no SSH):

- `Fileman/upload_files` for archives and binary files
- `Fileman/save_file_content` for text files
- `Fileman/fileop` (`op=unlink`) to remove temporary files
- `LangPHP/php_get_vhost_versions` to confirm the PHP handler

Use a temporary `_unzip.php` that calls `ZipArchive::extractTo` when uploading a
build archive, then delete it.

## Limits measured on the current host

| Item | Value |
| --- | --- |
| Disk | 1 GB (build uses ~2 MB) |
| PHP | 7.2 handler, `curl` and `ZipArchive` available |
| PHP-FPM | `pm_max_children = 5` (max 5 concurrent API calls) |
| API latency | ~0.6 s via proxy vs ~0.1–0.2 s direct (TLS handshake per request) |
| Node.js / SSH | unavailable |

This is fine for a small launch; a large launch needs a VPS or the game served
directly from Cloudflare.

## Verification

```bash
curl -s https://<domain>/api/ready
curl -s -o /dev/null -w '%{http_code}\n' https://<domain>/
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://<domain>/
```

End-to-end checks: register, `/api/me`, a CSRF mutation (for example
`POST /api/tutorial/done`), logout, and log in again. Confirm the `Set-Cookie`
header contains `__Host-dmn_sid` with `Secure` and `HttpOnly`.

## Security notes

- Keep `~/dominion-proxy.key` outside `public_html`; rotate it together with the
  Worker secret.
- The proxy is not an open relay: the target is a constant and the path must
  start with `/api/`.
- `~/error_log` is not written inside the document root; the proxy logs upstream
  failures to `~/dominion-proxy.log`.
- The cPanel account password is not stored in the repository. Rotate it after
  any setup session.
