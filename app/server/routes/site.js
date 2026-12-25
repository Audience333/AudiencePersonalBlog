import express from "express";
import db, { audit, now } from "../db.js";
import { renderMarkdown } from "../markdown.js";
import {
  archiveYears, categoriesWithCounts, commentsForPost, countComments, decoratePosts, featuredPost, getPage,
  getPostById, getPublishedBySlug, groupedLinks, listPublished, neighbors, randomPublished, relatedPosts,
  tagsWithCounts,
} from "../content.js";
import { allSettings } from "../settings.js";
import { loadRemoteAvatar } from "../avatar.js";
import { notifyNewComment } from "../notify.js";
import { recordPostView, recordSiteView } from "../stats.js";
import { getWeather } from "../weather.js";
import { dateParts, ipHash } from "../util.js";
import { atomXml, robotsTxt, rssXml, searchXml, sitemapXml } from "../feeds.js";

const router = express.Router();
const commentHits = new Map();
const MAX_COMMENTS = 5;
const COMMENT_WINDOW = 10 * 60 * 1000;

function allowedToComment(req) {
  const key = ipHash(req);
  const list = (commentHits.get(key) || []).filter((t) => Date.now() - t < COMMENT_WINDOW);
  commentHits.set(key, list);
  return list.length < MAX_COMMENTS;
}

function recordComment(req) {
  const key = ipHash(req);
  const list = commentHits.get(key) || [];
  list.push(Date.now());
  commentHits.set(key, list);
  if (commentHits.size > 5000) commentHits.clear();
}

function pager(basePath, page, pages) {
  const items = [];
  const make = (p, label, current = false) => ({ href: p === 1 ? basePath : `${basePath}page/${p}/`, label, current });
  if (pages <= 7) {
    for (let p = 1; p <= pages; p++) items.push(make(p, String(p), p === page));
  } else {
    items.push(make(1, "1", page === 1));
    if (page > 3) items.push({ gap: true });
    for (let p = Math.max(2, page - 1); p <= Math.min(pages - 1, page + 1); p++) items.push(make(p, String(p), p === page));
    if (page < pages - 2) items.push({ gap: true });
    items.push(make(pages, String(pages), page === pages));
  }
  return items;
}

// 页面浏览统计：只统计公开 HTML 页面，跳过资源、接口、后台与错误页
router.use((req, res, next) => {
  if (req.method !== "GET") return next();
  res.on("finish", () => {
    if (res.statusCode !== 200) return;
    if (!String(res.getHeader("Content-Type") || "").includes("text/html")) return;
    const theme = res.locals.theme;
    if (theme && !theme.stats.enabled) return;
    try { recordSiteView(req); } catch (err) { console.error("[stats]", err.message); }
  });
  next();
});

function renderHome(req, res, page = 1) {
  const theme = res.locals.theme;
  const cfg = theme.home;
  const perPage = cfg.per_page;
  const query = String(req.query.q || "").trim();
  const isSearch = !!query;
  const featured = featuredPost();
  const result = listPublished({ page, perPage, q: query });
  let posts = result.posts;
  let lead = null;
  let leadIsFeatured = false;
  if (!isSearch && page === 1) {
    if (cfg.lead_mode === "auto" && featured) {
      lead = featured;
      leadIsFeatured = true;
      posts = posts.filter((p) => p.id !== featured.id);
    } else if (cfg.lead_mode === "featured" && featured) {
      lead = featured;
      leadIsFeatured = true;
      posts = posts.filter((p) => p.id !== featured.id);
    } else if (cfg.lead_mode === "auto" && posts.length) {
      // 未手动设置精选时：最新一篇自动作为头条卡片，不显示“精选”标签
      lead = posts[0];
      posts = posts.slice(1);
    }
  }
  res.render("home", {
    title: allSettings().title,
    description: allSettings().description,
    lead,
    leadIsFeatured,
    posts,
    page,
    pages: result.pages,
    total: result.total,
    pager: pager("/", page, result.pages),
    searchQuery: query,
  });
}

