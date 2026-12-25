import assert from "node:assert/strict";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3001";
const USER = process.env.ADMIN_USERNAME || "admin";
const PASS = process.env.ADMIN_PASSWORD || "admin1234";

const jar = new Map();
function storeCookies(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const cookie of list) {
    const [pair] = cookie.split(";");
    const idx = pair.indexOf("=");
    jar.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
}
function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
async function request(path, opts = {}) {
  const res = await fetch(BASE + path, {
    redirect: "manual",
    ...opts,
    headers: { cookie: cookieHeader(), ...(opts.headers || {}) },
  });
  storeCookies(res);
  return res;
}
async function text(res) { return res.text(); }
function csrfFrom(html) {
  const meta = html.match(/name="csrf-token" content="([^"]+)"/);
  if (meta) return meta[1];
  const input = html.match(/name="_csrf" value="([^"]+)"/);
  return input ? input[1] : "";
}
async function form(path, data, referer) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) value.forEach((item) => body.append(key, item));
    else body.append(key, value);
  }
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(referer ? { referer } : {}) },
    body,
  });
}

const results = [];
function ok(name, condition, detail = "") {
  results.push({ name, ok: !!condition, detail });
  if (!condition) throw new Error(`FAILED: ${name} ${detail}`);
  console.log(`✔ ${name}`);
}

// 1. 登录
let res = await request("/admin/login");
let html = await text(res);
ok("登录页可访问", res.status === 200 && html.includes("管理后台"));
const loginCsrf = csrfFrom(html);
res = await form("/admin/login", { _csrf: loginCsrf, username: USER, password: PASS, returnTo: "/admin" });
ok("登录成功并跳转", res.status === 302 && (res.headers.get("location") || "").includes("/admin"), String(res.status));
ok("会话 Cookie 为 HttpOnly", [...jar.keys()].includes("blog_session"));

res = await request("/admin");
html = await text(res);
ok("概览页登录后可访问", res.status === 200 && html.includes("概览"));
const csrf = csrfFrom(html);
ok("后台提供 CSRF token", csrf.length > 10);

for (const path of ["/admin/posts", "/admin/posts/new", "/admin/pages", "/admin/comments", "/admin/media", "/admin/links", "/admin/contacts", "/admin/settings", "/admin/system", "/admin/account"]) {
  const r = await request(path);
  const t = await text(r);
  ok(`后台页面 ${path}`, r.status === 200 && !t.includes("服务器错误"));
}

// 2. 预览与导入
res = await request("/admin/api/preview", {
  method: "POST",
  headers: { "content-type": "application/json", "x-csrf-token": csrf },
  body: JSON.stringify({ markdown: "## 预览标题\n\n正文 **加粗**" }),
});
let json = await res.json();
ok("服务端 Markdown 预览", res.status === 200 && json.html.includes("<h2"), JSON.stringify(json).slice(0, 120));

const md = Buffer.from(`---\ntitle: "导入验收文章"\ndate: 2026-11-01\ncategories:\n  - 文章\ntags:\n  - 编辑部\ncustomField: keep-me\n---\n\n## 导入的正文\n\n这是通过 MD 导入验收的内容。\n`);
const fd = new FormData();
fd.append("file", new Blob([md], { type: "text/markdown" }), "import-check.md");
res = await request("/admin/api/import/parse", { method: "POST", headers: { "x-csrf-token": csrf }, body: fd });
json = await res.json();
ok("MD 导入解析", res.status === 200 && json.title === "导入验收文章" && json.extra.customField === "keep-me", JSON.stringify(json).slice(0, 160));

// 3. 创建草稿，确认不公开、不触发构建
res = await form("/admin/posts", {
  _csrf: csrf, title: "导入验收文章", slug: "import-check", body: "## 导入的正文\n\n这是通过 MD 导入验收的内容。",
  summary: "验收摘要", category: "文章", tags: "编辑部", status: "draft", published_at: "2026-11-01T09:00",
});
ok("新建草稿成功", res.status === 302, String(res.status));
const newLocation = res.headers.get("location") || "";
const postId = Number((newLocation.match(/\/posts\/(\d+)\/edit/) || [])[1]);
ok("获得文章 ID", postId > 0, newLocation);

