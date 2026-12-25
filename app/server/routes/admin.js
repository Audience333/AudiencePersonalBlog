import express from "express";
import multer from "multer";
import db, { audit, now } from "../db.js";
import { changePassword, listSessions, login, logout, requireAuth, revokeOtherSessions, seedAdmin } from "../auth.js";
import {
  allContacts, autosavePost, categoriesWithCounts, countNewComments, dashboardStats, deleteCommentSubtree,
  deletePostHard, getComment, getPage, getPostById, groupedLinks,
  listAdminPosts, listCommentsAdmin, listPages, neighbors, PAGES, POST_STATUS, resolveStatus, restoreRevision,
  revisionsFor, savePage, savePost, setCommentStatus, setPostStatus, tagsWithCounts,
} from "../content.js";
import { allSettings, getSetting, invalidateSettings, navItems, setSetting } from "../settings.js";
import { renderMarkdown } from "../markdown.js";
import { parseMarkdownFile, serializePost } from "../import-md.js";
import { ipHash, isHttpUrl, splitList } from "../util.js";
import { deleteMedia, groupMediaByArticle, listMedia, registerMedia, updateMedia, upload } from "../media.js";
import { normalizeAvatarUrl } from "../avatar.js";
import { auditTrail, backupPath, createBackup, createFullBackup, deleteBackup, listBackups, systemStatus } from "../backup.js";

const router = express.Router();
const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

seedAdmin();

function flash(req) {
  return { ok: String(req.query.ok || ""), err: String(req.query.err || "") };
}

function view(res, name, data = {}) {
  return res.render(`admin/${name}`, { csrf: res.locals.csrf, ...data });
}

function editorView(res, { post = null, err = "", ok = "", importOpen = false, title = "编辑文章" }) {
  return view(res, "editor", {
    title, post, err, ok, section: "posts", importOpen,
    categories: categoriesWithCounts(),
    allTags: tagsWithCounts(),
    revisions: post ? revisionsFor(post.id) : [],
  });
}

router.get("/login", (req, res) => {
  if (req.user) return res.redirect("/admin");
  res.render("admin/login", {
    title: "登录", error: "", username: "", csrf: res.locals.csrf,
    returnTo: req.query.returnTo || "/admin",
  });
});

router.post("/login", login);
router.post("/logout", requireAuth, logout);
router.use(requireAuth);
router.use((req, res, next) => {
  res.locals.newComments = countNewComments(getSetting("comments_seen_at"));
  next();
});

/* ---------- 概览 ---------- */
router.get("/", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "dashboard", {
    title: "概览",
    stats: dashboardStats(),
    posts: listAdminPosts({ status: "all" }).slice(0, 6),
    comments: listCommentsAdmin({ status: "all" }).slice(0, 6),
    backups: listBackups().slice(0, 3),
    err, ok, section: "dashboard",
  });
});

/* ---------- 文章 ---------- */
router.get("/posts", (req, res) => {
  const status = String(req.query.status || "all");
  const q = String(req.query.q || "").trim();
  const { err, ok } = flash(req);
  view(res, "posts", {
    title: "文章", posts: listAdminPosts({ status, q }), status, q, err, ok, section: "posts",
  });
});

router.get("/posts/new", (req, res) => {
  editorView(res, { title: "新建文章", importOpen: req.query.import === "1" });
});

router.get("/posts/import", (_req, res) => res.redirect("/admin/posts/new?import=1"));

