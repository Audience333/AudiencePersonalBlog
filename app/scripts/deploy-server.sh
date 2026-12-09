#!/usr/bin/env bash
set -euo pipefail

ROOT=/srv/blog
APP=$ROOT/app
STAMP=$(date +%Y%m%d-%H%M%S)
OWNER=personalblog
id personalblog >/dev/null 2>&1 || OWNER=root

echo "[1/9] 备份已有部署（如存在）"
if [ -d "$ROOT" ]; then
  tar -czf "/srv/blog-backup-$STAMP.tar.gz" -C /srv blog
  echo "已备份到 /srv/blog-backup-$STAMP.tar.gz"
fi

echo "[2/9] 解包应用与静态资源"
mkdir -p "$APP" "$ROOT/source" "$APP/data"
tar -xzf /tmp/audience-app.tar.gz -C "$APP"
cp -a /srv/hexo-blog/source/. "$ROOT/source/"
if [ -f /srv/hexo-blog/.npmrc ]; then cp /srv/hexo-blog/.npmrc "$APP/.npmrc"; fi

echo "[3/9] 安装依赖"
cd "$APP"
npm install --omit=dev --no-audit --no-fund --registry=https://registry.npmmirror.com

echo "[4/9] 写入生产环境配置（保留已有 .env）"
if [ ! -f "$APP/.env" ]; then
  SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
  cat > "$APP/.env" <<ENV
NODE_ENV=production
PORT=3001
HOST=127.0.0.1
SITE_URL=https://audience.ink
SITE_DIR=$ROOT
HEXO_SOURCE=$ROOT/source
BLOG_DB=$APP/data/blog.db
SESSION_SECRET=$SECRET
ADMIN_USERNAME=admin
TRUST_PROXY=1
WALINE_DB=
ENV
  chmod 600 "$APP/.env"
fi

echo "[5/9] 导入内容、管理员与评论"
npm run import
node scripts/import-admin-user.js

echo "[6/9] 运行单元测试"
node --test test/*.test.js

echo "[7/9] 设置权限与 systemd"
chown -R "$OWNER:$OWNER" "$ROOT"
install -m 644 /tmp/blog.service /etc/systemd/system/blog.service
systemctl daemon-reload
systemctl enable blog.service >/dev/null
systemctl restart blog.service

echo "[8/9] 本地健康检查"
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3001/healthz >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:3001/healthz
echo
curl -fsS -o /dev/null -w 'home=%{http_code}\n' http://127.0.0.1:3001/
curl -fsS -o /dev/null -w 'admin-login=%{http_code}\n' http://127.0.0.1:3001/admin/login
curl -fsS -o /dev/null -w 'post=%{http_code}\n' http://127.0.0.1:3001/2026/10/24/performance-works/

echo "[9/9] 完成。Caddy 切换需单独执行。"