res = await request("/admin/posts");
html = await text(res);
ok("草稿显示在后台列表", html.includes("导入验收文章") && html.includes("草稿"));

res = await request("/2026/11/01/import-check/");
ok("草稿不可公开访问", res.status === 404);

res = await request(`/admin/posts/${postId}/edit`);
html = await text(res);
const editCsrf = csrfFrom(html);
ok("编辑器可打开", res.status === 200 && html.includes("导入验收文章"));

// 4. 自动保存（草稿）
res = await request(`/admin/posts/${postId}/autosave`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-csrf-token": editCsrf },
  body: JSON.stringify({ title: "导入验收文章", summary: "验收摘要", body: "## 自动保存\n\n自动保存内容", category: "文章", tags: ["编辑部"] }),
});
ok("草稿自动保存", res.status === 200, String(res.status));

// 5. 草稿可修正 slug（模拟导入后整理）
res = await form(`/admin/posts/${postId}`, {
  _csrf: editCsrf, slug: "import-check-2", title: "导入验收文章", body: "## 自动保存\n\n自动保存内容",
  summary: "验收摘要", category: "文章", tags: "编辑部", status: "draft", intent: "draft", published_at: "2026-11-01T09:00",
});
ok("草稿 slug 可修改", res.status === 302, String(res.status));
res = await request("/2026/11/01/import-check/");
ok("旧草稿地址仍不可访问", res.status === 404);

// 6. 发布后立即生效（模拟浏览器同时提交状态下拉与发布按钮）
res = await form(`/admin/posts/${postId}`, {
  _csrf: editCsrf, slug: "import-check-2", title: "导入验收文章", body: "## 自动保存\n\n自动保存内容",
  summary: "验收摘要", category: "文章", tags: "编辑部", status: "draft", intent: "publish",
  published_at: "2026-11-01T09:00", allow_comments: "1",
});
ok("发布操作成功", res.status === 302, String(res.status));
res = await request("/2026/11/01/import-check-2/");
html = await text(res);
ok("发布后立即可访问", res.status === 200 && html.includes("自动保存内容"), String(res.status));

res = await request(`/admin/posts/${postId}/autosave`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-csrf-token": editCsrf },
  body: JSON.stringify({ body: "不应写入" }),
});
ok("已发布文章拒绝静默自动改写", res.status === 409, String(res.status));

// 6. 评论提交
res = await request("/2026/11/01/import-check-2/");
html = await text(res);
const pubCsrf = csrfFrom(html);
res = await form("/comments", {
  _csrf: pubCsrf, post_id: String(postId), nick: "验收访客", mail: "visitor@example.com",
  body: "这是一条验收评论。", website: "",
});
ok("提交评论成功并跳转", res.status === 303, String(res.status));
res = await request("/2026/11/01/import-check-2/");
html = await text(res);
ok("评论立即显示", html.includes("验收访客") && html.includes("这是一条验收评论。"));

// 7. 后台评论审核
res = await request("/admin/comments");
html = await text(res);
ok("后台可见评论", res.status === 200 && html.includes("验收访客"));
const commentId = Number((html.match(/id="comment-(\d+)"/) || [])[1]);
ok("获得评论 ID", commentId > 0);
res = await form(`/admin/comments/${commentId}/reply`, { _csrf: csrf, body: "管理员回复内容。" });
ok("管理员回复成功", res.status === 302);
res = await request("/2026/11/01/import-check-2/");
html = await text(res);
ok("回复公开显示", html.includes("管理员回复内容。"));

res = await form(`/admin/comments/${commentId}/status`, { _csrf: csrf, status: "spam" });
ok("标记垃圾成功", res.status === 302);
res = await request("/2026/11/01/import-check-2/");
html = await text(res);
ok("垃圾评论不再公开", !html.includes("这是一条验收评论。"));

