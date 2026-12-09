import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import db, { audit, now } from "./db.js";
import { ipHash } from "./util.js";

const NAME_RE = /^blog-[0-9T-]+\.db$/;

export function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir)
    .filter((f) => NAME_RE.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(config.backupDir, f));
      return { name: f, size: st.size, mtime: st.mtime };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

export function createBackup(req) {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const name = `blog-${stamp}.db`;
  const target = path.join(config.backupDir, name);
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  audit("backup", { userId: req?.user?.id || null, targetType: "database", targetId: name, ipHash: req ? ipHash(req) : null });
  return { name, path: target };
}

export function backupPath(name) {
  if (!NAME_RE.test(name)) return null;
  const fp = path.join(config.backupDir, name);
  return fs.existsSync(fp) ? fp : null;
}

export function deleteBackup(name) {
  const fp = backupPath(name);
  if (!fp) return false;
  fs.unlinkSync(fp);
  return true;
}

export function auditTrail(limit = 100) {
  return db.prepare(
    `SELECT a.*, u.username FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ?`,
  ).all(limit);
}

export function systemStatus() {
  const size = fs.existsSync(config.dbPath) ? fs.statSync(config.dbPath).size : 0;
  const uploads = fs.existsSync(config.uploadDir)
    ? fs.readdirSync(config.uploadDir).reduce((n, f) => n + (fs.statSync(path.join(config.uploadDir, f)).size || 0), 0)
    : 0;
  return {
    dbSize: size,
    uploadsSize: uploads,
    dbPath: config.dbPath,
    backupDir: config.backupDir,
    uptime: process.uptime(),
    node: process.version,
    memory: process.memoryUsage().rss,
    now: now(),
    backups: listBackups().slice(0, 5),
  };
}
