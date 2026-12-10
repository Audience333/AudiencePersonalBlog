set -e
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log('published', db.prepare("SELECT COUNT(*) n FROM posts WHERE status='published'").get().n);
console.log('temp posts', db.prepare("SELECT COUNT(*) n FROM posts WHERE slug LIKE 'publish-check-%'").get().n);
console.log('drafts', db.prepare("SELECT id,slug,title,status FROM posts WHERE status='draft'").all());
console.log('temp sessions', db.prepare("SELECT COUNT(*) n FROM sessions WHERE ip_hash='verify'").get().n);
db.close();
NODE
