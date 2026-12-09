import fs from "node:fs";
import Database from "better-sqlite3";
import db, { now } from "../server/db.js";
import { config } from "../server/config.js";

const oldPath = process.env.OLD_ADMIN_DB || "/srv/admin/data/admin.db";
if (db.prepare("SELECT COUNT(*) n FROM users").get().n > 0) {
  console.log("已有管理员账号，跳过导入。");
  process.exit(0);
}
if (!fs.existsSync(oldPath)) {
  console.error(`找不到旧后台数据库：${oldPath}`);
  process.exit(1);
}
const old = new Database(oldPath, { readonly: true });
try {
  const user = old.prepare("SELECT username, password_hash FROM users ORDER BY id LIMIT 1").get();
  if (!user) {
    console.error("旧后台没有管理员账号。");
    process.exit(1);
  }
  db.prepare(
    "INSERT INTO users (username, password_hash, created_at, password_changed_at) VALUES (?,?,?,?)",
  ).run(user.username, user.password_hash, now(), now());
  console.log(`已导入管理员 ${user.username}，密码保持不变。`);
} finally {
  old.close();
}
