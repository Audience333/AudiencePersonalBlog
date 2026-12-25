// 一次性内容整理与历史媒体补齐（可重复执行，只做保守、可回退的变更）
// 用法：cd app && node scripts/migrate-optimization.js
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import db, { now } from "../server/db.js";
import { config } from "../server/config.js";
import { allSettings, invalidateSettings, setSetting } from "../server/settings.js";
import { ensureTags } from "../server/content.js";
import { generateImageVariants, mediaVariants } from "../server/media.js";
import { getThemeConfig, saveThemeConfig } from "../server/theme-config.js";

const changes = [];
const settings = allSettings();

if (settings.footer_note === "audience.ink · Express / SQLite") {
  setSetting("footer_note", "用文字与代码，记录生活。");
  changes.push("页脚说明改为更面向访客的文案");
}
if (settings.description === "欢迎来到我的心！") {
  setSetting("description", "一个记录作品、想法与学习过程的个人网站。");
  changes.push("站点简介改为具体描述");
}
if (!String(settings.hero_text || "").trim() || settings.hero_text === "欢迎来到我的心！") {
  setSetting("hero_text", "你好，我是观众（Audience），这里是记录作品、想法与学习过程的个人网站。慢慢写，认真做。");
  changes.push("首页说明补充自我介绍");
}
invalidateSettings();

// 统一邮箱联系项名称
const renamed = db.prepare("UPDATE contacts SET name = ? WHERE name = ?").run("QQ 邮箱", "QQEmail");
if (renamed.changes) changes.push(`联系方式改名：QQEmail → QQ 邮箱（${renamed.changes} 条）`);

// 拆分历史合并标签 "旅游 休闲 思考"
const combined = db.prepare("SELECT * FROM tags WHERE name = ?").get("旅游 休闲 思考");
if (combined) {
  const parts = combined.name.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  const newIds = ensureTags(parts);
  const postIds = db.prepare("SELECT post_id FROM post_tags WHERE tag_id = ?").all(combined.id).map((row) => row.post_id);
  const insert = db.prepare("INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (?, ?)");
  const tx = db.transaction(() => {
    for (const postId of postIds) for (const tagId of newIds) insert.run(postId, tagId);
    db.prepare("DELETE FROM post_tags WHERE tag_id = ?").run(combined.id);
    db.prepare("DELETE FROM tags WHERE id = ?").run(combined.id);
  });
  tx();
  changes.push(`拆分标签「${combined.name}」为 ${parts.join(" / ")}（${postIds.length} 篇文章）`);
}

// 旧版音乐歌单（settings.music_playlist 多行文本）迁移到主题配置
const legacyPlaylist = String(settings.music_playlist || "").trim();
if (legacyPlaylist) {
  const theme = getThemeConfig();
  if (!theme.widgets.playlist.length) {
    const tracks = [];
    for (const line of legacyPlaylist.split(/\r?\n/)) {
      const parts = line.split("|").map((part) => part.trim());
      if (!parts[0] || !parts[1]) continue;
      if (!/^https:\/\//i.test(parts[1]) && !parts[1].startsWith("/")) continue;
      tracks.push({ title: parts[0].slice(0, 80), url: parts[1].slice(0, 500), cover: (parts[2] || "").slice(0, 500) });
    }
    if (tracks.length) {
      saveThemeConfig("widgets", { ...theme.widgets, playlist: tracks.slice(0, 20) });
      changes.push(`旧版音乐歌单迁移到主题配置（${tracks.length} 首）`);
    }
  }
}

// 资源库按主题分组（仅处理旧版单组内容，不覆盖后来手动编辑的版本）
const resourcePage = db.prepare("SELECT * FROM pages WHERE slug = 'resource'").get();
if (resourcePage && resourcePage.body.includes("## 常用资源")
  && resourcePage.body.includes("廖雪峰的官方网站") && resourcePage.body.includes("洛谷") && resourcePage.body.includes("GitHub")
  && !resourcePage.body.includes("## 编程学习")) {
  const body = `这里整理了我平时常用的一些网站与学习资源。

## 编程学习

- [廖雪峰的官方网站](https://liaoxuefeng.com/index.html) —— 编程学习教程

## 算法刷题

- [洛谷](https://www.luogu.com.cn/) —— 算法竞赛与刷题平台

## 开发工具

- [GitHub](https://github.com/) —— 代码托管与开源社区
`;
  db.prepare("UPDATE pages SET body = ?, updated_at = ?, revision = revision + 1 WHERE slug = 'resource'").run(body, now());
  changes.push("资源库按「编程学习 / 算法刷题 / 开发工具」分组");
}

// 为历史已上传图片补齐 WebP 缩略图
const rows = db.prepare("SELECT * FROM media").all();
let generated = 0;
let checked = 0;
for (const row of rows) {
  const source = path.join(config.uploadDir, row.filename);
  if (!fs.existsSync(source)) continue;
  checked += 1;
  let width = Number(row.width) || 0;
  let height = Number(row.height) || 0;
  let format = "";
  let isGif = /gif/i.test(row.mime || "");
  try {
    const meta = await sharp(source, { failOn: "error" }).metadata();
    const swap = Number(meta.orientation || 1) >= 5;
    width = width || (swap ? meta.height : meta.width) || 0;
    height = height || (swap ? meta.width : meta.height) || 0;
    format = meta.format || "";
    isGif = isGif || format === "gif";
    if ((!row.width || !row.height) && width && height) {
      db.prepare("UPDATE media SET width=?, height=? WHERE id=?").run(width, height, row.id);
      changes.push(`补齐图片尺寸：${row.filename}（${width}×${height}）`);
    }
  } catch (err) {
    console.warn(`[skip] 无法读取图片 ${row.filename}: ${err.message}`);
    continue;
  }
  const before = mediaVariants(row.filename).length;
  try {
    await generateImageVariants(row.filename, width, { isGif });
  } catch (err) {
    console.warn(`[warn] 生成缩略图失败 ${row.filename}: ${err.message}`);
    continue;
  }
  const after = mediaVariants(row.filename).length;
  generated += Math.max(0, after - before);
}
if (generated) changes.push(`为历史图片生成 ${generated} 个 WebP 缩略图（检查 ${checked} 张）`);

if (!changes.length) console.log("没有需要变更的内容。");
else {
  console.log("已完成以下整理：");
  for (const item of changes) console.log(`- ${item}`);
}
db.close();
