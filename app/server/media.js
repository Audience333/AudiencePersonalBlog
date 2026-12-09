import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import imageSize from "image-size";
import { config } from "./config.js";
import db, { now } from "./db.js";
import { isHttpUrl } from "./util.js";

const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif"]);
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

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

export function listMedia() {
  const rows = db.prepare("SELECT * FROM media ORDER BY created_at DESC, id DESC").all();
  return rows.map((row) => ({
    ...row,
    url: `${config.mediaUrl}/${row.filename}`,
    exists: fs.existsSync(path.join(config.uploadDir, row.filename)),
  }));
}

export function registerMedia(file, alt = "") {
  let dims = {};
  try {
    const buffer = fs.readFileSync(file.path);
    dims = imageSize(buffer);
    // 校验 magic/解码，非图片内容直接拒绝
    if (!dims.width || !dims.height) throw new Error("无法识别的图片内容");
  } catch (err) {
    fs.rmSync(file.path, { force: true });
    throw new Error(`图片校验失败：${err.message}`);
  }
  const info = db.prepare(
    `INSERT INTO media (filename, original_name, mime, size, width, height, alt, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(file.filename, path.basename(file.originalname).slice(0, 200), file.mimetype, file.size,
    dims.width, dims.height, String(alt || "").slice(0, 300), now());
  return db.prepare("SELECT * FROM media WHERE id=?").get(Number(info.lastInsertRowid));
}

export function deleteMedia(id) {
  const row = db.prepare("SELECT * FROM media WHERE id=?").get(id);
  if (!row) return { ok: false, reason: "文件不存在" };
  const refs = mediaReferences(row.filename);
  if (refs.length) return { ok: false, reason: "图片正在被文章引用", refs };
  const fp = path.join(config.uploadDir, row.filename);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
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