router.post("/posts", (req, res, next) => {
  try {
    const rawSlug = String(req.body.slug || "").trim().toLowerCase();
    if (rawSlug && !/^[a-z0-9][a-z0-9-]*$/.test(rawSlug)) {
      return editorView(res, {
        title: "新建文章",
        err: "slug 只能包含小写字母、数字和连字符。",
        post: { ...req.body, tags: splitList(req.body.tags) },
      });
    }
    const post = savePost({
      ...req.body,
      slug: rawSlug,
      category: req.body.category,
      tags: splitList(req.body.tags),
      featured: req.body.featured === "1",
      allow_comments: req.body.allow_comments === "1",
      status: resolveStatus(req.body, "draft"),
      extra: readExtra(req.body),
    });
    audit("post_created", { userId: req.user.id, targetType: "post", targetId: post.id, ipHash: ipHash(req) });
    res.redirect(`/admin/posts/${post.id}/edit?ok=${encodeURIComponent(post.status === "published" ? "已发布，前台已生效" : "草稿已保存")}`);
  } catch (err) {
    if (err.code === "SLUG_CONFLICT") {
      return editorView(res, {
        title: "新建文章",
        err: "slug 已被其他文章使用，请换一个。",
        post: { ...req.body, tags: splitList(req.body.tags) },
      });
    }
    next(err);
  }
});

router.get("/posts/:id(\\d+)/edit", (req, res) => {
  const post = getPostById(Number(req.params.id));
  if (!post) return res.status(404).render("admin/notfound", { title: "文章不存在", section: "posts" });
  const { err, ok } = flash(req);
  editorView(res, { post, err, ok, title: "编辑文章" });
});

router.post("/posts/:id(\\d+)", (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = getPostById(id);
    if (!existing) return res.status(404).render("admin/notfound", { title: "文章不存在", section: "posts" });
    const post = savePost({
      ...req.body,
      id,
      category: req.body.category,
      tags: splitList(req.body.tags),
      featured: req.body.featured === "1",
      allow_comments: req.body.allow_comments === "1",
      status: resolveStatus(req.body, existing.status),
      extra: readExtra(req.body),
    });
    audit("post_updated", { userId: req.user.id, targetType: "post", targetId: id, ipHash: ipHash(req) });
    res.redirect(`/admin/posts/${post.id}/edit?ok=${encodeURIComponent(post.status === "published" ? "已更新，前台已生效" : "草稿已保存")}`);
  } catch (err) {
    if (["SLUG_CONFLICT", "SLUG_LOCKED", "SLUG_INVALID"].includes(err.code)) {
      const current = getPostById(Number(req.params.id));
      return editorView(res, { post: current, err: err.message, title: "编辑文章" });
    }
    next(err);
  }
});

router.post("/posts/:id(\\d+)/status", (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || "");
  try {
    const post = setPostStatus(id, status);
    if (post) audit(`post_${status}`, { userId: req.user.id, targetType: "post", targetId: id, ipHash: ipHash(req) });
    res.redirect(`/admin/posts?ok=${encodeURIComponent(status === "trashed" ? "已移入回收站" : "状态已更新")}`);
  } catch {
    res.redirect(`/admin/posts?err=${encodeURIComponent("无效状态")}`);
  }
});

router.post("/posts/:id(\\d+)/delete", (req, res) => {
  const id = Number(req.params.id);
  if (String(req.body.permanent) === "1") {
    deletePostHard(id);
    audit("post_deleted", { userId: req.user.id, targetType: "post", targetId: id, ipHash: ipHash(req) });
    return res.redirect(`/admin/posts?ok=${encodeURIComponent("文章已永久删除")}`);
  }
  setPostStatus(id, "trashed");
  audit("post_trashed", { userId: req.user.id, targetType: "post", targetId: id, ipHash: ipHash(req) });
  res.redirect(`/admin/posts?ok=${encodeURIComponent("已移入回收站")}`);
});

router.post("/posts/:id(\\d+)/autosave", (req, res) => {
  const existing = getPostById(Number(req.params.id));
  if (!existing) return res.status(404).json({ error: "文章不存在" });
  if (existing.status === "published") {
    return res.status(409).json({ error: "已发布文章不会自动改写线上内容，请使用“更新线上”。" });
  }
  const post = autosavePost(Number(req.params.id), {
    title: req.body.title,
    summary: req.body.summary,
    body: req.body.body,
    category: req.body.category,
    tags: splitList(req.body.tags),
  });
  if (!post) return res.status(404).json({ error: "文章不存在" });
  res.json({ ok: true, savedAt: post.updated_at });
});

