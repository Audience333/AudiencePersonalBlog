import assert from "node:assert/strict";

const BASE = process.env.BASE_URL || "https://audience.ink";
const jar = new Map();

function store(res) {
  for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
}
function cookie() { return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { redirect: "manual", ...opts, headers: { cookie: cookie(), ...(opts.headers || {}) } });
  store(res);
  return res;
}
const results = [];
function ok(name, cond, detail = "") {
  results.push({ name, cond: !!cond });
  if (!cond) throw new Error(`FAILED ${name} ${detail}`);
  console.log(`✔ ${name}`);
}

const pages = [
  ["/", "观众 · 作品与博客"],
  ["/2026/11/19/post-20261119-igqw/", "算法基础"],
  ["/2026/10/24/performance-works/", "展演作品"],
  ["/2026/10/01/rhine-archive-terminal/", "莱茵档案终端"],
  ["/2026/09/17/site-begins-here/", "网站从这里开始"],
  ["/2026/01/01/personal-website/", "个人网站"],
  ["/categories/%E6%96%87%E7%AB%A0/", "文章"],
  ["/categories/%E4%BD%9C%E5%93%81/", "作品"],
  ["/archives/", "归档"],
  ["/about/", "关于"],
  ["/resource/", "资源库"],
  ["/link/", "友情链接"],
];
for (const [path, needle] of pages) {
  const res = await req(path);
  const html = await res.text();
  ok(`HTTPS ${path}`, res.status === 200 && html.includes(needle) && !html.includes("<%"), String(res.status));
}

for (const path of ["/search.xml", "/atom.xml", "/rss2.xml", "/sitemap.xml", "/robots.txt", "/sw.js", "/css/site.css", "/js/admin.js", "/fonts/misans.css", "/img/avatar.jpg"]) {
  const res = await req(path);
  ok(`资源 ${path}`, res.status === 200, String(res.status));
}

let res = await req("/does-not-exist/");
ok("未知路径返回 404", res.status === 404, String(res.status));

res = await req("/");
let html = await res.text();
ok("首页只有一个 h1", (html.match(/<h1[\s>]/g) || []).length === 1);
ok("CSP 已启用", /default-src 'self'/.test(res.headers.get("content-security-policy") || ""));
ok("HSTS 已启用", /max-age=31536000/.test(res.headers.get("strict-transport-security") || ""));

// 生产评论写入
const postPath = "/2026/10/24/performance-works/";
res = await req(postPath);
html = await res.text();
const csrf = (html.match(/name="_csrf" value="([^"]+)"/) || [])[1];
const postId = (html.match(/name="post_id" value="(\d+)"/) || [])[1];
ok("文章页提供评论表单", !!csrf && !!postId);
const marker = `PROD_SMOKE_20261209 生产验收评论 ${Date.now()}`;
res = await req("/comments", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE },
  body: new URLSearchParams({ _csrf: csrf, post_id: postId, nick: "部署验收", mail: "deploy@example.com", body: marker, website: "" }),
});
ok("生产评论提交成功", res.status === 303, String(res.status));
res = await req(postPath);
html = await res.text();
ok("生产评论立即公开", html.includes(marker));

console.log(`\nMARKER=${marker}`);
console.log(`通过 ${results.length} 项生产验收。`);
