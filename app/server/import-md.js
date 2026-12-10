import path from "node:path";
import matter from "gray-matter";
import { dateParts, parseDate, splitList, excerptFrom } from "./util.js";

const KNOWN = new Set([
  "title", "date", "updated", "description", "summary", "categories", "category", "tags", "tag",
  "top", "featured", "draft", "published", "cover", "slug", "comments", "archive_id", "layout",
  "type", "permalink",
]);

// Windows-1252 中 0x80-0x9F 与 Latin-1 不同的字符
const CP1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a],
  [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92],
  [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c],
  [0x017e, 0x9e], [0x0178, 0x9f],
]);

const MOJIBAKE = /[ÃÂåæçèéäöüñŸœ€]/;

export function repairMojibake(value) {
  const s = String(value || "");
  if (!s || !MOJIBAKE.test(s) || /[\u3400-\u9fff]/.test(s)) return s;
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xff) bytes.push(cp);
    else if (CP1252.has(cp)) bytes.push(CP1252.get(cp));
    else return s;
  }
  const decoded = Buffer.from(bytes).toString("utf8");
  if (decoded.includes("\uFFFD")) return s;
  return /[\u3400-\u9fff]/.test(decoded) ? decoded : s;
}

function decodeBuffer(buffer) {
  const utf8 = buffer.toString("utf8");
  if (!utf8.includes("\uFFFD")) return { text: utf8, encoding: "utf-8" };
  try {
    const gbk = new TextDecoder("gbk").decode(buffer);
    if (!gbk.includes("\uFFFD")) return { text: gbk, encoding: "gbk" };
  } catch { /* 不支持 GBK 时退回 UTF-8 */ }
  return { text: utf8, encoding: "utf-8" };
}

function firstHeading(body) {
  let inFence = false;
  for (const line of String(body).split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = line.match(/^\s*#\s+(.+?)\s*#*\s*$/);
    if (m) return m[1].replace(/[*_`~]/g, "").trim();
  }
  return "";
}

function asciiSlug(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fallbackSlug(date) {
  const { year, month, day } = dateParts(date.toISOString());
  return `post-${year}${month}${day}-${Math.random().toString(16).slice(2, 6)}`;
}

export function parseMarkdownFile(buffer, filename = "post.md") {
  const ext = path.extname(filename).toLowerCase();
  if (![".md", ".markdown"].includes(ext)) throw new Error("仅支持 .md 或 .markdown 文件。");
  const { text, encoding } = decodeBuffer(buffer);
  if (!text.trim()) throw new Error("文件内容为空。");

  let parsed;
  try {
    parsed = matter(text);
  } catch (err) {
    throw new Error(`Front Matter 解析失败：${err.message}`);
  }
  const data = parsed.data || {};
  const rawBase = path.basename(filename, ext);
  const base = repairMojibake(rawBase);
  const body = parsed.content.replace(/^\s*\n/, "");
  const date = parseDate(data.date || data.updated || new Date());
  const warnings = [];

  if (encoding !== "utf-8") warnings.push(`文件不是 UTF-8，已按 ${encoding.toUpperCase()} 解码。`);
  if (rawBase !== base) warnings.push(`文件名编码异常，已修复为“${base}”。`);

  let title = data.title ? repairMojibake(String(data.title).trim()) : "";
  let titleSource = title ? "frontmatter" : "";
  if (!title) {
    title = firstHeading(body);
    titleSource = title ? "heading" : "";
  }
  if (!title) {
    title = base;
    titleSource = "filename";
  }

  const categories = splitList(data.categories ?? data.category);
  const tags = splitList(data.tags ?? data.tag);
  const summary = String(data.description || data.summary || excerptFrom(body, 160)).trim();

  const fmSlug = String(data.slug || "").trim().toLowerCase();
  let slug = "";
  if (fmSlug && /^[a-z0-9][a-z0-9-]*$/.test(fmSlug)) {
    slug = fmSlug;
  } else if (/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(rawBase) && !MOJIBAKE.test(rawBase)) {
    slug = rawBase.toLowerCase().replace(/_/g, "-");
  } else {
    slug = asciiSlug(title) || fallbackSlug(date);
    if (/^post-\d+$/.test(slug)) slug = fallbackSlug(date);
  }

  const extra = {};
  const unknownKeys = [];
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN.has(key)) {
      extra[key] = value;
      unknownKeys.push(key);
    }
  }

  const relativeImages = [...body.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)]
    .map((m) => m[1])
    .filter((src) => !/^(https?:)?\/\//i.test(src) && !src.startsWith("/"));

  if (!Object.keys(data).length) warnings.push("未检测到 Front Matter，已根据正文或文件名生成初始信息。");
  if (titleSource === "heading") warnings.push("标题取自正文第一个 H1，可在保存前修改。");
  if (titleSource === "filename") warnings.push("标题取自文件名，建议检查并修改。");
  if (unknownKeys.length) warnings.push(`保留了 ${unknownKeys.length} 个扩展字段：${unknownKeys.join("、")}`);
  if (relativeImages.length) warnings.push(`有 ${relativeImages.length} 张相对路径图片，需要在编辑器中处理。`);

  return {
    title,
    slug,
    date: date.toISOString(),
    dateInput: date.toISOString().slice(0, 10),
    categories,
    tags,
    summary,
    body,
    status: "draft",
    featured: Boolean(data.top ?? data.featured),
    allow_comments: data.comments !== false,
    cover: data.cover ? String(data.cover) : "",
    archive_id: data.archive_id ? String(data.archive_id) : "",
    extra,
    unknownKeys,
    relativeImages,
    warnings,
    originalName: filename,
  };
}

export function serializePost(post) {
  const data = {
    title: post.title,
    date: String(post.published_at || post.created_at || new Date().toISOString()).slice(0, 19).replace("T", " "),
    ...(post.category_name ? { categories: [post.category_name] } : {}),
    ...(post.tags?.length ? { tags: post.tags.map((t) => t.name) } : {}),
    ...(post.summary ? { description: post.summary } : {}),
    ...(post.featured ? { top: true } : {}),
    ...(post.cover ? { cover: post.cover } : {}),
    ...(post.archive_id ? { archive_id: post.archive_id } : {}),
    ...(post.extra && Object.keys(post.extra).length ? post.extra : {}),
  };
  const yaml = Object.entries(data).map(([key, value]) => {
    if (Array.isArray(value)) return `${key}:\n${value.map((v) => `  - ${JSON.stringify(v)}`).join("\n")}`;
    if (value && typeof value === "object") return `${key}: ${JSON.stringify(value)}`;
    if (typeof value === "string" && /[:#\n]/.test(value)) return `${key}: ${JSON.stringify(value)}`;
    return `${key}: ${value}`;
  }).join("\n");
  return `---\n${yaml}\n---\n\n${post.body || ""}`.trimEnd() + "\n";
}
