import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-post-defaults-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { default: db } = await import("../server/db.js");
const content = await import("../server/content.js");

test.after(() => {
  try { db.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("slug 自动生成并避免重名", () => {
  const first = content.savePost({ title: "Hello World", body: "正文", status: "draft" });
  assert.equal(first.slug, "hello-world");
  const second = content.savePost({ title: "Hello World", body: "另一篇", status: "draft" });
  assert.equal(second.slug, "hello-world-2");
  const chinese = content.savePost({ title: "中文标题", body: "正文", status: "draft" });
  assert.match(chinese.slug, /^post-\d{8}-[0-9a-f]{4}$/);
});

test("永久编号自动递增，编辑时保持稳定", () => {
  const first = content.savePost({ title: "编号一", slug: "archive-1", body: "正文", status: "draft" });
  const second = content.savePost({ title: "编号二", slug: "archive-2", body: "正文", status: "draft" });
  assert.match(first.archive_id, /^X-\d{3}$/);
  assert.match(second.archive_id, /^X-\d{3}$/);
  assert.notEqual(second.archive_id, first.archive_id);
  const updated = content.savePost({
    id: second.id, title: "编号二（修改）", body: "新正文", status: "draft",
  });
  assert.equal(updated.slug, "archive-2");
  assert.equal(updated.archive_id, second.archive_id);
});

test("已发布文章选择不公开后不再公开", () => {
  assert.equal(content.resolveStatus({ status: "draft", intent: "publish" }, "published"), "draft");
  assert.equal(content.resolveStatus({ status: "draft", intent: "draft" }, "published"), "published");
  assert.equal(content.resolveStatus({ status: "draft", intent: "publish" }, "draft"), "published");
  assert.equal(content.resolveStatus({ status: "scheduled", intent: "publish" }, "published"), "scheduled");

  const post = content.savePost({
    title: "准备下线的文章",
    slug: "unpublish-check",
    body: "公开正文",
    status: "published",
    published_at: "2026-12-01T00:00:00.000Z",
  });
  assert.ok(content.getPublishedBySlug("unpublish-check"));
  const hidden = content.savePost({
    id: post.id,
    title: post.title,
    body: post.body,
    status: content.resolveStatus({ status: "draft", intent: "publish" }, post.status),
  });
  assert.equal(hidden.status, "draft");
  assert.equal(content.getPublishedBySlug("unpublish-check"), null);
});

test("已发布文章保存草稿不会下线", () => {
  const post = content.savePost({
    title: "保存草稿不改变公开状态",
    slug: "draft-save-keeps-live",
    body: "原始正文",
    status: "published",
    published_at: "2026-12-01T00:00:00.000Z",
  });
  const saved = content.savePost({
    id: post.id,
    title: "保存草稿不改变公开状态（修改）",
    body: "修改正文",
    status: content.resolveStatus({ status: "published", intent: "draft" }, post.status),
  });
  assert.equal(saved.status, "published");
  const live = content.getPublishedBySlug("draft-save-keeps-live");
  assert.ok(live);
  assert.equal(live.body, "修改正文");
});
