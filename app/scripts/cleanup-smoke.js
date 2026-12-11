import fs from "node:fs";
import path from "node:path";
import db from "../server/db.js";
import { config } from "../server/config.js";

const rows = db.prepare("SELECT id, cover, body FROM posts WHERE slug = 'import-check-2'").all();
for (const row of rows) {
  for (const m of String(row.body || "").matchAll(/\/img\/uploads\/([A-Za-z0-9._-]+)/g)) {
    fs.rmSync(path.join(config.uploadDir, m[1]), { force: true });
    db.prepare("DELETE FROM media WHERE filename = ?").run(m[1]);
  }
  if (row.cover) {
    const name = row.cover.split("/").pop();
    fs.rmSync(path.join(config.uploadDir, name), { force: true });
    db.prepare("DELETE FROM media WHERE filename = ?").run(name);
  }
  db.prepare("DELETE FROM posts WHERE id = ?").run(row.id);
}
console.log(`清理本地验收文章 ${rows.length} 篇。`);
db.close();
