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
import {
  getThemeConfig, saveThemeConfigPatch, replaceThemeConfig, resetThemeConfig, diffSummary,
  PALETTE_LABELS, SIDEBAR_CARDS,
} from "../theme-config.js";
import { clearWeatherCache } from "../weather.js";
import { pruneVisitorDays } from "../stats.js";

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
  const tcfg = getThemeConfig();
  const rendered = renderMarkdown(post.body, { title: post.title, codeCopy: tcfg.post.code_copy });
  const { prev, next: nextPost } = post.status === "published" ? neighbors(post) : { prev: null, next: null };
  res.render("post", {
    title: `${post.title}（预览）`, description: post.summary, post, rendered,
    showToc: tcfg.post.toc_min_headings > 0 && rendered.toc.filter((t) => t.level <= 3).length >= tcfg.post.toc_min_headings,
    prev, nextPost, related: [],
    comments: [], commentCount: 0, commentError: "", commentValues: {}, preview: true,
  });
});

/* ---------- 预览与导入 ---------- */
router.post("/api/preview", (req, res) => {
  const rendered = renderMarkdown(String(req.body?.markdown || ""), { codeCopy: getThemeConfig().post.code_copy });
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

/* ---------- 站点设置（分页签） ---------- */
function formList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function zipRows(body, keys) {
  const lists = keys.map((key) => formList(body[key]));
  const length = lists.reduce((max, list) => Math.max(max, list.length), 0);
  const rows = [];
  for (let i = 0; i < length; i++) {
    const row = {};
    keys.forEach((key, index) => { row[key] = lists[index][i] ?? ""; });
    rows.push(row);
  }
  return rows;
}

function checkboxValue(body, key) {
  const value = body[key];
  return value === "1" || value === "on" || value === true;
}

function textValue(body, key, max = 200) {
  return String(body[key] ?? "").trim().slice(0, max);
}

function numberValue(body, key, fallback) {
  const raw = body[key];
  if (raw === undefined || raw === null || raw === "") return fallback;
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

function settingsView(res, template, data = {}) {
  return view(res, template, {
    theme: getThemeConfig(),
    settings: allSettings(),
    paletteLabels: PALETTE_LABELS,
    sidebarCards: SIDEBAR_CARDS,
    ...data,
  });
}

function saveThemeGroups(req, res, groups, redirectTo, successMessage = "已保存，前台已生效") {
  try {
    const before = getThemeConfig();
    const after = saveThemeConfigPatch(groups);
    for (const group of Object.keys(groups)) {
      audit("theme_config_updated", {
        userId: req.user.id, targetType: "theme_config", targetId: group,
        detail: diffSummary(before[group], after[group]), ipHash: ipHash(req),
      });
    }
    if (Object.prototype.hasOwnProperty.call(groups, "widgets")) clearWeatherCache();
    if (Object.prototype.hasOwnProperty.call(groups, "stats")) {
      try { pruneVisitorDays(after.stats.retention_days); } catch { /* ignore */ }
    }
    return res.redirect(`${redirectTo}?ok=${encodeURIComponent(successMessage)}`);
  } catch (err) {
    return res.redirect(`${redirectTo}?err=${encodeURIComponent(err.message || "保存失败")}`);
  }
}

router.get("/settings", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings", { title: "站点设置", err, ok, section: "settings" });
});

router.get("/settings/home", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-home", { title: "首页设置", err, ok, section: "settings" });
});

router.get("/settings/sidebar", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-sidebar", { title: "侧栏与组件", err, ok, section: "settings" });
});

router.get("/settings/post", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-post", { title: "阅读页设置", err, ok, section: "settings" });
});

router.get("/settings/pages", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-pages", { title: "页面与页脚", navItems: navItems(), err, ok, section: "settings" });
});

router.get("/settings/appearance", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-appearance", { title: "外观设置", err, ok, section: "settings" });
});

router.get("/settings/stats", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-stats", { title: "统计设置", err, ok, section: "settings" });
});

router.get("/settings/advanced", (req, res) => {
  const { err, ok } = flash(req);
  settingsView(res, "settings-advanced", {
    title: "高级配置", configJson: JSON.stringify(getThemeConfig(), null, 2), err, ok, section: "settings",
  });
});

router.get("/settings/advanced/export", (req, res) => {
  audit("theme_config_exported", { userId: req.user.id, targetType: "theme_config", detail: "export", ipHash: ipHash(req) });
  res.setHeader("Content-Disposition", 'attachment; filename="audience-theme-config.json"');
  res.type("application/json").send(JSON.stringify(getThemeConfig(), null, 2));
});