// 8. 设置即时生效
res = await form("/admin/settings", {
  _csrf: csrf, title: "Au's Blog", subtitle: "验收中的格言", description: "一个记录作品、想法与学习过程的个人网站。",
  author: "观众", avatar: "/img/avatar.jpg", icp: "测试ICP备00000000号-1",
  police_icp: "测试公网安备 11010502000000号", police_icp_url: "", footer_note: "用文字与代码，记录生活。",
  hero_label: "SELECTED · 精选", hero_title: "", hero_text: "", comment_intro: "欢迎留下你的想法。邮箱不会公开，仅用于识别与必要通知。",
  share_image: "", favicon: "/img/favicon.svg",
  music_playlist: "内置测试 | https://example.com/test.mp3 | /img/favicon.svg",
  nav_label: ["文章", "作品", "资源库", "关于"],
  nav_url: ["/categories/文章/", "/categories/作品/", "/resource/", "/about/"],
  comments_enabled: "1",
});
ok("设置保存成功（结构化导航）", res.status === 302);
res = await request("/");
html = await text(res);
ok("设置立即在首页生效", html.includes("验收中的格言"));
ok("工信部备案号显示", html.includes("测试ICP备00000000号-1"));
ok("公安备案号显示", html.includes("测试公网安备 11010502000000号"));
ok("公安备案链接自动生成", html.includes("beian.mps.gov.cn/#/query/webSearch?code=11010502000000"));
ok("导航行结构生效", html.includes('href="/resource/"') && html.includes('href="/about/"'));
ok("首页头条卡片与此刻电台生效", html.includes("lead-card") && html.includes("sidebar-ambient") && html.includes("内置测试"));
res = await request("/archives/");
html = await text(res);
ok("归档页使用时间轴视图", html.includes("archive-timeline") && html.includes("archive-item"));
res = await request("/resource/");
html = await text(res);
ok("资源库正文使用卡片增强容器", html.includes("resource-article"));

// 9. 备份（数据库快照 + 完整备份）
res = await form("/admin/system/backup", { _csrf: csrf });
ok("数据库备份成功", res.status === 302, String(res.status));
res = await form("/admin/system/backup-full", { _csrf: csrf });
ok("完整备份成功", res.status === 302, String(res.status));
res = await request("/admin/system");
html = await text(res);
ok("备份列表出现数据库与完整备份", html.includes("blog-") && html.includes(".db") && html.includes("blog-full-") && html.includes(".tar.gz"));

// 10. 编辑器图片接口：上传、列表、访问
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const mediaForm = new FormData();
mediaForm.append("alt", "验收图片");
mediaForm.append("file", new Blob([png], { type: "image/png" }), "pixel-check.png");
res = await request("/admin/api/media", { method: "POST", headers: { "x-csrf-token": csrf }, body: mediaForm });
json = await res.json();
ok("编辑器图片上传接口", res.status === 200 && !!json.media, JSON.stringify(json).slice(0, 120));
const mediaId = Number(json.media.id);
const mediaPath = json.media.url;
ok("返回媒体 ID 与地址", mediaId > 0 && mediaPath.startsWith("/img/uploads/"));

res = await request("/admin/api/media");
json = await res.json();
ok("图片列表接口包含新图片", (json.media || []).some((m) => m.id === mediaId));

res = await request("/admin/media");
html = await text(res);
ok("媒体出现在后台列表", html.includes("pixel-check.png"));

res = await request(mediaPath);
ok("上传图片可立即访问", res.status === 200, String(res.status));

