import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { config } from "./config.js";
import db, { audit, now } from "./db.js";
import { ipHash } from "./util.js";

const NAME_RE = /^blog-(?:full-)?[0-9T-]+\.(?:db|tar\.gz)$/;

function stampNow() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

export function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir)
    .filter((f) => NAME_RE.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(config.backupDir, f));
      return {
        name: f,
        size: st.size,
        mtime: st.mtime,
        kind: f.endsWith(".tar.gz") ? "full" : "db",
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

export function createBackup(req) {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const name = `blog-${stampNow()}.db`;
  const target = path.join(config.backupDir, name);
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  audit("backup", { userId: req?.user?.id || null, targetType: "database", targetId: name, ipHash: req ? ipHash(req) : null });
  return { name, path: target };
}

export async function createFullBackup(req) {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const name = `blog-full-${stampNow()}.tar.gz`;
  const target = path.join(config.backupDir, name);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "audience-backup-"));
  try {
    const snapshot = path.join(staging, "blog.db");
    db.exec(`VACUUM INTO '${snapshot.replaceAll("'", "''")}'`);
    const uploads = path.join(staging, "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    if (fs.existsSync(config.uploadDir)) fs.cpSync(config.uploadDir, uploads, { recursive: true });
    await tar.c({ gzip: true, file: target, cwd: staging }, ["blog.db", "uploads"]);
  } catch (err) {
    fs.rmSync(target, { force: true });
    throw err;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  audit("backup_full", { userId: req?.user?.id || null, targetType: "database+media", targetId: name, ipHash: req ? ipHash(req) : null });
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
    ? fs.readdirSync(config.uploadDir).reduce((n, f) => {
      try { return n + (fs.statSync(path.join(config.uploadDir, f)).size || 0); } catch { return n; }
    }, 0)
    : 0;
  return {
    dbSize: size,
    uploadsSize: uploads,
    dbPath: config.dbPath,
    uploadDir: config.uploadDir,
    backupDir: config.backupDir,
    uptime: process.uptime(),
    node: process.version,
    memory: process.memoryUsage().rss,
    now: now(),
    backups: listBackups().slice(0, 5),
  };
}
