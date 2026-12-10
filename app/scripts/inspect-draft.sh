set -e
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log('recent posts:');
console.log(db.prepare('SELECT id,slug,title,status,created_at,updated_at FROM posts ORDER BY updated_at DESC LIMIT 6').all());
console.log('recent audit:');
console.log(db.prepare('SELECT action,target_type,target_id,detail,created_at FROM audit_logs ORDER BY id DESC LIMIT 12').all());
db.close();
NODE
echo '--- log ---'
journalctl -u blog.service --since '2026-12-09 21:40:00' --no-pager | tail -30
