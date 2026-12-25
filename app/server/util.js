import crypto from "node:crypto";
import { hashValue } from "./config.js";

const TZ = "Asia/Shanghai";

export function slugify(input, fallback = "post") {
  const s = String(input || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  if (s) return s;
  return `${fallback}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
}

export function slugifyTitle(title) {
  return slugify(title, "post");
}

export function autoPostSlug(title, date = new Date()) {
  const ascii = String(title || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  if (ascii) return ascii;
  const { year, month, day } = dateParts(date.toISOString());
  return `post-${year}${month}${day}-${crypto.randomBytes(2).toString("hex")}`;
}

// 将 Hexo 常见日期（无时区）按北京时间解释
export function parseDate(value, fallback = new Date()) {
  if (!value) return fallback;
  if (value instanceof Date) return value;
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Date(`${raw}T00:00:00+08:00`);
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)) return new Date(`${raw.replace(" ", "T")}+08:00`);
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

export function toIso(value) {
  return parseDate(value).toISOString();
}

export function dateParts(iso) {
  const d = iso ? new Date(iso) : new Date();
  const fmt = new Intl.DateTimeFormat("zh-CN", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  return { year: parts.year, month: parts.month, day: parts.day };
}

export function formatDate(iso, style = "date") {
  if (!iso) return "";
  const d = new Date(iso);
  if (style === "datetime") {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(d);
  }
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d).replaceAll("/", "-");
}

export function datetimeLocalValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const s = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
  return s.replace(" ", "T");
}

export function postPath(post) {
  const { year, month, day } = dateParts(post.published_at || post.created_at);
  return `/${year}/${month}/${day}/${post.slug}/`;
}

export function formatArchiveId(post) {
  const value = String((post && (post.archive_id || post.archiveId)) || "").trim();
  if (value) return value;
  const id = post && post.id != null ? post.id : post;
  return `A-${String(id || 0).padStart(3, "0")}`;
}

export function maskEmail(mail) {
  const value = String(mail || "").trim();
  if (!value) return "未提供";
  const at = value.lastIndexOf("@");
  if (at <= 0) return `${value.slice(0, 1)}***`;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const keep = local.length <= 2 ? 1 : Math.min(3, Math.max(1, local.length - 2));
  return `${local.slice(0, keep)}****@${domain}`;
}

export function categoryPath(slug) {
  return `/categories/${encodeURIComponent(slug)}/`;
}

export function tagPath(slug) {
  return `/tags/${encodeURIComponent(slug)}/`;
}

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

export function textStats(htmlOrText) {
  const text = String(htmlOrText || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const cjk = (text.match(CJK) || []).length;
  const latin = text.replace(CJK, " ").trim().split(/\s+/).filter(Boolean).length;
  const words = cjk + latin;
  return { text, words, minutes: Math.max(1, Math.round(words / 400)) };
}

export function excerptFrom(markdown, length = 160) {
  const text = String(markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

export function policeBeianUrl(number, customUrl = "") {
  const custom = String(customUrl || "").trim();
  if (/^https?:\/\//i.test(custom)) return custom;
  const digits = String(number || "").replace(/\D/g, "");
  if (digits.length >= 6) return `https://beian.mps.gov.cn/#/query/webSearch?code=${digits}`;
  return "https://beian.mps.gov.cn/";
}

export function isHttpUrl(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function safeReturnTo(value) {
  const s = String(value || "");
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\")) return "/admin";
  return s;
}

export function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || "";
}

export function ipHash(req) {
  return hashValue(clientIp(req));
}

export function splitList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/[,，]/).map((v) => v.trim()).filter(Boolean);
  return [];
}

export function truncate(value, length) {
  const s = String(value || "");
  return s.length > length ? `${s.slice(0, length)}…` : s;
}