router.get("/posts/:id(\\d+)/revisions/:rev(\\d+)", (req, res) => {
  const post = getPostById(Number(req.params.id));
  if (!post) return res.status(404).render("admin/notfound", { title: "文章不存在", section: "posts" });
  const revision = revisionsFor(post.id).find((item) => Number(item.revision) === Number(req.params.rev));
  if (!revision) return res.status(404).render("admin/notfound", { title: "版本不存在", section: "posts" });
  view(res, "revision", {
    title: `版本 #${revision.revision} · ${post.title}`,
    post, revision, rendered: renderMarkdown(revision.body, { title: revision.title }), section: "posts",
  });
});

router.post("/posts/:id(\\d+)/revisions/:rev(\\d+)/restore", (req, res) => {
  const id = Number(req.params.id);
  const rev = Number(req.params.rev);
  try {
    const post = restoreRevision(id, rev);
    if (!post) return res.redirect(`/admin/posts/${id}/edit?err=${encodeURIComponent("版本不存在")}`);
    audit("post_revision_restored", { userId: req.user.id, targetType: "post", targetId: id, detail: `revision:${rev}`, ipHash: ipHash(req) });
    const message = post.status === "published" ? `已恢复到版本 #${rev}，已更新线上` : `已恢复到版本 #${rev}`;
    res.redirect(`/admin/posts/${id}/edit?ok=${encodeURIComponent(message)}`);
  } catch (err) {
    res.redirect(`/admin/posts/${id}/edit?err=${encodeURIComponent(`恢复失败：${err.message}`)}`);
  }
});

router.get("/posts/:id(\\d+)/export", (req, res) => {
  const post = getPostById(Number(req.params.id));
  if (!post) return res.status(404).end();
  res.setHeader("Content-Disposition", `attachment; filename="${post.slug}.md"`);
  res.type("text/markdown").send(serializePost(post));
});

router.get("/posts/:id(\\d+)/preview", (req, res) => {
  const post = getPostById(Number(req.params.id));
  if (!post) return res.status(404).render("admin/notfound", { title: "文章不存在", section: "posts" });
  const rendered = renderMarkdown(post.body, { title: post.title });
  const { prev, next: nextPost } = post.status === "published" ? neighbors(post) : { prev: null, next: null };
  res.render("post", {
    title: `${post.title}（预览）`, description: post.summary, post, rendered,
    showToc: rendered.toc.length >= 3, prev, nextPost, related: [],
    comments: [], commentCount: 0, commentError: "", commentValues: {}, preview: true,
  });
});

/* ---------- 预览与导入 ---------- */
router.post("/api/preview", (req, res) => {
  const rendered = renderMarkdown(String(req.body?.markdown || ""));
  res.json({ html: rendered.html, toc: rendered.toc, words: rendered.words, minutes: rendered.minutes });
});

router.post("/api/import/parse", (req, res) => {
  memoryUpload.single("file")(req, res, (err) => {
    if (err) return res.status(400).json({ error: `读取文件失败：${err.message}` });
    if (!req.file) return res.status(400).json({ error: "未收到文件。" });
    try {
      res.json(parseMarkdownFile(req.file.buffer, req.file.originalname));
    } catch (parseErr) {
      res.status(400).json({ error: parseErr.message });
    }
  });
});

/* ---------- 页面 ---------- */
router.get("/pages", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "pages", { title: "页面", pages: listPages(), err, ok, section: "pages" });
});

