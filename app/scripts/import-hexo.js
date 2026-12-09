import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import YAML from "yaml";
import Database from "better-sqlite3";
import { config } from "../server/config.js";
import db, { now } from "../server/db.js";
import { ensureCategory, ensureTags, savePage, setPostTags } from "../server/content.js";
import { excerptFrom, parseDate, slugify, splitList } from "../server/util.js";
import { setSetting, invalidateSettings, allSettings } from "../server/settings.js";

const args = new Set(process.argv.slice(2));
const FORCE = args.has("--force");
const WITH_COMMENTS = args.has("--comments");
const SRC = path.resolve(process.env.HEXO_SOURCE || path.join(config.siteDir, "source"));
const HEXO = path.resolve(SRC, "..");

const report = { posts: 0, skipped: 0, pages: 0, contacts: 0, links: 0, comments: 0, warnings: [] };

function readYaml(file) {
  if (!fs.existsSync(file)) return {};
  try { return YAML.parse(fs.readFileSync(file, "utf8")) || {}; } catch (err) {
    report.warnings.push(`${path.basename(file)} 解析失败：${err.message}`);
    return {};
  }
}

function seedSettings() {
  const site = readYaml(path.join(HEXO, "_config.yml"));
  const theme = readYaml(path.join(HEXO, "_config.butterfly.yml"));
  const current = allSettings();
  const map = {
    title: site.title,
    subtitle: site.subtitle,
    description: site.description,
    author: site.author,
    avatar: theme.avatar?.img,
    icp: theme.footer?.icp,
  };
  for (const [key, value] of Object.entries(map)) {
    if (value && (FORCE || current[key] === undefined || current[key] === "")) {
      setSetting(key, String(value).trim());
    }
  }
  invalidateSettings();
}

function archiveIdFrom(body, extra) {
  if (extra.archive_id) return String(extra.archive_id);
  const m = String(body).match(/编号[：:]\s*`?([A-Z]-\d{2,4})`?/);
  return m ? m[1] : null;
}