function renderPost(req, res, post, extra = {}) {
  const cfg = res.locals.theme.post;
  const rendered = extra.rendered || renderMarkdown(post.body, { title: post.title, codeCopy: cfg.code_copy });
  const { prev, next: nextPost } = neighbors(post);
  const showToc = cfg.toc_min_headings > 0 && rendered.toc.filter((t) => t.level <= 3).length >= cfg.toc_min_headings;
  const commentsOn = post.allow_comments && allSettings().comments_enabled === "1";
  const status = extra.status || 200;
  res.status(status).render("post", {
    title: `${post.title} · ${allSettings().title}`,
    description: post.summary,
    post,
    rendered,
    showToc,
    prev,
    nextPost,
    related: cfg.related_count > 0 ? relatedPosts(post, cfg.related_count) : [],
    comments: commentsOn ? commentsForPost(post.id) : [],
    commentCount: countComments(post.id),
    commentError: extra.commentError || "",
    commentValues: extra.commentValues || {},
    preview: false,
  });
}

router.get("/", (req, res) => renderHome(req, res, 1));
router.get("/page/:page(\\d+)/", (req, res, next) => {
  const page = Number(req.params.page);
  if (!Number.isInteger(page) || page < 1) return next();
  renderHome(req, res, page);
});
router.get("/page/:page", (req, res) => res.redirect(301, `/page/${Number(req.params.page) || 1}/`));

router.get("/random", (req, res, next) => {
  const post = randomPublished();
  if (!post) return next();
  res.redirect(302, post.href);
});
router.get("/random/", (req, res, next) => {
  const post = randomPublished();
  if (!post) return next();
  res.redirect(302, post.href);
});

router.get("/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/:slug/", (req, res, next) => {
  const post = getPublishedBySlug(req.params.slug);
  if (!post) return next();
  const parts = dateParts(post.published_at);
  const actual = [parts.year, parts.month, parts.day];
  const expected = [req.params.year, req.params.month, req.params.day];
  if (expected.join("-") !== actual.join("-")) {
    return res.redirect(301, `/${actual.join("/")}/${post.slug}/`);
  }
  if (res.locals.theme.stats.enabled) {
    recordPostView(post.id);
    post.views = (post.views || 0) + 1;
  }
  renderPost(req, res, post);
});

function renderTerm(res, { kind, slug, page }) {
  const isCategory = kind === "category";
  const term = isCategory
    ? categoriesWithCounts().find((c) => c.slug === slug)
    : tagsWithCounts().find((t) => t.slug === slug);
  if (!term) return null;
  const perPage = 10;
  const result = listPublished({ page, perPage, [kind]: term.slug });
  if (page > 1 && !result.posts.length) return null;
  const basePath = isCategory
    ? `/categories/${encodeURIComponent(term.slug)}/`
    : `/tags/${encodeURIComponent(term.slug)}/`;
  const name = isCategory ? term.name : `#${term.name}`;
  res.render("term", {
    title: `${isCategory ? term.name : `#${term.name}`} · ${allSettings().title}`,
    description: isCategory ? `${term.name}栏目下的全部文章` : `${term.name}标签下的全部文章`,
    termType: isCategory ? "CATEGORY · 栏目" : "TAG · 标签",
    termName: name,
    posts: result.posts,
    total: result.total,
    page,
    pages: result.pages,
    pager: pager(basePath, page, result.pages),
  });
  return true;
}

for (const [kind, base] of [["category", "categories"], ["tag", "tags"]]) {
  router.get(`/${base}/:name/`, (req, res, next) => {
    if (!renderTerm(res, { kind, slug: req.params.name, page: 1 })) return next();
  });
  router.get(`/${base}/:name/page/:page(\\d+)/`, (req, res, next) => {
    const page = Number(req.params.page);
    if (!Number.isInteger(page) || page < 1) return next();
    if (!renderTerm(res, { kind, slug: req.params.name, page })) return next();
  });
}

router.get("/archives/", (req, res) => {
  const months = archiveYears();
  const result = listPublished({ page: 1, perPage: 10000 });
  res.render("archive", {
    title: `归档 · ${allSettings().title}`, months, posts: result.posts, total: result.total,
    yearFilter: "", monthFilter: "",
  });
});

router.get("/archives/:year(\\d{4})/", (req, res) => {
  const result = listPublished({ page: 1, perPage: 10000, year: req.params.year });
  const months = archiveYears().filter((m) => m.year === req.params.year);
  res.render("archive", {
    title: `${req.params.year} 年归档 · ${allSettings().title}`,
    months, posts: result.posts, total: result.total,
    yearFilter: req.params.year, monthFilter: "",
  });
});

router.get("/archives/:year(\\d{4})/:month(\\d{2})/", (req, res) => {
  const result = listPublished({ page: 1, perPage: 10000, year: req.params.year, month: req.params.month });
  const months = archiveYears();
  res.render("archive", {
    title: `${req.params.year} 年 ${req.params.month} 月归档 · ${allSettings().title}`,
    months, posts: result.posts, total: result.total,
    yearFilter: req.params.year, monthFilter: req.params.month,
  });
});

