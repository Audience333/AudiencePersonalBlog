import fs from "node:fs";
import Database from "better-sqlite3";
import db from "../server/db.js";

const marker = process.argv[2] || "PROD_SMOKE_20261209";
const rows = db.prepare("SELECT id, body FROM comments WHERE body LIKE ?").all(`%${marker}%`);
for (const row of rows) db.prepare("DELETE FROM comments WHERE id = ?").run(row.id);
console.log(`已清理生产验收评论 ${rows.length} 条。`);
const admin = db.prepare("SELECT username, password_hash FROM users ORDER BY id LIMIT 1").get();
console.log("管理员:", admin ? admin.username : "缺失");
const oldPath = "/srv/admin/data/admin.db";
if (fs.existsSync(oldPath)) {
  const old = new Database(oldPath, { readonly: true });
  const oldUser = old.prepare("SELECT username, password_hash FROM users ORDER BY id LIMIT 1").get();
  old.close();
  console.log("沿用旧后台密码:", !!oldUser && !!admin && oldUser.password_hash === admin.password_hash);
}
db.close();