function importMarkdownDir(dir, status) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const slug = file.replace(/\.md$/, "");
    const existing = db.prepare("SELECT id FROM posts WHERE slug=?").get(slug);
    if (existing && !FORCE) { report.skipped++; continue; }
    try {
      const raw = fs.readFileSync(path.join(dir, file), "utf8");
      const parsed = matter(raw);
      const data = parsed.data || {};
      const title = String(data.title || slug).trim();
      const publishedAt = parseDate(data.date || data.updated || new Date()).toISOString();
      const category = ensureCategory(splitList(data.categories ?? data.category)[0] || "未分类");
      const tagIds = ensureTags(splitList(data.tags ?? data.tag));
      const summary = String(data.description || data.summary || excerptFrom(parsed.content, 180)).trim();
      const known = new Set(["title", "date", "updated", "description", "summary", "categories", "category", "tags", "tag", "top", "featured", "draft", "published", "cover", "slug", "comments", "archive_id", "layout", "type", "permalink"]);
      const extra = {};
      for (const [key, value] of Object.entries(data)) if (!known.has(key)) extra[key] = value;
      const body = parsed.content;
      const archiveId = archiveIdFrom(body, data);
      const t = now();
      if (existing) {
        db.prepare(
          `UPDATE posts SET title=?, summary=?, body=?, status=?, published_at=?, category_id=?, featured=?, allow_comments=?,
           archive_id=?, cover=?, extra=?, updated_at=?, revision=revision+1 WHERE id=?`,
        ).run(title, summary, body, status, publishedAt, category?.id || null,
          data.top || data.featured ? 1 : 0, data.comments === false ? 0 : 1,
          archiveId, data.cover || null, JSON.stringify(extra), t, existing.id);
        setPostTags(existing.id, tagIds);
      } else {
        const info = db.prepare(
          `INSERT INTO posts (slug,title,summary,body,status,published_at,created_at,updated_at,category_id,featured,allow_comments,archive_id,cover,extra,revision)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
        ).run(slug, title, summary, body, status, publishedAt, t, t, category?.id || null,
          data.top || data.featured ? 1 : 0, data.comments === false ? 0 : 1,
          archiveId, data.cover || null, JSON.stringify(extra));
        setPostTags(Number(info.lastInsertRowid), tagIds);
      }
      report.posts++;
    } catch (err) {
      report.warnings.push(`${file}: ${err.message}`);
    }
  }
}

function importPages() {
  for (const slug of ["about", "resource", "link"]) {
    const file = path.join(SRC, slug, "index.md");
    if (!fs.existsSync(file)) continue;
    if (db.prepare("SELECT id FROM pages WHERE slug=?").get(slug) && !FORCE) continue;
    const parsed = matter(fs.readFileSync(file, "utf8"));
    savePage(slug, {
      title: parsed.data.title || slug,
      summary: parsed.data.description || "",
      body: parsed.content,
    });
    report.pages++;
  }
}

function importContacts() {
  const file = path.join(SRC, "_data", "contact.yml");
  if (!fs.existsSync(file)) return;
  if (db.prepare("SELECT COUNT(*) n FROM contacts").get().n > 0 && !FORCE) return;
  const data = YAML.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data)) return;
  const stmt = db.prepare("INSERT INTO contacts (name, handle, url, icon, sort) VALUES (?,?,?,?,?)");
  data.forEach((c, i) => {
    stmt.run(String(c.name || ""), String(c.handle || ""), String(c.url || ""), ["github", "bilibili", "mail"].includes(c.icon) ? c.icon : "mail", i);
    report.contacts++;
  });
}

function importLinks() {
  const file = path.join(SRC, "_data", "link.yml");
  if (!fs.existsSync(file)) return;
  if (db.prepare("SELECT COUNT(*) n FROM links").get().n > 0 && !FORCE) return;
  const groups = YAML.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(groups)) return;
  if (FORCE) { db.exec("DELETE FROM links; DELETE FROM link_groups;"); }
  groups.forEach((g, gi) => {
    const info = db.prepare("INSERT INTO link_groups (name, description, sort) VALUES (?,?,?)")
      .run(String(g.class_name || "友情链接"), String(g.class_desc || ""), gi);
    (g.link_list || []).forEach((l, li) => {
      db.prepare("INSERT INTO links (group_id,name,url,avatar,description,sort) VALUES (?,?,?,?,?,?)")
        .run(Number(info.lastInsertRowid), String(l.name || ""), String(l.link || ""), String(l.avatar || ""), String(l.descr || ""), li);
      report.links++;
    });
  });
}

function importComments() {
  if (!WITH_COMMENTS) return;
  if (!config.walineDb || !fs.existsSync(config.walineDb)) {
    report.warnings.push("未配置或找不到 WALINE_DB，跳过评论迁移。");
    return;
  }
  const wdb = new Database(config.walineDb, { readonly: true });
  try {
    const cols = wdb.prepare("PRAGMA table_info(wl_Comment)").all().map((c) => c.name);
    if (!cols.length) { report.warnings.push("Waline 数据库中没有 wl_Comment 表。"); return; }
    const rows = wdb.prepare("SELECT * FROM wl_Comment ORDER BY id ASC").all();
    const posts = db.prepare("SELECT id, slug, published_at FROM posts").all();
    const findPost = (url) => {
      const u = String(url || "");
      for (const p of posts) {
        const y = p.published_at.slice(0, 4);
        const m = p.published_at.slice(5, 7);
        const d = p.published_at.slice(8, 10);
        if (u.includes(`/${y}/${m}/${d}/${p.slug}/`) || u.includes(`/${p.slug}/`)) return p;
      }
      return null;
    };
    const idMap = new Map();
    const insert = db.prepare(
      `INSERT INTO comments (post_id,parent_id,root_id,nick,mail,body,status,created_at,ip_hash,user_agent,legacy_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const row of rows) {
      if (db.prepare("SELECT id FROM comments WHERE legacy_id=?").get(`waline:${row.id}`)) continue;
      const post = findPost(row.url);
      if (!post) { report.warnings.push(`评论 #${row.id} 找不到对应文章：${row.url}`); continue; }
      const parentNew = row.pid ? idMap.get(Number(row.pid)) : null;
      const rootOld = row.rid || row.pid;
      const rootNew = rootOld ? idMap.get(Number(rootOld)) : null;
      let status = "published";
      const s = String(row.status || "").toLowerCase();
      if (s === "spam") status = "spam";
      else if (s === "trashed" || s === "deleted") status = "trashed";
      const info = insert.run(
        post.id,
        parentNew || null,
        rootNew || parentNew || null,
        String(row.nick || "访客").slice(0, 40),
        String(row.mail || "").slice(0, 120),
        String(row.comment || "").slice(0, 2000),
        status,
        row.insertedAt ? new Date(row.insertedAt).toISOString() : now(),
        null,
        String(row.ua || "").slice(0, 200),
        `waline:${row.id}`,
      );
      idMap.set(Number(row.id), Number(info.lastInsertRowid));
      report.comments++;
    }
  } finally {
    wdb.close();
  }
}

seedSettings();
importMarkdownDir(path.join(SRC, "_posts"), "published");
importMarkdownDir(path.join(SRC, "_drafts"), "draft");
importPages();
importContacts();
importLinks();
importComments();

console.log(JSON.stringify(report, null, 2));
console.log(`导入完成：${report.posts} 篇文章、${report.pages} 个页面、${report.links} 条友链、${report.contacts} 个联系方式、${report.comments} 条评论。`);
if (report.warnings.length) {
  console.log("\n警告：");
  for (const w of report.warnings) console.log("- " + w);
}
db.close();
