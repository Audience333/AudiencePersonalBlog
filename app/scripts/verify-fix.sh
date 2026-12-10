set -e
cd /srv/blog/app
echo '--- 修复草稿 slug ---'
node scripts/repair-draft-slugs.js
echo '--- 生产发布链路 ---'
node scripts/verify-prod-publish.js
echo '--- 部署文件检查 ---'
grep -n 'name="intent"' views/admin/editor.ejs | head -2
node --input-type=module -e "
import { parseMarkdownFile } from './server/import-md.js';
const r = parseMarkdownFile(Buffer.from('# 算法基础——贪心算法\n\n正文'), 'ç®—æ³•åŸºç¡€.md');
console.log('import title:', r.title, '| slug:', r.slug);
"
echo '--- 当前草稿 ---'
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db', { readonly: true });
console.log(db.prepare("SELECT id,slug,title,status FROM posts WHERE status='draft' ORDER BY updated_at DESC").all());
db.close();
NODE
