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
  ["/", "Au's Blog"],
  ["/2026/11/19/post-20261119-igqw/", "算法基础"],
  ["/2026/12/24/post-20261224-2bb7/", "回溯法"],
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

for (const path of ["/search.xml", "/atom.xml", "/rss2.xml", "/sitemap.xml", "/robots.txt", "/sw.js", "/css/site.css", "/css/audience.css", "/js/site.js", "/js/ambient.js", "/js/audience.js", "/js/admin.js", "/fonts/misans.css", "/img/avatar.jpg"]) {
  const res = await req(path);
  ok(`资源 ${path}`, res.status === 200, String(res.status));
}

let res = await req("/does-not-exist/");
ok("未知路径返回 404", res.status === 404, String(res.status));

res = await req("/");
let html = await res.text();
ok("首页只有一个 h1", (html.match(/<h1[\s>]/g) || []).length === 1);
ok("CSP 已启用且脚本带 nonce", /default-src 'self'/.test(res.headers.get("content-security-policy") || "") && /script-src 'self' 'nonce-/.test(res.headers.get("content-security-policy") || ""));
ok("HSTS 已启用", /max-age=31536000/.test(res.headers.get("strict-transport-security") || ""));
ok("首页输出 WebSite 结构化数据", html.includes('type="application/ld+json"') && html.includes('"WebSite"'));
ok("首页归档编号统一（无 A-X-）", !html.includes("A-X-") && html.includes('class="post-no"'));
ok("首页提供全部文章入口", html.includes("全部文章") && html.includes('href="/archives/"'));
ok("首页头条卡片与双列容器存在", html.includes("lead-card") && html.includes("post-cards"));
ok("首页有此刻/电台卡片与页脚浏览量", html.includes("sidebar-ambient") && html.includes("js-clock-time") && html.includes("player-play") && html.includes("footer-views"));

res = await req("/api/weather");
const weather = await res.json();
ok("天气接口可用", res.status === 200 && weather.ok === true && typeof weather.temp === "number" && !!weather.text, `${res.status} ${JSON.stringify(weather).slice(0, 100)}`);

res = await req("/2026/12/24/post-20261224-2bb7/");
html = await res.text();
ok("文章标题包含站名", /<title>[^<]*回溯法[^<]*·[^<]*Au's Blog<\/title>/.test(html));
ok("文章输出 BlogPosting 与 BreadcrumbList", html.includes('"BlogPosting"') && html.includes('"BreadcrumbList"'));
ok("代码块带语言标签与复制按钮", html.includes('class="code-block"') && html.includes("data-copy-code") && html.includes("C++"));
ok("文章页提供评论锚点入口", html.includes("post-meta-link") && html.includes('href="#comments"'));
ok("文章页带响应式图片与 OG 元数据", html.includes('property="og:image"') && html.includes('name="twitter:card"'));
const firstViewMatch = html.match(/阅读\s*([\d,]+)/);
const secondRes = await req("/2026/12/24/post-20261224-2bb7/");
const secondHtml = await secondRes.text();
const secondViewMatch = secondHtml.match(/阅读\s*([\d,]+)/);
ok("文章阅读量会累加", !!firstViewMatch && !!secondViewMatch && Number(secondViewMatch[1].replaceAll(",", "")) > Number(firstViewMatch[1].replaceAll(",", "")));

res = await req("/2026/11/30/leshan/");
html = await res.text();
ok("正文重复标题已自动去除", !html.includes("<p>偷得浮生一日闲</p>") && html.includes("在一个平平无奇的周末"));

res = await req("/about/");
html = await res.text();
ok("关于页社交链接带 rel=me", html.includes('rel="noopener noreferrer me"'));

res = await req("/link/");
html = await res.text();
ok("友链页展示本站信息与复制按钮", html.includes("site-info-card") && html.includes("本站信息") && html.includes("data-copy-value"));
ok("友链页使用友链卡片网格", html.includes("friends-grid") && html.includes("friend-card"));
ok("友链页没有空白正文卡片", !html.includes('class="article-card"'));
ok("友链页侧栏不重复展示友链卡片", (html.match(/全部友链 →/g) || []).length === 0);

res = await req("/archives/");
html = await res.text();
ok("归档页使用紧凑时间轴", html.includes("archive-timeline") && html.includes("archive-item") && !html.includes("post-card-thumb"));

res = await req("/resource/");
html = await res.text();
ok("资源库使用卡片增强容器", html.includes("resource-article"));

res = await req("/random/");
ok("随机文章入口返回 302", res.status === 302 && /\/\d{4}\/\d{2}\/\d{2}\//.test(res.headers.get("location") || ""), String(res.status));

res = await req("/categories/%E6%96%87%E7%AB%A0/");
html = await res.text();
ok("栏目页正常渲染", res.status === 200 && html.includes("档案列表"));

// 生产评论写入（不填邮箱）
const postPath = "/2026/10/24/performance-works/";
res = await req(postPath);
html = await res.text();
const csrf = (html.match(/name="_csrf" value="([^"]+)"/) || [])[1];
const postId = (html.match(/name="post_id" value="(\d+)"/) || [])[1];
ok("文章页提供评论表单", !!csrf && !!postId);
const marker = `PROD_SMOKE_20261225 生产验收评论 ${Date.now()}`;
res = await req("/comments", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE },
  body: new URLSearchParams({ _csrf: csrf, post_id: postId, nick: "部署验收", mail: "", body: marker, website: "" }),
});
ok("生产评论（邮箱选填）提交成功", res.status === 303, String(res.status));
res = await req(postPath);
html = await res.text();
ok("生产评论立即公开", html.includes(marker));

console.log(`\nMARKER=${marker}`);
console.log(`通过 ${results.length} 项生产验收。`);
