set -euo pipefail
python3 - <<'PY'
from pathlib import Path
p = Path('/etc/caddy/Caddyfile')
text = p.read_text()
old = """admin.audience.ink {
    encode zstd gzip
    handle / {
        redir /admin 302
    }
    handle {
        reverse_proxy 127.0.0.1:3001
    }
}"""
new = """admin.audience.ink {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3001
}"""
if old not in text:
    raise SystemExit('admin block not found')
p.write_text(text.replace(old, new))
PY
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl reload caddy
sleep 2
printf 'admin root: '
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://admin.audience.ink/
printf 'admin page: '
curl -s -o /dev/null -w '%{http_code}\n' https://admin.audience.ink/admin
printf 'admin login: '
curl -s -o /dev/null -w '%{http_code}\n' https://admin.audience.ink/admin/login
