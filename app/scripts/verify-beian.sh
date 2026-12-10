set -e
cd /srv/blog/app
node - <<'NODE'
const D = require('better-sqlite3');
const db = new D('data/blog.db');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const set = (k, v) => db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
const del = (k) => db.prepare("DELETE FROM settings WHERE key=?").run(k);

(async () => {
  set('icp', '测试ICP备00000000号-1');
  set('police_icp', '测试公网安备 11010502000000号');
  set('police_icp_url', '');
  await sleep(2200);
  let html = await (await fetch('http://127.0.0.1:3001/')).text();
  console.log('ICP 显示:', html.includes('测试ICP备00000000号-1'));
  console.log('公安备案显示:', html.includes('测试公网安备 11010502000000号'));
  console.log('公安链接正确:', html.includes('beian.mps.gov.cn/#/query/webSearch?code=11010502000000'));

  del('icp'); del('police_icp'); del('police_icp_url');
  await sleep(2200);
  html = await (await fetch('http://127.0.0.1:3001/')).text();
  console.log('清理后不显示测试备案:', !html.includes('测试ICP备') && !html.includes('测试公网安备'));
  db.close();
})();
NODE
grep -n 's-police' /srv/blog/app/views/admin/settings.ejs