router.get("/pages/:slug/edit", (req, res) => {
  if (!PAGES.includes(req.params.slug)) {
    return res.status(404).render("admin/notfound", { title: "页面不存在", section: "pages" });
  }
  const page = getPage(req.params.slug) || { slug: req.params.slug, title: req.params.slug, summary: "", body: "" };
  const { err, ok } = flash(req);
  view(res, "page-editor", { title: `编辑页面：${page.title}`, page, err, ok, section: "pages" });
});

router.post("/pages/:slug", (req, res) => {
  if (!PAGES.includes(req.params.slug)) return res.status(404).end();
  savePage(req.params.slug, { title: req.body.title, summary: req.body.summary, body: req.body.body });
  audit("page_updated", { userId: req.user.id, targetType: "page", targetId: req.params.slug, ipHash: ipHash(req) });
  res.redirect(`/admin/pages/${req.params.slug}/edit?ok=${encodeURIComponent("已保存，前台已生效")}`);
});

/* ---------- 评论 ---------- */
router.get("/comments", (req, res) => {
  const status = String(req.query.status || "all");
  const q = String(req.query.q || "").trim();
  const postId = String(req.query.post || "");
  const { err, ok } = flash(req);
  view(res, "comments", {
    title: "评论", comments: listCommentsAdmin({ status, q, postId }), status, q, postId, err, ok,
    section: "comments", posts: listAdminPosts({ status: "published" }),
  });
  if (Number(res.locals.newComments) > 0) {
    setSetting("comments_seen_at", now());
    res.locals.newComments = 0;
  }
});

router.post("/comments/:id(\\d+)/status", (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || "");
  try {
    const count = setCommentStatus(id, status);
    audit(`comment_${status}`, {
      userId: req.user.id, targetType: "comment", targetId: id, detail: `affected:${count}`, ipHash: ipHash(req),
    });
    res.redirect(req.get("referer") || "/admin/comments");
  } catch {
    res.redirect(`/admin/comments?err=${encodeURIComponent("无效状态")}`);
  }
});

router.post("/comments/:id(\\d+)/delete", (req, res) => {
  const id = Number(req.params.id);
  if (String(req.body.permanent) === "1") {
    const count = deleteCommentSubtree(id);
    audit("comment_deleted", {
      userId: req.user.id, targetType: "comment", targetId: id, detail: `affected:${count}`, ipHash: ipHash(req),
    });
  } else {
    setCommentStatus(id, "trashed");
    audit("comment_trashed", { userId: req.user.id, targetType: "comment", targetId: id, ipHash: ipHash(req) });
  }
  res.redirect(req.get("referer") || "/admin/comments");
});

router.post("/comments/:id(\\d+)/reply", (req, res) => {
  const id = Number(req.params.id);
  const parent = getComment(id);
  if (!parent) return res.redirect(`/admin/comments?err=${encodeURIComponent("评论不存在")}`);
  const body = String(req.body.body || "").trim();
  if (!body) return res.redirect(req.get("referer") || "/admin/comments");
  db.prepare(
    `INSERT INTO comments (post_id, parent_id, root_id, nick, mail, body, status, created_at, ip_hash, user_agent)
     VALUES (?,?,?,?,?,?,'published',?,?,?)`,
  ).run(parent.post_id, parent.id, parent.root_id || parent.id, req.user.username, "", body.slice(0, 2000), now(), ipHash(req), "admin");
  audit("comment_replied", { userId: req.user.id, targetType: "comment", targetId: parent.id, ipHash: ipHash(req) });
  res.redirect(req.get("referer") || "/admin/comments");
});

/* ---------- 媒体 ---------- */
router.get("/media", (req, res) => {
  const { err, ok } = flash(req);
  const media = listMedia();
  view(res, "media", {
    title: "媒体库", media, mediaGroups: groupMediaByArticle(media), err, ok, section: "media",
  });
});

// 编辑器图片选择器
router.get("/api/media", (_req, res) => {
  res.json({ media: listMedia() });
});