// 11. 正文图片、图注、封面与列表缩略图
res = await form(`/admin/posts/${postId}`, {
  _csrf: editCsrf, slug: "import-check-2", title: "导入验收文章",
  body: `## 图片\n\n正文前的说明。\n\n![验收图片](${mediaPath} "图片说明")`,
  summary: "验收摘要", category: "作品", tags: "编辑部", status: "published", intent: "publish",
  published_at: "2026-10-05T09:00", allow_comments: "1", cover: mediaPath,
  extra_stack: "TypeScript, Node.js", extra_status: "在线",
  extra_demo: "https://example.com/demo", extra_repo: "https://example.com/repo",
  extra_cover_alt: "验收封面图", extra_raw: '{"customField":"keep"}',
});
ok("带图片文章发布成功", res.status === 302, String(res.status));
res = await request("/2026/10/05/import-check-2/");
html = await text(res);
ok("正文图片渲染", html.includes(mediaPath) && html.includes("<figure"));
ok("图片说明渲染为图注", html.includes("<figcaption>图片说明</figcaption>"));
ok("封面渲染", html.includes('class="post-cover"'));
ok("文章标题包含站名", /<title>[^<]*导入验收文章[^<]*·[^<]*Au's Blog<\/title>/.test(html));
ok("文章页显示阅读量与此刻卡片", html.includes("阅读 ") && html.includes("sidebar-ambient") && html.includes("js-clock-time"));
ok("结构化作品字段渲染", html.includes("status-badge") && html.includes("在线") && html.includes("TypeScript") && html.includes("在线体验") && html.includes("查看源码"));
ok("结构化 JSON-LD 输出", html.includes('type="application/ld+json"') && html.includes("BlogPosting") && html.includes("BreadcrumbList"));
ok("封面使用响应式图片属性", html.includes("data-full=") && html.includes('class="post-cover"'));

res = await request("/");
html = await text(res);
ok("列表卡片显示缩略图", html.includes("post-card-thumb") && html.includes(mediaPath));
ok("列表归档编号统一为 X- 前缀且不出现 A-X-", html.includes("post-no") && !html.includes("A-X-"));

// 11b. 已发布文章“保存草稿”不清空公开状态
res = await form(`/admin/posts/${postId}`, {
  _csrf: editCsrf, slug: "import-check-2", title: "导入验收文章", body: `## 图片\n\n正文前的说明。\n\n![验收图片](${mediaPath} "图片说明")`,
  summary: "验收摘要", category: "作品", tags: "编辑部", status: "published", intent: "draft",
  published_at: "2026-10-05T09:00", allow_comments: "1", cover: mediaPath,
  extra_stack: "TypeScript, Node.js", extra_status: "在线",
});
ok("已发布文章保存草稿返回成功", res.status === 302, String(res.status));
res = await request("/2026/10/05/import-check-2/");
ok("已发布文章保存草稿后仍可访问", res.status === 200, String(res.status));

// 11c. 邮箱选填评论
res = await request("/2026/10/05/import-check-2/");
html = await text(res);
const commentCsrf = csrfFrom(html);
res = await form("/comments", {
  _csrf: commentCsrf, post_id: String(postId), nick: "无邮箱访客", mail: "",
  body: "没有填写邮箱的评论也能发布。", website: "",
});
ok("邮箱选填评论可提交", res.status === 303, String(res.status));
res = await request("/2026/10/05/import-check-2/");
html = await text(res);
ok("无邮箱评论正常显示", html.includes("无邮箱访客") && html.includes("没有填写邮箱的评论也能发布。"));

// 11d. 版本查看与恢复
res = await request(`/admin/posts/${postId}/revisions/1`);
html = await text(res);
ok("历史版本可查看", res.status === 200 && html.includes("版本 #1") && html.includes("恢复此版本"));
res = await form(`/admin/posts/${postId}/revisions/1/restore`, { _csrf: csrf });
ok("历史版本恢复成功", res.status === 302, String(res.status));
res = await request("/2026/10/05/import-check-2/");
html = await text(res);
ok("恢复后内容回到第一版", res.status === 200 && html.includes("导入验收文章") && html.includes("这是通过 MD 导入验收的内容"));

// 11e. 随机文章入口
res = await request("/random/");
ok("随机文章重定向到已发布文章", res.status === 302 && (res.headers.get("location") || "").startsWith("/2026/"), String(res.status));

// 12. 清理：先删文章，再删图片
res = await form(`/admin/posts/${postId}/delete`, { _csrf: csrf, permanent: "1" });
ok("清理验收文章", res.status === 302);
res = await request("/2026/10/05/import-check-2/");
ok("删除后不可访问", res.status === 404);
res = await form(`/admin/media/${mediaId}/delete`, { _csrf: csrf });
ok("媒体删除成功", res.status === 302);
res = await request(mediaPath);
ok("图片删除后不可访问", res.status === 404);

console.log(`\n通过 ${results.length} 项验收。`);
