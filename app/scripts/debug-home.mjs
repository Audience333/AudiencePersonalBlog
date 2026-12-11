import db from "../server/db.js";
import { listPublished, featuredPost } from "../server/content.js";

const result = listPublished({ page: 1, perPage: 10 });
const p = result.posts.find((x) => x.slug === "import-check-2");
console.log("list thumb:", p && { id: p.id, cover: p.cover, thumb: p.thumb, status: p.status });
console.log("featured:", featuredPost() && { slug: featuredPost().slug, thumb: featuredPost().thumb });
const r = await fetch("http://127.0.0.1:3001/");
const t = await r.text();
const at = t.indexOf("import-check-2");
console.log(t.slice(Math.max(0, at - 500), at + 300));
db.close();
