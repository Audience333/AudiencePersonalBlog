import db from "./db.js";
import { hashValue } from "./config.js";
import { clientIp, dateParts } from "./util.js";

export function statsDay(value = new Date().toISOString()) {
  const { year, month, day } = dateParts(value);
  return `${year}-${month}-${day}`;
}

export function recordPostView(postId) {
  if (!postId) return;
  db.prepare(
    `INSERT INTO post_views (post_id, views) VALUES (?, 1)
     ON CONFLICT(post_id) DO UPDATE SET views = views + 1`,
  ).run(Number(postId));
}

// 站点级浏览量与访客数：只保存匿名哈希，不落库原始 IP
export function recordSiteView(req) {
  const day = statsDay();
  const visitor = hashValue([day, clientIp(req), String(req.get("user-agent") || "")].join("|")).slice(0, 32);
  const tx = db.transaction(() => {
    const added = db.prepare("INSERT OR IGNORE INTO visitor_days (day, visitor) VALUES (?,?)").run(day, visitor).changes;
    db.prepare(
      `INSERT INTO site_daily (day, views, visitors) VALUES (?, 1, ?)
       ON CONFLICT(day) DO UPDATE SET views = views + 1, visitors = visitors + excluded.visitors`,
    ).run(day, added ? 1 : 0);
  });
  tx();
}

export function getDayStats(day = statsDay()) {
  const row = db.prepare("SELECT views, visitors FROM site_daily WHERE day = ?").get(day);
  return { views: row ? row.views : 0, visitors: row ? row.visitors : 0 };
}

export function getSiteStats() {
  const totals = db.prepare("SELECT COALESCE(SUM(views), 0) views, COALESCE(SUM(visitors), 0) visitors FROM site_daily").get();
  const today = getDayStats();
  return {
    totalViews: totals.views,
    totalVisitors: totals.visitors,
    todayViews: today.views,
    todayVisitors: today.visitors,
  };
}

export function pruneVisitorDays(retentionDays = 180) {
  const days = Math.max(7, Number(retentionDays) || 180);
  const cutoff = statsDay(new Date(Date.now() - days * 86400000).toISOString());
  return db.prepare("DELETE FROM visitor_days WHERE day < ?").run(cutoff).changes;
}
