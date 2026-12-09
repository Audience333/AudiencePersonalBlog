set -euo pipefail
STAMP=$(date +%Y%m%d-%H%M%S)
cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$STAMP"
echo "backup: /etc/caddy/Caddyfile.bak.$STAMP"

cat > /etc/caddy/Caddyfile <<'CADDY'
audience.ink {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3001
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
    }
}

comment.audience.ink {
    reverse_proxy 127.0.0.1:8360
    encode zstd gzip
}

admin.audience.ink {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3001
}
CADDY

caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
sleep 2
systemctl is-active caddy
echo "--- through Caddy ---"
for u in https://audience.ink/ https://audience.ink/2026/11/19/post-20261119-igqw/ https://audience.ink/about/ https://audience.ink/search.xml https://audience.ink/admin/login; do
  printf '%s ' "$u"
  curl -s -o /dev/null -w '%{http_code}\n' "$u"
done
printf 'admin root -> '
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://admin.audience.ink/
printf 'comment -> '
curl -s -o /dev/null -w '%{http_code}\n' https://comment.audience.ink/