router.post("/settings/advanced/import", (req, res) => {
  let parsed;
  try {
    parsed = JSON.parse(String(req.body.config_json || ""));
  } catch {
    return res.redirect(`/admin/settings/advanced?err=${encodeURIComponent("配置 JSON 解析失败，请检查格式")}`);
  }
  try {
    replaceThemeConfig(parsed);
    clearWeatherCache();
    audit("theme_config_imported", { userId: req.user.id, targetType: "theme_config", detail: "import", ipHash: ipHash(req) });
    return res.redirect(`/admin/settings/advanced?ok=${encodeURIComponent("配置已导入并生效")}`);
  } catch (err) {
    return res.redirect(`/admin/settings/advanced?err=${encodeURIComponent(`导入失败：${err.message}`)}`);
  }
});

router.post("/settings/advanced/reset", (req, res) => {
  resetThemeConfig();
  clearWeatherCache();
  audit("theme_config_reset", { userId: req.user.id, targetType: "theme_config", detail: "reset", ipHash: ipHash(req) });
  res.redirect(`/admin/settings/advanced?ok=${encodeURIComponent("已恢复默认配置")}`);
});

router.post("/settings", (req, res) => {
  const keys = ["title", "subtitle", "description", "author", "avatar", "share_image", "favicon", "icp", "police_icp", "police_icp_url", "footer_note"];
  for (const key of keys) {
    if (req.body[key] !== undefined) setSetting(key, String(req.body[key]).trim().slice(0, 500));
  }
  invalidateSettings();
  audit("settings_updated", { userId: req.user.id, targetType: "site", targetId: "basic", ipHash: ipHash(req) });
  res.redirect(`/admin/settings?ok=${encodeURIComponent("已保存，前台已生效")}`);
});

router.post("/settings/home", (req, res) => {
  for (const key of ["hero_label", "hero_title", "hero_text"]) {
    if (req.body[key] !== undefined) setSetting(key, String(req.body[key]).trim().slice(0, 500));
  }
  invalidateSettings();
  const headings = {};
  for (const key of ["featured", "auto_lead", "after_lead", "after_featured", "latest", "search", "all_link"]) {
    headings[key] = textValue(req.body, `home_heading_${key}`, 40);
  }
  const cardFields = {};
  for (const key of ["summary", "category", "reading_time", "views", "tags", "thumbnail", "work_meta"]) {
    cardFields[key] = checkboxValue(req.body, `home_card_${key}`);
  }
  const patch = {
    hero_visible: checkboxValue(req.body, "home_hero_visible"),
    lead_mode: textValue(req.body, "home_lead_mode", 20),
    per_page: numberValue(req.body, "home_per_page", 6),
    columns_breakpoint: numberValue(req.body, "home_columns_breakpoint", 1280),
    headings,
    card_fields: cardFields,
  };
  saveThemeGroups(req, res, { home: patch }, "/admin/settings/home");
});

router.post("/settings/sidebar", (req, res) => {
  const rows = zipRows(req.body, ["sidebar_card", "sidebar_visible"]);
  const order = [];
  const hidden = [];
  for (const row of rows) {
    const card = String(row.sidebar_card || "").trim();
    if (!SIDEBAR_CARDS.includes(card) || order.includes(card)) continue;
    order.push(card);
    if (String(row.sidebar_visible) === "0") hidden.push(card);
  }
  const articleHidden = [];
  for (const card of SIDEBAR_CARDS) {
    if (!checkboxValue(req.body, `article_${card}`)) articleHidden.push(card);
  }
  const sidebar = {
    order,
    hidden,
    article_hidden: articleHidden,
    contacts_on_article: checkboxValue(req.body, "article_contacts"),
    friends_limit: numberValue(req.body, "sidebar_friends_limit", 4),
  };
  const playlist = zipRows(req.body, ["music_title", "music_url", "music_cover"]).map((row) => ({
    title: String(row.music_title || "").trim(),
    url: String(row.music_url || "").trim(),
    cover: String(row.music_cover || "").trim(),
  })).filter((item) => item.title || item.url || item.cover);
  const widgets = {
    enabled: checkboxValue(req.body, "widgets_enabled"),
    show_clock: checkboxValue(req.body, "widgets_show_clock"),
    clock_format: textValue(req.body, "widgets_clock_format", 4) || "24",
    show_date: checkboxValue(req.body, "widgets_show_date"),
    weather_enabled: checkboxValue(req.body, "widgets_weather_enabled"),
    weather_city: textValue(req.body, "widgets_weather_city", 20),
    weather_lat: numberValue(req.body, "widgets_weather_lat", 30.5728),
    weather_lon: numberValue(req.body, "widgets_weather_lon", 104.0668),
    radio_enabled: checkboxValue(req.body, "widgets_radio_enabled"),
    default_volume: numberValue(req.body, "widgets_default_volume", 0.6),
    playlist,
  };
  saveThemeGroups(req, res, { sidebar, widgets }, "/admin/settings/sidebar");
});

