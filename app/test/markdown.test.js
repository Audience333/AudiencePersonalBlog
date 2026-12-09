import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../server/markdown.js";
import { parseMarkdownFile, serializePost } from "../server/import-md.js";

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

test("Markdown 外部链接补充 rel", () => {
  const out = renderMarkdown("[外部](https://example.com/a)");
  assert.match(out.html, /target="_blank"/);
  assert.match(out.html, /rel="noopener noreferrer"/);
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
