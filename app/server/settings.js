import db from "./db.js";

const DEFAULTS = {
  title: "Au's Blog",
  subtitle: "慢慢写，认真做。",
  description: "一个记录作品、想法与学习过程的个人网站。",
  author: "观众",
  avatar: "/img/avatar.jpg",
  icp: "",
  police_icp: "",
  police_icp_url: "",
  footer_note: "用文字与代码，记录生活。",
  favicon: "/img/favicon.svg",
  share_image: "",
  nav: JSON.stringify([
    { label: "文章", url: "/categories/文章/" },
    { label: "作品", url: "/categories/作品/" },
    { label: "资源库", url: "/resource/" },
    { label: "关于", url: "/about/" },
  ]),
  comments_enabled: "1",
  comment_intro: "欢迎留下你的想法。邮箱不会公开，仅用于识别与必要通知。",
  hero_label: "SELECTED · 精选",
  hero_title: "",
  hero_text: "",
  music_playlist: "",
};

let cache = null;
let cacheAt = 0;
const TTL = 1500;

export function allSettings() {
  const now = Date.now();
  if (cache && now - cacheAt < TTL) return cache;
  const rows = db.prepare("SELECT key, value FROM settings").all();
  const data = { ...DEFAULTS };
  for (const row of rows) data[row.key] = row.value;
  cache = data;
  cacheAt = now;
  return data;
}

export function getSetting(key) {
  return allSettings()[key] ?? "";
}

export function setSetting(key, value) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, String(value ?? ""));
  cache = null;
  cacheAt = 0;
}

export function navItems(settings = allSettings()) {
  try {
    const parsed = JSON.parse(settings.nav || "[]");
    return Array.isArray(parsed) ? parsed.filter((n) => n && n.label && n.url) : [];
  } catch {
    return [];
  }
}

export function invalidateSettings() {
  cache = null;
  cacheAt = 0;
}

export { DEFAULTS };
