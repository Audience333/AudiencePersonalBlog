import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-media-groups-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { default: db } = await import("../server/db.js");
const content = await import("../server/content.js");
const media = await import("../server/media.js");

test.after(() => {
  try { db.close(); } catch (err) { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

function addMedia(filename, name) {
  const info = db.prepare(
    `INSERT INTO media (filename, original_name, mime, size, width, height, alt, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(filename, name, "image/png", 100, 10, 10, "", new Date().toISOString());
  return Number(info.lastInsertRowid);
}

test("媒体按出现文章的编号/标题分组，同一图片可出现在多篇文章下", () => {
  const sharedId = addMedia("shared-image.png", "shared.png");
  const unusedId = addMedia("unused-image.png", "unused.png");
  const articlePost = content.savePost({
    title: "文章里的图片",
    slug: "media-article",
    category: "文章",
    body: "![图](/img/uploads/shared-image.png) 重复 ![图](/img/uploads/shared-image.png)",
    status: "published",
    published_at: "2026-12-01T00:00:00.000Z",
  });
  content.savePost({
    title: "作品里的图片",
    slug: "media-work",
    category: "作品",
    body: "![图](/img/uploads/shared-image.png)",
    status: "published",
    published_at: "2026-12-02T00:00:00.000Z",
  });

  const items = media.listMedia();
  const shared = items.find((item) => item.id === sharedId);
  assert.ok(shared);
  assert.deepEqual(shared.articles.map((a) => a.title).sort(), ["作品里的图片", "文章里的图片"].sort());
  assert.equal(shared.articles.find((a) => a.title === "文章里的图片").archive_id, articlePost.archive_id);
  assert.equal(shared.usages.posts.find((p) => p.id === articlePost.id).count, 2);
  assert.equal(items.find((item) => item.id === unusedId).used, false);

  const groups = media.groupMediaByArticle(items);
  const articleGroup = groups.find((g) => g.post && g.post.title === "文章里的图片");
  const workGroup = groups.find((g) => g.post && g.post.title === "作品里的图片");
  const unusedGroup = groups.find((g) => g.name === "未使用");
  assert.ok(articleGroup.name.includes(articlePost.archive_id));
  assert.ok(articleGroup.name.includes("文章里的图片"));
  assert.ok(articleGroup.media.some((item) => item.id === sharedId));
  assert.ok(workGroup.media.some((item) => item.id === sharedId));
  assert.ok(unusedGroup.media.some((item) => item.id === unusedId));
});