router.post("/api/media", (req, res) => {
  upload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: "未收到文件" });
    try {
      const media = await registerMedia(req.file, req.body.alt || "");
      audit("media_uploaded", {
        userId: req.user.id, targetType: "media", targetId: media.id, detail: media.filename, ipHash: ipHash(req),
      });
      res.json({ media: { ...media, url: `/img/uploads/${media.filename}` } });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
});

router.post("/media", (req, res) => {
  upload.single("file")(req, res, async (err) => {
    if (err) return res.redirect(`/admin/media?err=${encodeURIComponent(err.message)}`);
    if (!req.file) return res.redirect(`/admin/media?err=${encodeURIComponent("未收到文件")}`);
    try {
      const media = await registerMedia(req.file, req.body.alt || "");
      audit("media_uploaded", { userId: req.user.id, targetType: "media", targetId: media.id, detail: media.filename, ipHash: ipHash(req) });
      res.redirect(`/admin/media?ok=${encodeURIComponent("上传成功，已生成 WebP 缩略图")}`);
    } catch (e) {
      res.redirect(`/admin/media?err=${encodeURIComponent(e.message)}`);
    }
  });
});

router.post("/media/:id(\\d+)/alt", (req, res) => {
  updateMedia(Number(req.params.id), { alt: req.body.alt });
  res.redirect(`/admin/media?ok=${encodeURIComponent("alt 已保存")}`);
});

router.post("/media/:id(\\d+)/delete", (req, res) => {
  const result = deleteMedia(Number(req.params.id));
  if (!result.ok) {
    const refs = result.refs?.length ? `：${result.refs.map((r) => r.title).join("、")}` : "";
    return res.redirect(`/admin/media?err=${encodeURIComponent(result.reason + refs)}`);
  }
  audit("media_deleted", { userId: req.user.id, targetType: "media", targetId: req.params.id, ipHash: ipHash(req) });
  res.redirect(`/admin/media?ok=${encodeURIComponent("已删除")}`);
});

/* ---------- 友链 ---------- */
router.get("/links", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "links", { title: "友链", groups: groupedLinks(), err, ok, section: "links" });
});

router.post("/links/groups", (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) return res.redirect(`/admin/links?err=${encodeURIComponent("分组名不能为空")}`);
  db.prepare("INSERT INTO link_groups (name, description, sort) VALUES (?,?,?)").run(name, String(req.body.description || ""), Date.now());
  res.redirect(`/admin/links?ok=${encodeURIComponent("分组已添加")}`);
});

router.post("/links/groups/:id(\\d+)", (req, res) => {
  db.prepare("UPDATE link_groups SET name=?, description=? WHERE id=?")
    .run(String(req.body.name || ""), String(req.body.description || ""), Number(req.params.id));
  res.redirect(`/admin/links?ok=${encodeURIComponent("分组已保存")}`);
});

router.post("/links", (req, res) => {
  const groupId = Number(req.body.group_id);
  const group = db.prepare("SELECT id FROM link_groups WHERE id=?").get(groupId);
  const name = String(req.body.name || "").trim();
  const url = String(req.body.url || "").trim();
  const rawAvatar = String(req.body.avatar || "").trim();
  const avatar = normalizeAvatarUrl(rawAvatar);
  if (!group || !name || !isHttpUrl(url) || (rawAvatar && !avatar)) {
    return res.redirect(`/admin/links?err=${encodeURIComponent("请填写分组、名称和有效链接（头像需为 http(s):// 或 / 开头的地址）")}`);
  }
  db.prepare("INSERT INTO links (group_id,name,url,avatar,description,sort) VALUES (?,?,?,?,?,?)")
    .run(groupId, name, url, avatar, String(req.body.description || ""), Date.now());
  res.redirect(`/admin/links?ok=${encodeURIComponent("友链已添加")}`);
});

