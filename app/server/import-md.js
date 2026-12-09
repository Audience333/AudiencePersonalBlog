import path from "node:path";
import matter from "gray-matter";
import { parseDate, slugifyTitle, splitList, excerptFrom } from "./util.js";

const KNOWN = new Set([
  "title", "date", "updated", "description", "summary", "categories", "category", "tags", "tag",
  "top", "featured", "draft", "published", "cover", "slug", "comments", "archive_id", "layout",
  "type", "permalink",
]);

export function parseMarkdownFile(buffer, filename = "post.md") {
  let text = buffer.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text.trim()) throw new Error("文件内容为空。");
  const ext = path.extname(filename).toLowerCase();
  if (![".md", ".markdown"].includes(ext)) throw new Error("仅支持 .md 或 .markdown 文件。");

  let parsed;
  try {
    parsed = matter(text);
  } catch (err) {
    throw new Error(`Front Matter 解析失败：${err.message}`);
  }
  const data = parsed.data || {};
  const base = path.basename(filename, ext);
  const title = String(data.title || base).trim() || base;
  const date = parseDate(data.date || data.updated || new Date());
  const categories = data.categories ?? data.category;
  const tags = data.tags ?? data.tag;
  const summary = String(data.description || data.summary || excerptFrom(parsed.content, 160)).trim();
  const slug = String(data.slug || "").trim() || (base.match(/^[a-zA-Z0-9_-]+$/) ? base.toLowerCase() : slugifyTitle(title));
  const extra = {};
  const unknownKeys = [];
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN.has(key)) {
      extra[key] = value;
      unknownKeys.push(key);
    }
  }
  const body = parsed.content.replace(/^\s*\n/, "");
  const relativeImages = [...body.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)]
    .map((m) => m[1])
    .filter((src) => !/^(https?:)?\/\//i.test(src) && !src.startsWith("/"));

  const warnings = [];
  if (!Object.keys(data).length) warnings.push("未检测到 Front Matter，已根据文件名生成初始信息。");
  if (unknownKeys.length) warnings.push(`保留了 ${unknownKeys.length} 个扩展字段：${unknownKeys.join("、")}`);
  if (relativeImages.length) warnings.push(`有 ${relativeImages.length} 张相对路径图片，需要在编辑器中处理。`);

  return {
    title,
    slug,
    date: date.toISOString(),
    dateInput: date.toISOString().slice(0, 10),
    categories: splitList(categories),
    tags: splitList(tags),
    summary,
    body,
    status: data.draft === true || data.published === false ? "draft" : "draft",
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
