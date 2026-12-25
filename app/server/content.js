import db, { now } from "./db.js";
import { autoPostSlug, excerptFrom, formatArchiveId, postPath, textStats, toIso } from "./util.js";

export const POST_STATUS = ["draft", "published", "scheduled", "trashed"];

function pickBodyValue(value) {
  return Array.isArray(value) ? value.filter((v) => v !== undefined && v !== "").pop() : value;
}

export function resolveStatus(body = {}, current = "draft") {
  const raw = pickBodyValue(body.status);
  const intent = pickBodyValue(body.intent);
  const requested = POST_STATUS.includes(raw) ? raw : "";
  if (intent === "draft") {
    // 已发布文章保存草稿不能让它下线：下线必须通过明确的“设为不公开”动作（intent=publish + status=draft）
    if (current === "published") return "published";
    return "draft";
  }
  if (intent === "publish") {
    if (requested === "scheduled") return "scheduled";
    // 已发布文章选中“草稿（不公开）”后点击主按钮，应真正下线而不是重新发布
    if (requested === "draft" && current === "published") return "draft";
    return "published";
  }
  if (requested && requested !== "trashed") return requested;
  return POST_STATUS.includes(current) ? current : "draft";
}

const POST_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug, COALESCE(pv.views, 0) AS views
  FROM posts p LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN post_views pv ON pv.post_id = p.id
