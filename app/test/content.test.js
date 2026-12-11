import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-test-"));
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

test("创建文章、保存与查询", () => {
  const post = content.savePost({
    slug: "first-post",
    title: "第一篇文章",
    summary: "摘要",
    body: "## 标题\n\n正文内容",
    category: "文章",
    tags: ["文艺部"],
    status: "published",
    published_at: "2026-10-01T00:00:00.000Z",
  });
  assert.ok(post.id > 0);
  const fetched = content.getPublishedBySlug("first-post");
  assert.equal(fetched.title, "第一篇文章");
  assert.equal(fetched.category_name, "文章");
  assert.equal(fetched.tags[0].name, "文艺部");
});

test("重复 slug 返回冲突", () => {
  assert.throws(() => content.savePost({ slug: "first-post", title: "重复", body: "x", status: "draft" }), /slug 已存在/);
});

test("草稿不出现在公开列表", () => {
  content.savePost({ slug: "draft-only", title: "草稿", body: "x", status: "draft" });
  const list = content.listPublished({ page: 1, perPage: 100 });
  assert.equal(list.posts.some((p) => p.slug === "draft-only"), false);
  assert.equal(content.getPublishedBySlug("draft-only"), null);
});

test("评论树与软删除、硬删除", () => {
  const post = content.getPostBySlugAdmin("first-post");
  const nowStr = new Date().toISOString();
  const root = db.prepare(
    "INSERT INTO comments (post_id,parent_id,root_id,nick,mail,body,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
  ).run(post.id, null, null, "甲", "a@example.com", "根评论", "published", nowStr).lastInsertRowid;
  const child = db.prepare(
    "INSERT INTO comments (post_id,parent_id,root_id,nick,mail,body,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
  ).run(post.id, root, root, "乙", "b@example.com", "回复", "published", nowStr).lastInsertRowid;

  const tree = content.commentsForPost(post.id);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].children.length, 1);
  assert.equal(tree[0].children[0].nick, "乙");

  content.setCommentStatus(Number(root), "trashed");
  assert.equal(db.prepare("SELECT status FROM comments WHERE id=?").get(child).status, "trashed");
  assert.equal(content.commentsForPost(post.id).length, 0);

  content.deleteCommentSubtree(Number(root));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM comments WHERE post_id=?").get(post.id).n, 0);
});

test("文章封面和正文首图可作为列表缩略图", () => {
  const withCover = content.savePost({
    slug: "thumb-cover", title: "封面", body: "正文", cover: "/img/uploads/a.png", status: "draft",
  });
  assert.equal(withCover.thumb, "/img/uploads/a.png");
  const withBodyImage = content.savePost({
    slug: "thumb-body", title: "正文图", body: '前文\n\n![图](/img/uploads/b.png "说明")', status: "draft",
  });
  assert.equal(withBodyImage.thumb, "/img/uploads/b.png");
});

test("草稿可以修改 slug，已发布文章不可直接改", () => {
  const draft = content.savePost({ slug: "slug-before", title: "改 slug", body: "x", status: "draft" });
  const updated = content.savePost({ id: draft.id, slug: "slug-after", title: "改 slug", body: "x", status: "draft" });
  assert.equal(updated.slug, "slug-after");
  const published = content.savePost({ slug: "slug-locked", title: "锁定", body: "x", status: "published" });
  assert.throws(
    () => content.savePost({ id: published.id, slug: "slug-changed", title: "锁定", body: "x", status: "published" }),
    /不能直接修改 slug/,
  );
  assert.throws(
    () => content.savePost({ id: draft.id, slug: "slug-locked", title: "改 slug", body: "x", status: "draft" }),
    /已被其他文章使用/,
  );
});

test("自动保存不改变文章 revision", () => {
  const post = content.getPostBySlugAdmin("first-post");
  const before = post.revision;
  content.autosavePost(post.id, { body: "更新中的正文", title: "第一篇文章" });
  const after = content.getPostBySlugAdmin("first-post");
  assert.equal(after.revision, before);
  assert.equal(after.body, "更新中的正文");
});

test("定时文章到期后自动发布", () => {
  const post = content.savePost({
    slug: "scheduled-post",
    title: "定时文章",
    body: "定时正文",
    status: "scheduled",
    published_at: "2026-10-01T00:00:00.000Z",
  });
  assert.equal(post.status, "scheduled");
  const changed = content.publishScheduled("2026-10-02T00:00:00.000Z");
  assert.equal(changed, 1);
  assert.equal(content.getPostBySlugAdmin("scheduled-post").status, "published");
});

test("归档、标签与分页", () => {
  const years = content.archiveYears();
  assert.equal(years.some((y) => y.year === "2026"), true);
  const tags = content.tagsWithCounts();
  assert.equal(tags.some((t) => t.name === "文艺部"), true);
  const page = content.listPublished({ page: 1, perPage: 1 });
  assert.equal(page.posts.length, 1);
  assert.equal(page.pages >= 1, true);
});
