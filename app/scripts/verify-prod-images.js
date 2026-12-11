import crypto from "node:crypto";
import db, { now } from "../server/db.js";
import { appSecret, hashValue, randomToken } from "../server/config.js";
import { dateParts } from "../server/util.js";

const base = "http://127.0.0.1:3001";
const user = db.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get();
if (!user) throw new Error("没有管理员账号");

const token = randomToken(32);
const csrf = randomToken(24);
const sessionId = hashValue(token);
const cookie = `blog_session=${token}`;
db.prepare(
  `INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, last_seen_at, ip_hash, user_agent)
   VALUES (?,?,?,?,?,?,?,?)`,
).run(sessionId, user.id, csrf, now(), new Date(Date.now() + 10 * 60 * 1000).toISOString(), now(), "verify-media", "prod-image-check");

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const slug = `image-check-${crypto.randomBytes(3).toString("hex")}`;
let postId = null;
let filename = null;
let failed = null;

try {
  const fd = new FormData();
  fd.append("alt", "生产图片验收");
  fd.append("file", new Blob([png], { type: "image/png" }), "prod-image.png");
  let res = await fetch(`${base}/admin/api/media`, {
    method: "POST",
    headers: { cookie, "X-CSRF-Token": csrf },
    body: fd,
  });
  let json = await res.json();
  if (res.status !== 200 || !json.media) throw new Error(`上传失败：${res.status} ${JSON.stringify(json)}`);
  filename = json.media.filename;
  const url = json.media.url;

  const form = new URLSearchParams({
    _csrf: csrf,
    title: "图片链路验收",
    slug,
    summary: "临时图片验收",
    body: `## 图片验收\n\n正文说明。\n\n![生产图片](${url} "图片说明")`,
    cover: url,
    category: "文章",
    tags: "编辑部",
    status: "draft",
    intent: "publish",
    published_at: "2026-09-01T09:00",
    allow_comments: "1",
  });
  res = await fetch(`${base}/admin/posts`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: form,
  });
  postId = Number(((res.headers.get("location") || "").match(/\/posts\/(\d+)\/edit/) || [])[1]);
  if (res.status !== 302 || !postId) throw new Error(`创建失败：${res.status}`);

  const { year, month, day } = dateParts("2026-09-01T01:00:00.000Z");
  res = await fetch(`${base}/${year}/${month}/${day}/${slug}/`);
  const html = await res.text();
  if (res.status !== 200) throw new Error(`文章访问失败：${res.status}`);
  if (!html.includes(`<img`) || !html.includes("<figcaption>图片说明</figcaption>")) {
    throw new Error("正文图片或图注未渲染");
  }
  if (!html.includes('class="post-cover"')) throw new Error("封面未渲染");

  res = await fetch(`${base}/`);
  const home = await res.text();
  if (!home.includes("post-card-thumb") || !home.includes(url)) throw new Error("首页卡片缩略图未渲染");

  res = await fetch(`${base}/admin/posts/${postId}/delete`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, permanent: "1" }),
  });
  if (res.status !== 302) throw new Error(`删除文章失败：${res.status}`);

  res = await fetch(`${base}/admin/media/${json.media.id}/delete`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf }),
  });
  if (res.status !== 302) throw new Error(`删除图片失败：${res.status}`);

  res = await fetch(`${base}/${year}/${month}/${day}/${slug}/`, { redirect: "manual" });
  if (res.status !== 404) throw new Error(`删除后仍可访问：${res.status}`);

  console.log("生产图片链路：通过（上传 → 正文图注 → 封面 → 首页缩略图 → 清理）");
} catch (err) {
  failed = err;
} finally {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  if (postId) {
    try { db.prepare("DELETE FROM posts WHERE id = ?").run(postId); } catch { /* ignore */ }
  }
  if (filename) {
    try {
      const media = db.prepare("SELECT id FROM media WHERE filename = ?").get(filename);
      db.prepare("DELETE FROM media WHERE filename = ?").run(filename);
      const fs = await import("node:fs");
      const path = await import("node:path");
      const { config } = await import("../server/config.js");
      fs.rmSync(path.join(config.uploadDir, filename), { force: true });
    } catch { /* ignore */ }
  }
  db.close();
}

if (failed) {
  console.error(failed.message);
  process.exit(1);
}
