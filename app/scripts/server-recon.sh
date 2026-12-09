set -e
echo '--- Caddyfile ---'
cat /etc/caddy/Caddyfile
echo '--- waline schema ---'
node - <<'NODE'
const D = require('/srv/waline/node_modules/better-sqlite3');
const db = new D('/srv/waline/data/waline.sqlite', { readonly: true });
console.log(db.prepare('PRAGMA table_info(wl_Comment)').all().map((c) => c.name).join(','));
console.log('comments', db.prepare('SELECT COUNT(*) n FROM wl_Comment').get().n);
console.log(db.prepare('SELECT id,pid,rid,status,url,nick FROM wl_Comment ORDER BY id LIMIT 3').all());
db.close();
NODE
echo '--- admin user ---'
node - <<'NODE'
const D = require('/srv/admin/node_modules/better-sqlite3');
const db = new D('/srv/admin/data/admin.db', { readonly: true });
console.log(db.prepare('SELECT id,username,substr(password_hash,1,7) p FROM users').all());
db.close();
NODE
echo '--- admin systemd ---'
systemctl cat admin.service | head -30
echo '--- dirs ---'
du -sh /srv/hexo-blog/source/fonts /srv/hexo-blog/source/img /srv/waline/data 2>/dev/null
