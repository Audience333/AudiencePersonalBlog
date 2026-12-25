import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-opt-test-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { default: db } = await import("../server/db.js");
const { config } = await import("../server/config.js");
const content = await import("../server/content.js");
const media = await import("../server/media.js");
const util = await import("../server/util.js");
const backup = await import("../server/backup.js");
const stats = await import("../server/stats.js");
const siteData = await import("../server/site-data.js");

test.after(() => {
  try { db.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("归档编号与邮箱掩码辅助函数", () => {
  assert.equal(util.formatArchiveId({ id: 8, archive_id: "X-008" }), "X-008");
  assert.equal(util.formatArchiveId({ id: 8, archive_id: "" }), "A-008");
  assert.equal(util.maskEmail("1742777946@qq.com"), "174****@qq.com");
  assert.equal(util.maskEmail("ab@example.com"), "a****@example.com");
  assert.equal(util.maskEmail(""), "未提供");
});

test("首页精选只使用显式勾选的文章", () => {
  assert.equal(content.featuredPost(), null);
  const first = content.savePost({ slug: "feature-a", title: "未精选", body: "正文", status: "published", published_at: "2026-10-01T00:00:00.000Z" });
  assert.equal(content.featuredPost(), null);
  content.savePost({ id: first.id, slug: "feature-a", title: "未精选", body: "正文", status: "published", published_at: "2026-10-01T00:00:00.000Z", featured: true });
  assert.equal(content.featuredPost().id, first.id);
});

test("相关文章优先同标签与同栏目，随机文章只返回已发布内容", () => {
  const a = content.savePost({ slug: "rel-a", title: "算法一", body: "正文", category: "文章", tags: ["算法"], status: "published", published_at: "2026-10-01T00:00:00.000Z" });
  const b = content.savePost({ slug: "rel-b", title: "算法二", body: "正文", category: "文章", tags: ["算法"], status: "published", published_at: "2026-10-02T00:00:00.000Z" });
  const c = content.savePost({ slug: "rel-c", title: "游记", body: "正文", category: "文章", tags: ["旅行"], status: "published", published_at: "2026-10-03T00:00:00.000Z" });
  content.savePost({ slug: "rel-draft", title: "草稿算法", body: "正文", category: "文章", tags: ["算法"], status: "draft" });
  const related = content.relatedPosts(content.getPostById(a.id), 2);
  assert.equal(related[0].id, b.id);
  assert.equal(related.some((p) => p.slug === "rel-draft"), false);
  const random = content.randomPublished();
  assert.ok(random && random.status === "published");
  assert.notEqual(random.slug, "rel-draft");
  assert.equal(content.getPublishedBySlug(random.slug)?.id, random.id);
  assert.ok(c.id > 0);
});

test("恢复历史版本生成新版本并保留原文章信息", () => {
  const post = content.savePost({ slug: "restore-check", title: "原题", summary: "原摘要", body: "第一版正文", category: "文章", status: "published", published_at: "2026-10-01T00:00:00.000Z" });
  content.savePost({ id: post.id, slug: post.slug, title: "新题", summary: "新摘要", body: "第二版正文", category: "文章", status: "published", published_at: post.published_at });
  const revisions = content.revisionsFor(post.id);
  assert.equal(revisions.length, 2);
  const restored = content.restoreRevision(post.id, 1);
  assert.equal(restored.title, "原题");
  assert.equal(restored.body, "第一版正文");
  assert.equal(restored.status, "published");
  assert.equal(restored.revision, 3);
  assert.equal(content.getPublishedBySlug("restore-check").body, "第一版正文");
});

test("上传图片生成多尺寸 WebP 缩略图并可删除", async () => {
  const filename = `opt-${crypto.randomBytes(6).toString("hex")}.png`;
  const filepath = path.join(config.uploadDir, filename);
  await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 83, g: 74, b: 183 } } }).png().toFile(filepath);
  const row = await media.registerMedia({ path: filepath, filename, originalname: "opt.png", mimetype: "image/png", size: fs.statSync(filepath).size }, "测试图");
  assert.equal(row.width, 900);
  assert.equal(row.height, 600);
  const variants = media.mediaVariants(filename);
  assert.deepEqual(variants.map((v) => v.width), [320, 640]);
  const info = media.responsiveInfo(`/img/uploads/${filename}`);
  assert.ok(info.srcset.includes(variants[0].url));
  assert.ok(info.srcset.includes(`${filename} 900w`));
  const result = media.deleteMedia(row.id);
  assert.equal(result.ok, true);
  for (const v of variants) assert.equal(fs.existsSync(v.path), false);
  assert.equal(fs.existsSync(filepath), false);
});

test("阅读量、站点浏览量与访客去重统计", () => {
  const post = content.savePost({ slug: "views-check", title: "浏览量测试", body: "正文", status: "published", published_at: "2026-10-01T00:00:00.000Z" });
  stats.recordPostView(post.id);
  stats.recordPostView(post.id);
  assert.equal(content.getPostById(post.id).views, 2);
  const req = { ip: "203.0.113.9", get: (name) => (name.toLowerCase() === "user-agent" ? "TestAgent" : "") };
  stats.recordSiteView(req);
  stats.recordSiteView(req);
  stats.recordSiteView({ ip: "203.0.113.10", get: () => "TestAgent" });
  const site = stats.getSiteStats();
  assert.equal(site.todayViews, 3);
  assert.equal(site.todayVisitors, 2);
  assert.equal(site.totalViews, 3);
  assert.equal(site.totalVisitors, 2);
});

test("音乐播放器歌单解析只保留有效地址", () => {
  const tracks = siteData.parsePlaylist("轻音乐 | https://example.com/a.mp3 | https://example.com/a.jpg\n无效 | javascript:alert(1)\n站内 | /audio/demo.mp3\n坏行");
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].title, "轻音乐");
  assert.equal(tracks[0].url, "https://example.com/a.mp3");
  assert.equal(tracks[0].cover, "https://example.com/a.jpg");
  assert.equal(tracks[1].url, "/audio/demo.mp3");
  assert.equal(siteData.parsePlaylist("").length, 0);
});

test("完整备份包含数据库与媒体压缩包，可删除", async () => {
  const result = await backup.createFullBackup({ user: { id: 1 } });
  assert.match(result.name, /^blog-full-.*\.tar\.gz$/);
  assert.equal(fs.existsSync(result.path), true);
  assert.equal(backup.listBackups().some((b) => b.name === result.name && b.kind === "full"), true);
  assert.equal(backup.backupPath(result.name), result.path);
  assert.equal(backup.deleteBackup(result.name), true);
  assert.equal(fs.existsSync(result.path), false);
});
