import express from "express";
import db, { audit, now } from "../db.js";
import { renderMarkdown } from "../markdown.js";
import {
  archiveYears, categoriesWithCounts, commentsForPost, countComments, featuredPost, getPage,
  getPublishedBySlug, groupedLinks, listPublished, neighbors, tagsWithCounts,
} from "../content.js";
import { allSettings } from "../settings.js";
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

function renderHome(req, res, page = 1) {
  const perPage = 6;
  const featured = featuredPost();
  const result = listPublished({ page, perPage, q: req.query.q || "" });
  let posts = result.posts;
  if (featured && page === 1) posts = posts.filter((p) => p.id !== featured.id);
  res.render("home", {
    title: allSettings().title,
    description: allSettings().description,
    featured,
    posts,
    page,
    pages: result.pages,
    total: result.total,
    pager: pager("/", page, result.pages),
    searchQuery: req.query.q || "",
  });
}

router.get("/", (req, res) => renderHome(req, res, 1));
router.get("/page/:page(\\d+)/", (req, res, next) => {
  const page = Number(req.params.page);
  if (!Number.isInteger(page) || page < 1) return next();
  renderHome(req, res, page);
});
router.get("/page/:page", (req, res) => res.redirect(301, `/page/${Number(req.params.page) || 1}/`));

router.get("/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/:slug/", (req, res, next) => {
  const post = getPublishedBySlug(req.params.slug);
  if (!post) return next();
  const parts = dateParts(post.published_at);
  const actual = [parts.year, parts.month, parts.day];
  const expected = [req.params.year, req.params.month, req.params.day];
  if (expected.join("-") !== actual.join("-")) {
    return res.redirect(301, `/${actual.join("/")}/${post.slug}/`);
  }
  const rendered = renderMarkdown(post.body);
  const { prev, next: nextPost } = neighbors(post);
  const showToc = rendered.toc.filter((t) => t.level <= 3).length >= 3;
  res.render("post", {
    title: post.title,
    description: post.summary,
    post,
    rendered,
    showToc,
    prev,
    nextPost,
    comments: post.allow_comments ? commentsForPost(post.id) : [],
    commentCount: countComments(post.id),
    commentError: "",
    commentValues: {},
    preview: false,
  });
});

router.get("/categories/:name/", (req, res, next) => {
  const category = categoriesWithCounts().find((c) => c.slug === req.params.name);
  if (!category) return next();
  const result = listPublished({ page: 1, perPage: 100, category: category.slug });
  res.render("term", {
    title: `${category.name} · ${allSettings().title}`,
    description: `${category.name}栏目下的全部文章`,
    termType: "CATEGORY · 栏目",
    termName: category.name,
    posts: result.posts,
    total: result.total,
  });
});

router.get("/tags/:name/", (req, res, next) => {
  const tag = tagsWithCounts().find((t) => t.slug === req.params.name);
  if (!tag) return next();
  const result = listPublished({ page: 1, perPage: 100, tag: tag.slug });
  res.render("term", {
    title: `#${tag.name} · ${allSettings().title}`,
    description: `${tag.name}标签下的全部文章`,
    termType: "TAG · 标签",
    termName: `#${tag.name}`,
    posts: result.posts,
    total: result.total,
  });
});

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
      rendered: renderMarkdown(page.body),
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
  const row = db.prepare("SELECT * FROM posts WHERE id=? AND status='published'").get(postId);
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.mail)) errors.push("请填写有效邮箱。");
  if (values.body.length < 2) errors.push("评论内容太短。");
  if (values.body.length > 2000) errors.push("评论内容不能超过 2000 字。");

  let parent = null;
  if (req.body.parent_id) {
    parent = db.prepare("SELECT * FROM comments WHERE id=? AND post_id=? AND status='published'").get(Number(req.body.parent_id), postId);
    if (!parent) errors.push("回复的评论不存在。");
  }

  if (errors.length) {
    const post = { ...row, href: postUrl(row), tags: [] };
    const rendered = renderMarkdown(row.body);
    const { prev, next: nextPost } = neighbors(post);
    return res.status(400).render("post", {
      title: row.title, description: row.summary, post, rendered,
      showToc: rendered.toc.length >= 3, prev, nextPost,
      comments: commentsForPost(row.id), commentCount: countComments(row.id),
      commentError: errors.join(" "), commentValues: values, preview: false,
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
  res.redirect(303, `${postUrl(row)}#comment-${info.lastInsertRowid}`);
});

export default router;
