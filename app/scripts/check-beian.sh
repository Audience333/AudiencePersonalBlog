set -e
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log(db.prepare("SELECT key,value FROM settings WHERE key IN ('icp','police_icp','police_icp_url','footer_note')").all());
db.close();
NODE
