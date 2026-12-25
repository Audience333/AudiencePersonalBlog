import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-md-test-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { renderMarkdown } = await import("../server/markdown.js");
const { parseMarkdownFile, serializePost } = await import("../server/import-md.js");
const { default: db } = await import("../server/db.js");

test.after(() => {
  try { db.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("Markdown 渲染保留标题 id 与目录", () => {
  const out = renderMarkdown("## 第一节\n\n正文\n\n### 小节\n\n正文");
  assert.match(out.html, /<h2 id="第一节">/);
  assert.equal(out.toc.length, 2);
  assert.equal(out.toc[0].level, 2);
});

test("Markdown 渲染移除脚本与事件属性", () => {
  const out = renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[坏链接](javascript:alert(1))');
  assert.doesNotMatch(out.html, /<script/i);
  assert.doesNotMatch(out.html, /onerror/i);
  assert.doesNotMatch(out.html, /javascript:/i);
});

test("带说明的图片渲染为图注", () => {
  const out = renderMarkdown('![示意图](/img/uploads/demo.png "图片说明")');
  assert.match(out.html, /<figure class="md-figure">/);
  assert.match(out.html, /<figcaption>图片说明<\/figcaption>/);
  assert.match(out.html, /loading="lazy"/);
});

test("Markdown 外部链接补充 rel", () => {
  const out = renderMarkdown("[外部](https://example.com/a)");
  assert.match(out.html, /target="_blank"/);
  assert.match(out.html, /rel="noopener noreferrer"/);
});

test("关于页链接支持 rel=me", () => {
  const out = renderMarkdown("[GitHub](https://github.com/Audience333)", { relMe: true });
  assert.match(out.html, /rel="noopener noreferrer me"/);
});

test("代码块带语言标签与复制按钮", () => {
  const out = renderMarkdown("```cpp\nint main() { return 0; }\n```");
  assert.match(out.html, /class="code-block"/);
  assert.match(out.html, /class="code-lang">C\+\+</);
  assert.match(out.html, /data-copy-code/);
  assert.match(out.html, /<pre><code class="language-cpp">/);
});

test("正文图片保留灯箱原图地址", () => {
  const out = renderMarkdown("![示意图](https://example.com/demo.png)");
  assert.match(out.html, /data-full="https:\/\/example.com\/demo.png"/);
  assert.match(out.html, /loading="lazy"/);
});

test("正文开头重复标题会被清理", () => {
  const byHeading = renderMarkdown("## 算法基础——回溯法\n\n### 排列\n\n内容", { title: "算法基础——回溯法" });
  assert.doesNotMatch(byHeading.html, /<h2[^>]*>算法基础——回溯法<\/h2>/);
  assert.match(byHeading.html, /<h3 id="排列">/);
  const byParagraph = renderMarkdown("偷得浮生一日闲\n\n在一个周末。", { title: "偷得浮生一日闲" });
  assert.doesNotMatch(byParagraph.html, /<p>偷得浮生一日闲<\/p>/);
  assert.match(byParagraph.html, /<p>在一个周末。<\/p>/);
  const kept = renderMarkdown("## 另一个标题\n\n内容", { title: "原题" });
  assert.match(kept.html, /另一个标题/);
});

test("导入有 Front Matter 的 Markdown", () => {
  const raw = Buffer.from(`---\ntitle: "测试文章"\ndate: 2026-10-01\ncategories:\n  - 文章\ntags:\n  - 文艺部\ncustom: 保留\n---\n\n正文第一段。\n`);
  const parsed = parseMarkdownFile(raw, "hello-post.md");
  assert.equal(parsed.title, "测试文章");
  assert.equal(parsed.slug, "hello-post");
  assert.deepEqual(parsed.categories, ["文章"]);
  assert.deepEqual(parsed.tags, ["文艺部"]);
  assert.equal(parsed.extra.custom, "保留");
  assert.equal(parsed.unknownKeys.includes("custom"), true);
  assert.equal(parsed.body.trim(), "正文第一段。");
});

test("导入无 Front Matter 的文件生成草稿信息", () => {
  const parsed = parseMarkdownFile(Buffer.from("只有正文"), "plain.md");
  assert.equal(parsed.title, "plain");
  assert.equal(parsed.slug, "plain");
  assert.equal(parsed.warnings.length > 0, true);
});

test("无 Front Matter 时优先使用正文 H1 作为标题", () => {
  const parsed = parseMarkdownFile(Buffer.from("# 算法基础——动态规划\n\n正文"), "plain.md");
  assert.equal(parsed.title, "算法基础——动态规划");
  assert.equal(parsed.slug, "plain");
});

test("乱码文件名可修复，并回退到正文标题", () => {
  const parsed = parseMarkdownFile(Buffer.from("# 算法基础——贪心算法\n\n正文"), "ç®—æ³•åŸºç¡€.md");
  assert.equal(parsed.title, "算法基础——贪心算法");
  assert.match(parsed.slug, /^post-\d{8}-[0-9a-f]{4}$/);
  assert.equal(parsed.warnings.some((w) => w.includes("文件名编码异常")), true);
});

test("中文文件名生成可用的日期 slug", () => {
  const parsed = parseMarkdownFile(Buffer.from("只有正文"), "算法基础.md");
  assert.equal(parsed.title, "算法基础");
  assert.match(parsed.slug, /^post-\d{8}-[0-9a-f]{4}$/);
});

test("GBK 编码的 Markdown 可自动解码", () => {
  // "# 算法\n\n正文" 的 GBK 字节
  const gbk = Buffer.from([0x23, 0x20, 0xcb, 0xe3, 0xb7, 0xa8, 0x0a, 0x0a, 0xd5, 0xfd, 0xce, 0xc4]);
  const parsed = parseMarkdownFile(gbk, "gbk-note.md");
  assert.equal(parsed.title, "算法");
  assert.equal(parsed.warnings.some((w) => w.includes("GBK")), true);
});

test("Front Matter 中的乱码标题也会修复", () => {
  const raw = Buffer.from("---\ntitle: \"ç®—æ³•\"\n---\n\n正文");
  const parsed = parseMarkdownFile(raw, "title-check.md");
  assert.equal(parsed.title, "算法");
});

test("导出与导入往返保留正文和扩展字段", () => {
  const post = {
    title: "往返测试",
    summary: "摘要",
    body: "## 标题\n\n正文",
    published_at: "2026-10-01T00:00:00.000Z",
    category_name: "作品",
    tags: [{ name: "工程科" }],
    archive_id: "X-009",
    extra: { stack: ["Node"] },
  };
  const md = serializePost(post);
  const parsed = parseMarkdownFile(Buffer.from(md), "roundtrip.md");
  assert.equal(parsed.title, "往返测试");
  assert.equal(parsed.body.trim(), "## 标题\n\n正文");
  assert.deepEqual(parsed.categories, ["作品"]);
  assert.deepEqual(parsed.tags, ["工程科"]);
  assert.equal(parsed.extra.stack[0], "Node");
});