router.post("/links/:id(\\d+)", (req, res) => {
  const name = String(req.body.name || "").trim();
  const url = String(req.body.url || "").trim();
  const rawAvatar = String(req.body.avatar || "").trim();
  const avatar = normalizeAvatarUrl(rawAvatar);
  if (!name || !isHttpUrl(url) || (rawAvatar && !avatar)) {
    return res.redirect(`/admin/links?err=${encodeURIComponent("请填写名称和有效链接（头像需为 http(s):// 或 / 开头的地址）")}`);
  }
  db.prepare("UPDATE links SET name=?, url=?, avatar=?, description=? WHERE id=?")
    .run(name, url, avatar, String(req.body.description || ""), Number(req.params.id));
  res.redirect(`/admin/links?ok=${encodeURIComponent("友链已保存")}`);
});

router.post("/links/:id(\\d+)/delete", (req, res) => {
  db.prepare("DELETE FROM links WHERE id=?").run(Number(req.params.id));
  res.redirect(`/admin/links?ok=${encodeURIComponent("友链已删除")}`);
});

/* ---------- 联系方式 ---------- */
router.get("/contacts", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "contacts", { title: "联系方式", contacts: allContacts(), err, ok, section: "contacts" });
});

router.post("/contacts", (req, res) => {
  const c = normalizeContact(req.body);
  if (!c.name || !c.url) return res.redirect(`/admin/contacts?err=${encodeURIComponent("名称和链接不能为空")}`);
  db.prepare("INSERT INTO contacts (name,handle,url,icon,sort) VALUES (?,?,?,?,?)").run(c.name, c.handle, c.url, c.icon, Date.now());
  res.redirect(`/admin/contacts?ok=${encodeURIComponent("联系方式已添加")}`);
});

router.post("/contacts/:id(\\d+)", (req, res) => {
  const c = normalizeContact(req.body);
  db.prepare("UPDATE contacts SET name=?, handle=?, url=?, icon=? WHERE id=?")
    .run(c.name, c.handle, c.url, c.icon, Number(req.params.id));
  res.redirect(`/admin/contacts?ok=${encodeURIComponent("联系方式已保存")}`);
});

router.post("/contacts/:id(\\d+)/delete", (req, res) => {
  db.prepare("DELETE FROM contacts WHERE id=?").run(Number(req.params.id));
  res.redirect(`/admin/contacts?ok=${encodeURIComponent("联系方式已删除")}`);
});

/* ---------- 设置 ---------- */
router.get("/settings", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "settings", {
    title: "站点设置", settings: allSettings(), navItems: navItems(), navJson: JSON.stringify(navItems(), null, 2), err, ok, section: "settings",
  });
});

router.post("/settings", (req, res) => {
  const keys = ["title", "subtitle", "description", "author", "avatar", "share_image", "favicon", "icp", "police_icp", "police_icp_url", "footer_note", "comment_intro", "hero_label", "hero_title", "hero_text", "music_playlist"];
  for (const key of keys) {
    if (req.body[key] !== undefined) setSetting(key, String(req.body[key]).trim().slice(0, 500));
  }
  let navRaw = req.body.nav;
  if (navRaw === undefined && req.body.nav_label !== undefined) {
    const labels = [].concat(req.body.nav_label || []);
    const urls = [].concat(req.body.nav_url || []);
    const nav = labels.map((label, index) => ({
      label: String(label || "").trim().slice(0, 40),
      url: String(urls[index] || "").trim().slice(0, 300),
    })).filter((item) => item.label || item.url);
    if (nav.some((item) => !item.label || !item.url || !/^(\/|https?:\/\/)/.test(item.url))) {
      return res.redirect(`/admin/settings?err=${encodeURIComponent("导航项需要填写标签和以 / 或 http(s):// 开头的地址")}`);
    }
    navRaw = JSON.stringify(nav);
  }
  if (navRaw !== undefined) {
    try {
      const nav = JSON.parse(navRaw);
      if (!Array.isArray(nav) || nav.some((n) => !n || !n.label || !n.url)) throw new Error("导航格式不正确");
      setSetting("nav", JSON.stringify(nav));
    } catch (err) {
      invalidateSettings();
      return res.redirect(`/admin/settings?err=${encodeURIComponent(`导航错误：${err.message}`)}`);
    }
  }
  setSetting("comments_enabled", req.body.comments_enabled === "1" ? "1" : "0");
  invalidateSettings();
  audit("settings_updated", { userId: req.user.id, ipHash: ipHash(req) });
  res.redirect(`/admin/settings?ok=${encodeURIComponent("已保存，前台已生效")}`);
});

