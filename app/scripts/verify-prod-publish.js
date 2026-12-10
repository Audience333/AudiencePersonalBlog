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
const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
db.prepare(
  `INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, last_seen_at, ip_hash, user_agent)
   VALUES (?,?,?,?,?,?,?,?)`,
).run(sessionId, user.id, csrf, now(), expires, now(), "verify", "prod-publish-check");

const slug = `publish-check-${crypto.randomBytes(3).toString("hex")}`;
const cookie = `blog_session=${token}`;
let postId = null;
let failed = null;

try {
  const form = new URLSearchParams({
    _csrf: csrf,
    title: "发布链路验收",
    slug,
    summary: "临时验收文章",
    body: "## 发布链路验收\n\n这是一次性验收内容。",
    category: "文章",
    tags: "编辑部",
    status: "draft",
    intent: "publish",
    published_at: new Date().toISOString().slice(0, 16),
    allow_comments: "1",
  });
  let res = await fetch(`${base}/admin/posts`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const location = res.headers.get("location") || "";
  postId = Number((location.match(/\/posts\/(\d+)\/edit/) || [])[1]);
  if (res.status !== 302 || !postId) throw new Error(`创建/发布失败：${res.status} ${location}`);

  const row = db.prepare("SELECT status FROM posts WHERE id = ?").get(postId);
  if (row.status !== "published") throw new Error(`状态不是 published：${row.status}`);

  const { year, month, day } = dateParts(new Date().toISOString());
  res = await fetch(`${base}/${year}/${month}/${day}/${slug}/`, { redirect: "manual" });
  const html = await res.text();
  if (res.status !== 200 || !html.includes("这是一次性验收内容")) {
    throw new Error(`发布后公开访问失败：${res.status}`);
  }

  res = await fetch(`${base}/admin/posts/${postId}/delete`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, permanent: "1" }),
  });
  if (res.status !== 302) throw new Error(`清理失败：${res.status}`);

  res = await fetch(`${base}/${year}/${month}/${day}/${slug}/`, { redirect: "manual" });
  if (res.status !== 404) throw new Error(`删除后仍可访问：${res.status}`);

  console.log("生产发布链路：通过（创建 → 发布 → 公开访问 → 删除）");
} catch (err) {
  failed = err;
} finally {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  if (postId) {
    try { db.prepare("DELETE FROM posts WHERE id = ?").run(postId); } catch { /* ignore */ }
  }
  db.close();
}

if (failed) {
  console.error(failed.message);
  process.exit(1);
}