router.post("/settings/post", (req, res) => {
  if (req.body.comment_intro !== undefined) setSetting("comment_intro", String(req.body.comment_intro).trim().slice(0, 300));
  setSetting("comments_enabled", checkboxValue(req.body, "comments_enabled") ? "1" : "0");
  invalidateSettings();
  const patch = {
    cover_max_height: numberValue(req.body, "post_cover_max_height", 380),
    toc_min_headings: numberValue(req.body, "post_toc_min_headings", 3),
    floating_toc: checkboxValue(req.body, "post_floating_toc"),
    related_count: numberValue(req.body, "post_related_count", 3),
    reading_progress: checkboxValue(req.body, "post_reading_progress"),
    back_to_top: checkboxValue(req.body, "post_back_to_top"),
    code_copy: checkboxValue(req.body, "post_code_copy"),
    lightbox: checkboxValue(req.body, "post_lightbox"),
    show_views: checkboxValue(req.body, "post_show_views"),
    show_updated: checkboxValue(req.body, "post_show_updated"),
    show_comment_link: checkboxValue(req.body, "post_show_comment_link"),
    comment_zero_label: textValue(req.body, "post_comment_zero_label", 20) || "参与讨论",
    license_text: textValue(req.body, "post_license_text", 60),
    license_url: textValue(req.body, "post_license_url", 500),
  };
  saveThemeGroups(req, res, { post: patch }, "/admin/settings/post");
});

router.post("/settings/pages", (req, res) => {
  let nav;
  try {
    if (req.body.nav !== undefined) {
      nav = JSON.parse(String(req.body.nav || "[]"));
      if (!Array.isArray(nav) || nav.some((n) => !n || !n.label || !n.url)) throw new Error("导航格式不正确");
    } else {
      nav = zipRows(req.body, ["nav_label", "nav_url"]).map((row) => ({
        label: String(row.nav_label || "").trim().slice(0, 40),
        url: String(row.nav_url || "").trim().slice(0, 300),
      })).filter((item) => item.label || item.url);
      if (nav.some((item) => !item.label || !item.url || !/^(\/|https?:\/\/)/.test(item.url))) {
        throw new Error("导航项需要填写标签和以 / 或 http(s):// 开头的地址");
      }
    }
  } catch (err) {
    return res.redirect(`/admin/settings/pages?err=${encodeURIComponent(err.message || "导航格式不正确")}`);
  }
  const pages = {
    page_labels: {
      about: textValue(req.body, "page_label_about", 40),
      resource: textValue(req.body, "page_label_resource", 40),
      link: textValue(req.body, "page_label_link", 40),
    },
    archive: {
      eyebrow: textValue(req.body, "archive_eyebrow", 40),
      title: textValue(req.body, "archive_title", 30),
      meta: textValue(req.body, "archive_meta", 40),
      months: checkboxValue(req.body, "archive_months"),
    },
    link: {
      info_card: checkboxValue(req.body, "link_info_card"),
      grid: checkboxValue(req.body, "link_grid"),
    },
    resource: { cards: checkboxValue(req.body, "resource_cards") },
  };
  const footer = {
    show_stats: checkboxValue(req.body, "footer_show_stats"),
    links: zipRows(req.body, ["footer_label", "footer_url", "footer_visible"]).map((row) => ({
      label: String(row.footer_label || "").trim(),
      url: String(row.footer_url || "").trim(),
      visible: String(row.footer_visible) !== "0",
    })).filter((item) => item.label || item.url),
  };
  try {
    const before = getThemeConfig();
    const after = saveThemeConfigPatch({ pages, footer });
    audit("theme_config_updated", {
      userId: req.user.id, targetType: "theme_config", targetId: "pages",
      detail: diffSummary(before.pages, after.pages), ipHash: ipHash(req),
    });
    audit("theme_config_updated", {
      userId: req.user.id, targetType: "theme_config", targetId: "footer",
      detail: diffSummary(before.footer, after.footer), ipHash: ipHash(req),
    });
    setSetting("nav", JSON.stringify(nav));
    invalidateSettings();
    return res.redirect(`/admin/settings/pages?ok=${encodeURIComponent("已保存，前台已生效")}`);
  } catch (err) {
    return res.redirect(`/admin/settings/pages?err=${encodeURIComponent(err.message || "保存失败")}`);
  }
});

router.post("/settings/appearance", (req, res) => {
  const patch = {
    palette: textValue(req.body, "appearance_palette", 20),
    radius: numberValue(req.body, "appearance_radius", 12),
    measure: numberValue(req.body, "appearance_measure", 720),
    container_max: numberValue(req.body, "appearance_container_max", 1920),
  };
  saveThemeGroups(req, res, { appearance: patch }, "/admin/settings/appearance");
});

router.post("/settings/stats", (req, res) => {
  const patch = {
    enabled: checkboxValue(req.body, "stats_enabled"),
    show_today: checkboxValue(req.body, "stats_show_today"),
    retention_days: numberValue(req.body, "stats_retention_days", 180),
  };
  saveThemeGroups(req, res, { stats: patch }, "/admin/settings/stats");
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
