set -e
ls -l /srv/blog/app/.env
systemctl status blog.service --no-pager | head -8
echo '--- db posts ---'
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log(db.prepare('SELECT id,slug,title,status,published_at FROM posts ORDER BY published_at DESC').all());
db.close();
NODE
echo '--- old public urls ---'
find /srv/hexo-blog/public -mindepth 4 -maxdepth 4 -name index.html | grep -E '/20[0-9]{2}/' | sort
echo '--- source posts ---'
ls -l /srv/blog/source/_posts