`;

export function tagsForPosts(postIds) {
  if (!postIds.length) return new Map();
  const rows = db.prepare(
    `SELECT pt.post_id, t.id, t.name, t.slug FROM post_tags pt JOIN tags t ON t.id = pt.tag_id
     WHERE pt.post_id IN (${postIds.map(() => "?").join(",")}) ORDER BY t.name`,
  ).all(...postIds);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.post_id)) map.set(row.post_id, []);
    map.get(row.post_id).push({ id: row.id, name: row.name, slug: row.slug });
  }
  return map;
}

function firstImage(body) {
  const match = String(body || "").match(/!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/);
  return match ? match[1] : "";
}

export function decoratePosts(posts) {
  const tags = tagsForPosts(posts.map((p) => p.id));
  return posts.map((p) => ({
    ...p,
    featured: !!p.featured,
    allow_comments: !!p.allow_comments,
    extra: parseExtra(p.extra),
    tags: tags.get(p.id) || [],
    href: postPath(p),
    thumb: p.cover || firstImage(p.body),
    archive_label: formatArchiveId(p),
    reading_minutes: textStats(p.body).minutes,
    views: Number(p.views) || 0,
  }));
}

export function parseExtra(value) {
  if (!value) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value) || {}; } catch { return {}; }
}

export function listPublished({ page = 1, perPage = 10, category = "", tag = "", q = "", year = "", month = "" } = {}) {
  const where = ["p.status = 'published'", "p.published_at <= ?"];
  const args = [now()];
  if (category) { where.push("c.slug = ?"); args.push(category); }
  if (tag) { where.push("EXISTS (SELECT 1 FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=p.id AND t.slug=?)"); args.push(tag); }
  if (q) { where.push("(p.title LIKE ? OR p.summary LIKE ? OR p.body LIKE ?)"); const like = `%${q}%`; args.push(like, like, like); }
  if (year) { where.push("substr(p.published_at,1,4) = ?"); args.push(String(year)); }
  if (month) { where.push("substr(p.published_at,6,2) = ?"); args.push(String(month).padStart(2, "0")); }
  const clause = where.join(" AND ");
  const total = db.prepare(`SELECT COUNT(*) n FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE ${clause}`).get(...args).n;
  const offset = (page - 1) * perPage;
  const rows = db.prepare(`${POST_SELECT} WHERE ${clause} ORDER BY p.published_at DESC, p.id DESC LIMIT ? OFFSET ?`)
    .all(...args, perPage, offset);
  return { posts: decoratePosts(rows), total, page, perPage, pages: Math.max(1, Math.ceil(total / perPage)) };
}

export function featuredPost() {
  const row = db.prepare(`${POST_SELECT} WHERE p.status='published' AND p.published_at <= ? AND p.featured = 1 ORDER BY p.published_at DESC LIMIT 1`).get(now());
  if (!row) return null;
  return decoratePosts([row])[0];
}

export function getPublishedBySlug(slug) {
  const row = db.prepare(`${POST_SELECT} WHERE p.slug = ? AND p.status='published' AND p.published_at <= ?`).get(slug, now());
  if (!row) return null;
  return decoratePosts([row])[0];
}

export function getPostById(id) {
  const row = db.prepare(`${POST_SELECT} WHERE p.id = ?`).get(id);
  if (!row) return null;
  return decoratePosts([row])[0];
}

export function getPostBySlugAdmin(slug) {
  const row = db.prepare(`${POST_SELECT} WHERE p.slug = ?`).get(slug);
  return row ? decoratePosts([row])[0] : null;
}

export function listAdminPosts({ status = "all", q = "", categoryId = "" } = {}) {
  const where = [];
  const args = [];
  if (status === "trashed") where.push("p.status = 'trashed'");
  else if (status === "draft") where.push("p.status = 'draft'");
  else if (status === "published") where.push("p.status = 'published'");
  else if (status === "scheduled") where.push("p.status = 'scheduled'");
  else where.push("p.status <> 'trashed'");
  if (categoryId) { where.push("p.category_id = ?"); args.push(Number(categoryId)); }
  if (q) { where.push("(p.title LIKE ? OR p.slug LIKE ? OR p.summary LIKE ?)"); const like = `%${q}%`; args.push(like, like, like); }
  const rows = db.prepare(`${POST_SELECT} WHERE ${where.join(" AND ")} ORDER BY COALESCE(p.updated_at,p.created_at) DESC, p.id DESC`).all(...args);
  return decoratePosts(rows);
}

export function ensureCategory(name) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const existing = db.prepare("SELECT * FROM categories WHERE name = ?").get(clean);
  if (existing) return existing;
  const info = db.prepare("INSERT INTO categories (name, slug) VALUES (?,?)").run(clean, clean);
  return db.prepare("SELECT * FROM categories WHERE id = ?").get(info.lastInsertRowid);
}

export function ensureTags(names) {
  const ids = [];
  for (const name of names) {
    const clean = String(name || "").trim();
    if (!clean) continue;
    let row = db.prepare("SELECT * FROM tags WHERE name = ?").get(clean);
    if (!row) {
      const info = db.prepare("INSERT INTO tags (name, slug) VALUES (?,?)").run(clean, clean);
      row = db.prepare("SELECT * FROM tags WHERE id = ?").get(info.lastInsertRowid);
    }
    ids.push(row.id);
  }
  return ids;
}

export function setPostTags(postId, tagIds) {
  db.prepare("DELETE FROM post_tags WHERE post_id = ?").run(postId);
  const stmt = db.prepare("INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (?,?)");
  for (const id of tagIds) stmt.run(postId, id);
}

export function publishScheduled(reference = now()) {
  const result = db.prepare(
    "UPDATE posts SET status='published', updated_at=? WHERE status='scheduled' AND published_at IS NOT NULL AND published_at <= ?",
  ).run(reference, reference);
  return result.changes;
}

export function nextRevision(postId) {
  const row = db.prepare("SELECT revision FROM posts WHERE id=?").get(postId);
  return (row?.revision || 0) + 1;
}

export function uniquePostSlug(title, excludeId = null) {
  const base = autoPostSlug(title);
  let slug = base;
  let seq = 2;
  while (db.prepare("SELECT id FROM posts WHERE slug=? AND id<>?").get(slug, excludeId || 0)) {
    slug = `${base}-${seq++}`;
  }
  return slug;
}

export function nextArchiveId() {
  const rows = db.prepare("SELECT archive_id FROM posts WHERE archive_id IS NOT NULL AND archive_id <> ''").all();
  let max = 0;
  for (const row of rows) {
    const match = String(row.archive_id).match(/^X-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `X-${String(max + 1).padStart(3, "0")}`;
}

export function savePost(input, { userId = null } = {}) {
  const t = now();
  const category = ensureCategory(input.category);
  const tagIds = ensureTags(input.tags || []);
  const status = POST_STATUS.includes(input.status) ? input.status : "draft";
  const publishedAt = input.published_at ? toIso(input.published_at) : (status === "published" ? t : null);
  const extra = JSON.stringify(input.extra && typeof input.extra === "object" ? input.extra : {});
  const base = {
    title: String(input.title || "").trim() || "未命名",
    summary: String(input.summary || "").trim() || excerptFrom(input.body || ""),
    body: String(input.body || ""),
    status,
    published_at: publishedAt,
    category_id: category ? category.id : null,
    featured: input.featured ? 1 : 0,
    allow_comments: input.allow_comments === false ? 0 : 1,
    archive_id: input.archive_id ? String(input.archive_id).trim() : null,
    cover: input.cover ? String(input.cover).trim() : null,
    extra,
  };

  if (input.id) {
    const prev = db.prepare("SELECT * FROM posts WHERE id = ?").get(input.id);
    if (!prev) throw new Error("文章不存在");
    base.archive_id = base.archive_id || prev.archive_id || nextArchiveId();

    let slug = prev.slug;
    const requestedSlug = String(input.slug || "").trim().toLowerCase();
    if (requestedSlug && requestedSlug !== prev.slug) {
      if (prev.status === "published") {
        const err = new Error("已发布文章不能直接修改 slug；请先转为草稿或保留现有地址。");
        err.code = "SLUG_LOCKED";
        throw err;
      }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(requestedSlug)) {
        const err = new Error("slug 只能包含小写字母、数字和连字符。");
        err.code = "SLUG_INVALID";
        throw err;
      }
      if (db.prepare("SELECT id FROM posts WHERE slug = ? AND id <> ?").get(requestedSlug, prev.id)) {
        const err = new Error("slug 已被其他文章使用。");
        err.code = "SLUG_CONFLICT";
        throw err;
      }
      slug = requestedSlug;
    }

    db.prepare(
      `UPDATE posts SET slug=@slug, title=@title, summary=@summary, body=@body, status=@status, published_at=@published_at,
       category_id=@category_id, featured=@featured, allow_comments=@allow_comments, archive_id=@archive_id,
       cover=@cover, extra=@extra, updated_at=@updated_at, revision=revision+1 WHERE id=@id`,
    ).run({ ...base, slug, updated_at: t, id: input.id });
    setPostTags(input.id, tagIds);
    db.prepare(
      "INSERT INTO post_revisions (post_id, revision, title, summary, body, meta, created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(input.id, (prev.revision || 0) + 1, base.title, base.summary, base.body, extra, t);
    return getPostById(input.id);
  }

  base.archive_id = base.archive_id || nextArchiveId();
  let slug = String(input.slug || "").trim().toLowerCase();
  if (!slug) {
    slug = uniquePostSlug(base.title);
  } else {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      const err = new Error("slug 只能包含小写字母、数字和连字符。");
      err.code = "SLUG_INVALID";
      throw err;
    }
    if (db.prepare("SELECT id FROM posts WHERE slug = ?").get(slug)) {
      const err = new Error("slug 已存在");
      err.code = "SLUG_CONFLICT";
      throw err;
    }
  }
  const info = db.prepare(
    `INSERT INTO posts (slug, title, summary, body, status, published_at, created_at, updated_at, category_id,
      featured, allow_comments, archive_id, cover, extra, revision)
     VALUES (@slug,@title,@summary,@body,@status,@published_at,@created_at,@updated_at,@category_id,
      @featured,@allow_comments,@archive_id,@cover,@extra,1)`,
  ).run({ ...base, slug, created_at: t, updated_at: t });
  const id = Number(info.lastInsertRowid);
  setPostTags(id, tagIds);
  db.prepare(
    "INSERT INTO post_revisions (post_id, revision, title, summary, body, meta, created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(id, 1, base.title, base.summary, base.body, extra, t);
  return getPostById(id);
}

export function setPostStatus(id, status) {
  if (!POST_STATUS.includes(status)) throw new Error("无效状态");
  const t = now();
  const post = db.prepare("SELECT * FROM posts WHERE id=?").get(id);
  if (!post) return null;
  const publishedAt = status === "published" && !post.published_at ? t : post.published_at;
  db.prepare("UPDATE posts SET status=?, published_at=?, updated_at=? WHERE id=?").run(status, publishedAt, t, id);
  return getPostById(id);
}

export function deletePostHard(id) {
  db.prepare("DELETE FROM posts WHERE id = ?").run(id);
}

export function revisionsFor(postId) {
  return db.prepare("SELECT * FROM post_revisions WHERE post_id=? ORDER BY revision DESC LIMIT 30").all(postId);
}

export function autosavePost(id, input = {}) {
  const t = now();
  const post = db.prepare("SELECT * FROM posts WHERE id=?").get(id);
  if (!post) return null;
  const category = input.category !== undefined ? ensureCategory(input.category) : null;
  const fields = {
    title: input.title !== undefined ? String(input.title).slice(0, 200) : post.title,
    summary: input.summary !== undefined ? String(input.summary).slice(0, 500) : post.summary,
    body: input.body !== undefined ? String(input.body) : post.body,
    category_id: category ? category.id : post.category_id,
    updated_at: t,
    id,
  };
  db.prepare(
    "UPDATE posts SET title=@title, summary=@summary, body=@body, category_id=@category_id, updated_at=@updated_at WHERE id=@id",
  ).run(fields);
  if (Array.isArray(input.tags)) setPostTags(id, ensureTags(input.tags));
  return getPostById(id);
}

export function neighbors(post) {
  const prev = db.prepare(
    `${POST_SELECT} WHERE p.status='published' AND p.published_at <= ? AND (p.published_at < ? OR (p.published_at = ? AND p.id < ?))
     ORDER BY p.published_at DESC, p.id DESC LIMIT 1`,
  ).get(now(), post.published_at, post.published_at, post.id);
  const next = db.prepare(
    `${POST_SELECT} WHERE p.status='published' AND p.published_at <= ? AND (p.published_at > ? OR (p.published_at = ? AND p.id > ?))
     ORDER BY p.published_at ASC, p.id ASC LIMIT 1`,
  ).get(now(), post.published_at, post.published_at, post.id);
  return {
    prev: prev ? decoratePosts([prev])[0] : null,
    next: next ? decoratePosts([next])[0] : null,
  };
}

export function relatedPosts(post, limit = 3) {
  if (!post) return [];
  const candidates = decoratePosts(db.prepare(
    `${POST_SELECT} WHERE p.status='published' AND p.published_at <= ? AND p.id <> ? ORDER BY p.published_at DESC, p.id DESC LIMIT 60`,
  ).all(now(), post.id));
  const tagIds = new Set((post.tags || []).map((t) => t.id));
  return candidates
    .map((item) => {
      const shared = (item.tags || []).filter((t) => tagIds.has(t.id)).length;
      const sameCategory = post.category_id && item.category_id === post.category_id ? 1 : 0;
      return { item, score: shared * 3 + sameCategory };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || String(b.item.published_at).localeCompare(String(a.item.published_at)))
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function randomPublished() {
  const row = db.prepare(
    `${POST_SELECT} WHERE p.status='published' AND p.published_at <= ? ORDER BY RANDOM() LIMIT 1`,
  ).get(now());
  return row ? decoratePosts([row])[0] : null;
}

export function countNewComments(since = "") {
  if (!since) return db.prepare("SELECT COUNT(*) n FROM comments WHERE status <> 'trashed'").get().n;
  return db.prepare("SELECT COUNT(*) n FROM comments WHERE created_at > ? AND status <> 'trashed'").get(since).n;
}

export function restoreRevision(postId, revision) {
  const post = getPostById(postId);
  if (!post) return null;
  const rev = db.prepare("SELECT * FROM post_revisions WHERE post_id=? AND revision=?").get(postId, Number(revision));
  if (!rev) return null;
  return savePost({
    ...post,
    title: rev.title,
    summary: rev.summary,
    body: rev.body,
    extra: parseExtra(rev.meta),
    category: post.category_name,
    tags: (post.tags || []).map((t) => t.name),
  });
}

export function categoriesWithCounts() {
  return db.prepare(
    `SELECT c.*, COUNT(p.id) n FROM categories c
     LEFT JOIN posts p ON p.category_id=c.id AND p.status='published' AND p.published_at <= ?
     GROUP BY c.id ORDER BY n DESC, c.name`,
  ).all(now());
}

export function tagsWithCounts() {
  return db.prepare(
    `SELECT t.*, COUNT(pt.post_id) n FROM tags t
     LEFT JOIN post_tags pt ON pt.tag_id=t.id
     LEFT JOIN posts p ON p.id=pt.post_id AND p.status='published' AND p.published_at <= ?
     GROUP BY t.id HAVING n > 0 ORDER BY n DESC, t.name`,
  ).all(now());
}

export function archiveYears() {
  return db.prepare(
    `SELECT substr(published_at,1,4) year, substr(published_at,6,2) month, COUNT(*) n
     FROM posts WHERE status='published' AND published_at <= ? GROUP BY year, month ORDER BY year DESC, month DESC`,
  ).all(now());
}

const PAGES = ["about", "resource", "link"];
export { PAGES };

export function getPage(slug) {
  return db.prepare("SELECT * FROM pages WHERE slug=?").get(slug);
}

export function listPages() {
  return db.prepare("SELECT id, slug, title, updated_at FROM pages ORDER BY id").all();
}

export function savePage(slug, { title, summary = "", body }) {
  if (!PAGES.includes(slug)) throw new Error("页面不允许编辑");
  const t = now();
  const existing = getPage(slug);
  if (existing) {
    db.prepare("UPDATE pages SET title=?, summary=?, body=?, updated_at=?, revision=revision+1 WHERE slug=?")
      .run(String(title || existing.title), String(summary || ""), String(body || ""), t, slug);
  } else {
    db.prepare("INSERT INTO pages (slug,title,summary,body,updated_at,revision) VALUES (?,?,?,?,?,1)")
      .run(slug, String(title || slug), String(summary || ""), String(body || ""), t);
  }
  return getPage(slug);
}

export function groupedLinks() {
  const groups = db.prepare("SELECT * FROM link_groups ORDER BY sort, id").all();
  const links = db.prepare("SELECT * FROM links ORDER BY sort, id").all();
  return groups.map((g) => ({ ...g, links: links.filter((l) => l.group_id === g.id) }));
}

export function allLinks() {
  return db.prepare("SELECT l.*, g.name group_name FROM links l JOIN link_groups g ON g.id=l.group_id ORDER BY g.sort, l.sort, l.id").all();
}

export function allContacts() {
  return db.prepare("SELECT * FROM contacts ORDER BY sort, id").all();
}

export function commentsForPost(postId, { includeStatuses = ["published"] } = {}) {
  const placeholders = includeStatuses.map(() => "?").join(",");
  const rows = db.prepare(
    `SELECT * FROM comments WHERE post_id=? AND status IN (${placeholders}) ORDER BY created_at ASC, id ASC`,
  ).all(postId, ...includeStatuses);
  return buildCommentTree(rows);
}

export function buildCommentTree(rows) {
  const map = new Map(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots = [];
  for (const row of rows) {
    const node = map.get(row.id);
    if (row.parent_id && map.has(row.parent_id)) map.get(row.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

export function countComments(postId) {
  return db.prepare("SELECT COUNT(*) n FROM comments WHERE post_id=? AND status='published'").get(postId).n;
}

export function commentStats() {
  const rows = db.prepare("SELECT status, COUNT(*) n FROM comments GROUP BY status").all();
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export function listCommentsAdmin({ status = "all", q = "", postId = "" } = {}) {
  const where = [];
  const args = [];
  if (status !== "all") { where.push("c.status = ?"); args.push(status); }
  if (postId) { where.push("c.post_id = ?"); args.push(Number(postId)); }
  if (q) { where.push("(c.body LIKE ? OR c.nick LIKE ?)"); const like = `%${q}%`; args.push(like, like); }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return db.prepare(
    `SELECT c.*, p.title post_title, p.slug post_slug,
      (SELECT COUNT(*) FROM comments r WHERE r.root_id = COALESCE(c.root_id, c.id) AND r.status <> 'trashed') replies
     FROM comments c JOIN posts p ON p.id=c.post_id
     ${clause} ORDER BY c.created_at DESC, c.id DESC LIMIT 300`,
  ).all(...args);
}

export function getComment(id) {
  return db.prepare("SELECT * FROM comments WHERE id=?").get(id);
}

export function commentDescendantIds(id) {
  return db.prepare(
    `WITH RECURSIVE tree(id) AS (
       SELECT id FROM comments WHERE id = ?
       UNION ALL SELECT c.id FROM comments c JOIN tree t ON c.parent_id = t.id
     ) SELECT id FROM tree`,
  ).all(id).map((r) => r.id);
}

export function setCommentStatus(id, status) {
  if (!["published", "spam", "trashed"].includes(status)) throw new Error("无效状态");
  const ids = status === "trashed" ? commentDescendantIds(id) : [id];
  const stmt = db.prepare("UPDATE comments SET status=? WHERE id=?");
  const tx = db.transaction((list) => { for (const cid of list) stmt.run(status, cid); });
  tx(ids);
  return ids.length;
}

export function deleteCommentSubtree(id) {
  const ids = commentDescendantIds(id);
  const stmt = db.prepare("DELETE FROM comments WHERE id=?");
  const tx = db.transaction((list) => { for (const cid of list) stmt.run(cid); });
  tx(ids);
  return ids.length;
}

export function dashboardStats() {
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  return {
    published: one("SELECT COUNT(*) n FROM posts WHERE status='published'").n,
    drafts: one("SELECT COUNT(*) n FROM posts WHERE status='draft'").n,
    revisions: one("SELECT COUNT(*) n FROM posts WHERE status='published' AND revision > 1").n,
    comments: one("SELECT COUNT(*) n FROM comments WHERE status='published'").n,
    spam: one("SELECT COUNT(*) n FROM comments WHERE status='spam'").n,
    media: one("SELECT COUNT(*) n FROM media").n,
    views: one("SELECT COALESCE(SUM(views), 0) n FROM post_views").n,
    lastBackup: one("SELECT MAX(created_at) t FROM audit_logs WHERE action='backup'").t || "",
  };
}

export function searchEntries() {
  const rows = db.prepare(
    "SELECT id, slug, title, summary, body, published_at, updated_at FROM posts WHERE status='published' AND published_at <= ? ORDER BY published_at DESC",
  ).all(now());
  return rows;
}
