import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import { config } from "./config.js";
import db, { now } from "./db.js";
import { isHttpUrl } from "./util.js";

const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif"]);
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);
export const VARIANT_WIDTHS = [320, 640, 960, 1280, 1600];

const storage = multer.diskStorage({
  destination: config.uploadDir,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomBytes(8).toString("hex")}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(String(file.mimetype))) {
      return cb(new Error("仅支持 JPG、PNG、GIF、WebP、AVIF 图片"));
    }
    cb(null, true);
  },
});

function countOccurrences(text, needle) {
  const haystack = String(text || "");
  const target = String(needle || "");
  if (!haystack || !target) return 0;
  let count = 0;
  let start = 0;
  while (true) {
    const index = haystack.indexOf(target, start);
    if (index === -1) break;
    count += 1;
    start = index + target.length;
  }
  return count;
}

function stemFor(filename) {
  const ext = path.extname(filename);
  return ext ? filename.slice(0, -ext.length) : filename;
}

export function variantName(filename, width) {
  return `${stemFor(filename)}-w${width}.webp`;
}

function variantPath(filename, width) {
  return path.join(config.uploadDir, variantName(filename, width));
}

function variantUrl(filename, width) {
  return `${config.mediaUrl}/${variantName(filename, width)}`;
}

export function mediaVariants(filename) {
  const list = [];
  for (const width of VARIANT_WIDTHS) {
    if (fs.existsSync(variantPath(filename, width))) {
      list.push({ width, url: variantUrl(filename, width), path: variantPath(filename, width) });
    }
  }
  return list;
}