/* ---------- 系统 ---------- */
router.get("/system", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "system", {
    title: "备份与记录", status: systemStatus(), backups: listBackups(), logs: auditTrail(80), err, ok, section: "system",
  });
});

router.post("/system/backup", (req, res) => {
  try {
    const backup = createBackup(req);
    res.redirect(`/admin/system?ok=${encodeURIComponent(`备份完成：${backup.name}`)}`);
  } catch (err) {
    res.redirect(`/admin/system?err=${encodeURIComponent(`备份失败：${err.message}`)}`);
  }
});

router.post("/system/backup-full", async (req, res) => {
  try {
    const backup = await createFullBackup(req);
    res.redirect(`/admin/system?ok=${encodeURIComponent(`完整备份完成：${backup.name}`)}`);
  } catch (err) {
    res.redirect(`/admin/system?err=${encodeURIComponent(`完整备份失败：${err.message}`)}`);
  }
});

router.get("/system/backups/:name", (req, res) => {
  const fp = backupPath(req.params.name);
  if (!fp) return res.status(404).end();
  audit("backup_downloaded", { userId: req.user.id, targetType: "database", targetId: req.params.name, ipHash: ipHash(req) });
  res.download(fp);
});

router.post("/system/backups/:name/delete", (req, res) => {
  const ok = deleteBackup(req.params.name);
  res.redirect("/admin/system" + (ok ? `?ok=${encodeURIComponent("备份已删除")}` : `?err=${encodeURIComponent("备份不存在")}`));
});

/* ---------- 账号 ---------- */
router.get("/account", (req, res) => {
  const { err, ok } = flash(req);
  view(res, "account", {
    title: "账号与安全", sessions: listSessions(req.user.id), err, ok, section: "account",
    revoked: req.query.revoked === "1",
  });
});

router.post("/account/password", changePassword);
router.post("/account/sessions/revoke", revokeOtherSessions);

function normalizeContact(body = {}) {
  return {
    name: String(body.name || "").trim().slice(0, 60),
    handle: String(body.handle || "").trim().slice(0, 120),
    url: String(body.url || "").trim().slice(0, 500),
    icon: ["github", "bilibili", "mail"].includes(body.icon) ? body.icon : "mail",
  };
}

function parseExtra(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch { /* ignore */ }
  return {};
}

function readExtra(body = {}) {
  const base = parseExtra(body.extra_raw !== undefined ? body.extra_raw : body.extra);
  const extra = { ...base };
  if (body.extra_stack !== undefined) {
    const stack = splitList(String(body.extra_stack || "").replace(/[、;；\n]/g, ","));
    if (stack.length) extra.stack = stack; else delete extra.stack;
  }
  const fields = [["extra_demo", "demo"], ["extra_repo", "repo"], ["extra_status", "status"], ["extra_cover_alt", "cover_alt"]];
  for (const [field, key] of fields) {
    if (body[field] === undefined) continue;
    const value = String(body[field] || "").trim();
    if (!value) { delete extra[key]; continue; }
    if ((key === "demo" || key === "repo") && !isHttpUrl(value)) continue;
    extra[key] = value.slice(0, 500);
  }
  return extra;
}

export default router;
