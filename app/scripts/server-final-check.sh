set -e
journalctl -u blog.service --since '2026-12-09 21:33:30' --no-pager | grep -iE 'error|exception|failed' || echo 'redeploy: no errors'
echo '--- db ---'
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log('published posts', db.prepare("SELECT COUNT(*) n FROM posts WHERE status='published'").get().n);
console.log('comments', db.prepare('SELECT COUNT(*) n FROM comments').get().n);
console.log('admins', db.prepare('SELECT COUNT(*) n FROM users').get().n);
db.close();
NODE
echo '--- sitemap ---'
curl -s http://127.0.0.1:3001/sitemap.xml | grep -o '<loc>[^<]*</loc>' | head -10
echo '--- backups ---'
ls -1 /srv/blog/app/data/backups | tail -3
