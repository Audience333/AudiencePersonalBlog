import crypto from "node:crypto";
import db, { now } from "../server/db.js";
import { dateParts } from "../server/util.js";

const rows = db.prepare("SELECT id, slug, title, created_at FROM posts WHERE status = 'draft'").all();
let fixed = 0;
for (const row of rows) {
  if (!/^c-\d/.test(row.slug)) continue;
  const { year, month, day } = dateParts(row.created_at);
  let slug;
  do {
    slug = `post-${year}${month}${day}-${crypto.randomBytes(2).toString("hex")}`;
  } while (db.prepare("SELECT id FROM posts WHERE slug = ?").get(slug));
  db.prepare("UPDATE posts SET slug = ?, updated_at = ? WHERE id = ?").run(slug, now(), row.id);
  console.log(`修复草稿 #${row.id}：${row.slug} → ${slug}`);
  fixed++;
}
console.log(`共修复 ${fixed} 篇草稿。`);
db.close();