for (const slug of ["about", "resource", "link"]) {
  router.get(`/${slug}/`, (req, res, next) => {
    const page = getPage(slug);
    if (!page) return next();
    res.render("page", {
      title: `${page.title} · ${allSettings().title}`,
      description: page.summary || allSettings().description,
      page,
      rendered: renderMarkdown(page.body, { relMe: slug === "about" }),
      linkGroups: slug === "link" ? groupedLinks() : [],
      showComments: false,
    });
  });
}

router.get("/search.xml", (_req, res) => res.type("application/xml").send(searchXml()));
router.get("/atom.xml", (_req, res) => res.type("application/atom+xml").send(atomXml()));
router.get("/rss2.xml", (_req, res) => res.type("application/rss+xml").send(rssXml()));
router.get("/sitemap.xml", (_req, res) => res.type("application/xml").send(sitemapXml()));
router.get("/robots.txt", (_req, res) => res.type("text/plain").send(robotsTxt()));

// 友链头像代理：服务端读取远程头像，绕过防盗链/混合内容限制，并缓存结果
router.get("/img/avatar/:id(\\d+)", async (req, res) => {
  const link = db.prepare("SELECT id, url, avatar FROM links WHERE id=?").get(Number(req.params.id));
  if (!link || !String(link.avatar || "").trim()) {
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(404).end();
  }
  const image = await loadRemoteAvatar(link);
  if (!image) {
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(404).end();
  }
  res.setHeader("Content-Type", image.type);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(image.body);
});

router.get("/api/weather", async (_req, res) => {
  try {
    const data = await getWeather();
    res.setHeader("Cache-Control", "public, max-age=600");
    res.json({ ok: true, ...data });
  } catch (err) {
    console.error("[weather]", err.message);
    res.status(503).json({ ok: false, error: "天气暂不可用" });
  }
});

router.get("/healthz", (_req, res) => {
  const row = db.prepare("SELECT 1 AS ok").get();
  res.json({ ok: row.ok === 1, time: now() });
});

function postUrl(post) {
  const { year, month, day } = dateParts(post.published_at);
  return `/${year}/${month}/${day}/${post.slug}/`;
}

router.post("/comments", (req, res, next) => {
  const postId = Number(req.body.post_id);
  const row = db.prepare("SELECT * FROM posts WHERE id=? AND status='published' AND published_at <= ?").get(postId, now());
  if (!row) return next();
  if (!allowedToComment(req)) {
    return res.status(429).render("error", { title: "评论过于频繁", status: 429, message: "请稍后再试。" });
  }
  const values = {
    nick: String(req.body.nick || "").trim().slice(0, 40),
    mail: String(req.body.mail || "").trim().slice(0, 120),
    body: String(req.body.body || "").trim(),
  };
  const errors = [];
  if (String(req.body.website || "")) errors.push("提交被拒绝。");
  if (!values.nick) errors.push("请填写昵称。");
  if (values.mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.mail)) errors.push("邮箱格式不正确，或留空。");
  if (values.body.length < 2) errors.push("评论内容太短。");
  if (values.body.length > 2000) errors.push("评论内容不能超过 2000 字。");

  let parent = null;
  if (req.body.parent_id) {
    parent = db.prepare("SELECT * FROM comments WHERE id=? AND post_id=? AND status='published'").get(Number(req.body.parent_id), postId);
    if (!parent) errors.push("回复的评论不存在。");
  }

  if (errors.length) {
    const post = getPostById(row.id);
    return renderPost(req, res, post, {
      status: 400,
      commentError: errors.join(" "),
      commentValues: values,
    });
  }

  const t = now();
  const info = db.prepare(
    `INSERT INTO comments (post_id, parent_id, root_id, nick, mail, body, status, created_at, ip_hash, user_agent)
     VALUES (?,?,?,?,?,?,'published',?,?,?)`,
  ).run(postId, parent ? parent.id : null, parent ? (parent.root_id || parent.id) : null,
    values.nick, values.mail, values.body, t, ipHash(req), String(req.get("user-agent") || "").slice(0, 200));
  recordComment(req);
  audit("comment_created", { targetType: "post", targetId: postId, detail: `comment:${info.lastInsertRowid}`, ipHash: ipHash(req) });
  notifyNewComment({ nick: values.nick, body: values.body }, row);
  res.redirect(303, `${postUrl(row)}#comment-${info.lastInsertRowid}`);
});

export default router;
