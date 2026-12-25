import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..");
export const DATA_DIR = path.join(ROOT, "data");

// 极简 .env 加载，不覆盖已存在的环境变量
const envPath = path.join(ROOT, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || m[1] in process.env) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    process.env[m[1]] = v;
  }
}

export const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(DATA_DIR, "uploads");
export const BACKUP_DIR = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(DATA_DIR, "backups");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const isProd = process.env.NODE_ENV === "production";

export const config = {
  prod: isProd,
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || "127.0.0.1",
  siteUrl: (process.env.SITE_URL || "https://audience.ink").replace(/\/$/, ""),
  dbPath: process.env.BLOG_DB || path.join(DATA_DIR, "blog.db"),
  uploadDir: UPLOAD_DIR,
  backupDir: BACKUP_DIR,
  mediaUrl: "/img/uploads",
  siteDir: process.env.SITE_DIR || ROOT,
  legacySource: process.env.HEXO_SOURCE || path.join(ROOT, "..", "source"),
  sessionSecret: process.env.SESSION_SECRET || "",
  adminUsername: process.env.ADMIN_USERNAME || "admin",
  adminPassword: process.env.ADMIN_PASSWORD || "",
  trustProxy: process.env.TRUST_PROXY === "1",
  walineDb: process.env.WALINE_DB || "",
};

if (isProd && (!config.sessionSecret || config.sessionSecret.length < 32)) {
  throw new Error("生产环境必须配置至少 32 字符的 SESSION_SECRET");
}
if (isProd && config.adminPassword && ["change-me", "admin", "admin1234"].includes(config.adminPassword)) {
  throw new Error("生产环境不能使用默认 ADMIN_PASSWORD；已有管理员时可留空");
}

// 用于 IP 匿名化与签名，生产必须稳定
export const appSecret = config.sessionSecret || crypto.randomBytes(32).toString("hex");

export function hashValue(value) {
  return crypto.createHmac("sha256", appSecret).update(String(value || "")).digest("hex");
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString("base64url");
}