// 为原图生成缺失的 WebP 缩略图；GIF 保留动画原样，不生成静态缩略图
export async function generateImageVariants(filename, width, { isGif = false } = {}) {
  const made = [];
  if (isGif || !width) return made;
  const source = path.join(config.uploadDir, filename);
  if (!fs.existsSync(source)) return made;
  for (const target of VARIANT_WIDTHS.filter((w) => w < width)) {
    const dest = variantPath(filename, target);
    if (fs.existsSync(dest)) continue;
    await sharp(source)
      .rotate()
      .resize({ width: target, withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toFile(dest);
    made.push(dest);
  }
  return made;
}

export function mediaThumbUrl(filename) {
  const candidates = mediaVariants(filename);
  if (!candidates.length) return "";
  const preferred = candidates.find((item) => item.width >= 320) || candidates[candidates.length - 1];
  return preferred.url;
}

// 为模板与 Markdown 渲染提供本地图片的 srcset / 宽高信息；外部图片原样返回
export function responsiveInfo(url) {
  const src = String(url || "");
  const clean = src.split(/[?#]/)[0];
  const prefix = `${config.mediaUrl}/`;
  if (!clean.startsWith(prefix)) return { src, srcset: "", width: 0, height: 0, variants: [] };
  const filename = clean.slice(prefix.length);
  if (!filename || filename.includes("/") || filename.includes("\\")) {
    return { src, srcset: "", width: 0, height: 0, variants: [] };
  }
  const row = db.prepare("SELECT filename, width, height FROM media WHERE filename = ?").get(filename);
  if (!row) return { src, srcset: "", width: 0, height: 0, variants: [] };
  const variants = mediaVariants(filename);
  if (!variants.length) return { src, srcset: "", width: row.width || 0, height: row.height || 0, variants };
  const parts = variants.map((item) => `${item.url} ${item.width}w`);
  if (row.width && !variants.some((item) => item.width >= row.width)) parts.push(`${src} ${row.width}w`);
  return {
    src,
    srcset: parts.join(", "),
    width: row.width || 0,
    height: row.height || 0,
    variants,
  };
}

export function listMedia() {
  const rows = db.prepare("SELECT * FROM media ORDER BY created_at DESC, id DESC").all();
  const posts = db.prepare(
    `SELECT p.id, p.title, p.slug, p.status, p.archive_id, p.category_id, p.cover, p.body,
            c.name AS category_name, c.slug AS category_slug
     FROM posts p LEFT JOIN categories c ON c.id = p.category_id
     ORDER BY p.published_at DESC, p.id DESC`,
  ).all();
  const pages = db.prepare("SELECT id, slug, title, body FROM pages ORDER BY id").all();
  return rows.map((row) => {
    const postRefs = [];
    for (const post of posts) {
      const count = countOccurrences(post.cover, row.filename) + countOccurrences(post.body, row.filename);
      if (!count) continue;
      postRefs.push({
        id: post.id,
        title: post.title,
        slug: post.slug,
        status: post.status,
        archive_id: post.archive_id,
        category_id: post.category_id,
        category_name: post.category_name || "",
        category_slug: post.category_slug || "",
        count,
      });
    }
    const pageRefs = [];
    for (const page of pages) {
      const count = countOccurrences(page.body, row.filename);
      if (!count) continue;
      pageRefs.push({ id: page.id, slug: page.slug, title: page.title, count });
    }
    const articles = [];
    const seenArticles = new Set();
    for (const post of postRefs) {
      if (seenArticles.has(post.id)) continue;
      seenArticles.add(post.id);
      articles.push({
        id: post.id,
        title: post.title,
        slug: post.slug,
        archive_id: post.archive_id,
        status: post.status,
      });
    }
    return {
      ...row,
      url: `${config.mediaUrl}/${row.filename}`,
      thumb: mediaThumbUrl(row.filename) || `${config.mediaUrl}/${row.filename}`,
      exists: fs.existsSync(path.join(config.uploadDir, row.filename)),
      articles,
      usages: { posts: postRefs, pages: pageRefs },
      used: postRefs.length > 0 || pageRefs.length > 0,
    };
  });
}

export function groupMediaByArticle(items = listMedia()) {
  const groups = [];
  const posts = db.prepare(
    `SELECT id, title, slug, archive_id, status FROM posts
     ORDER BY CASE WHEN archive_id IS NULL OR archive_id = '' THEN 1 ELSE 0 END, archive_id COLLATE NOCASE, id`,
  ).all();
  for (const post of posts) {
    const media = items.filter((item) => item.usages.posts.some((ref) => ref.id === post.id));
    if (!media.length) continue;
    const label = [post.archive_id, post.title].filter(Boolean).join(" · ");
    groups.push({ key: `post-${post.id}`, name: label || `文章 #${post.id}`, kind: "post", post, media });
  }
  const pages = items.filter((item) => item.usages.pages.length > 0);
  if (pages.length) {
    groups.push({ key: "pages", name: "页面", kind: "page", media: pages });
  }
  const unused = items.filter((item) => !item.usages.posts.length && !item.usages.pages.length);
  if (unused.length) {
    groups.push({ key: "unused", name: "未使用", kind: "unused", media: unused });
  }
  return groups;
}

export function groupMediaByCategory(items = listMedia()) {
  return groupMediaByArticle(items);
}

function removeFiles(files) {
  for (const file of files) {
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
  }
}

export async function registerMedia(file, alt = "") {
  let width = 0;
  let height = 0;
  let format = "";
  const made = [];
  try {
    const meta = await sharp(file.path, { failOn: "error" }).metadata();
    if (!meta.width || !meta.height) throw new Error("empty");
    const swap = Number(meta.orientation || 1) >= 5;
    width = swap ? meta.height : meta.width;
    height = swap ? meta.width : meta.height;
    format = meta.format || "";
    const isGif = format === "gif" || file.mimetype === "image/gif";
    for (const target of VARIANT_WIDTHS.filter((w) => w < width)) made.push(variantPath(file.filename, target));
    await generateImageVariants(file.filename, width, { isGif });
  } catch (err) {
    removeFiles([file.path, ...made]);
    const reason = err && err.message === "empty" ? "图片内容为空" : "无法识别的图片内容";
    throw new Error(`图片校验失败：${reason}`);
  }
  try {
    const info = db.prepare(
      `INSERT INTO media (filename, original_name, mime, size, width, height, alt, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(file.filename, path.basename(file.originalname).slice(0, 200), file.mimetype, file.size,
      width, height, String(alt || "").slice(0, 300), now());
    return db.prepare("SELECT * FROM media WHERE id=?").get(Number(info.lastInsertRowid));
  } catch (err) {
    removeFiles([file.path, ...made]);
    throw err;
  }
}

export function deleteMedia(id) {
  const row = db.prepare("SELECT * FROM media WHERE id=?").get(id);
  if (!row) return { ok: false, reason: "文件不存在" };
  const refs = mediaReferences(row.filename);
  if (refs.length) return { ok: false, reason: "图片正在被文章引用", refs };
  const files = [path.join(config.uploadDir, row.filename), ...mediaVariants(row.filename).map((item) => item.path)];
  removeFiles(files);
  db.prepare("DELETE FROM media WHERE id=?").run(id);
  return { ok: true };
}

export function mediaReferences(filename) {
  const needle = `%${filename}%`;
  return db.prepare(
    `SELECT id, title FROM posts WHERE body LIKE ? OR cover LIKE ?
     UNION SELECT id, title FROM pages WHERE body LIKE ?`,
  ).all(needle, needle, needle);
}

export function updateMedia(id, { alt }) {
  db.prepare("UPDATE media SET alt=? WHERE id=?").run(String(alt || "").slice(0, 300), id);
  return db.prepare("SELECT * FROM media WHERE id=?").get(id);
}

export function validateExternalUrl(value) {
  return isHttpUrl(value);
}
