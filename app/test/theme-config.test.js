import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-theme-test-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { default: db } = await import("../server/db.js");
const themeConfig = await import("../server/theme-config.js");
const siteData = await import("../server/site-data.js");

test.after(() => {
  try { db.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("主题配置默认值与线上一致", () => {
  const cfg = themeConfig.getThemeConfig();
  assert.equal(cfg.home.per_page, 6);
  assert.equal(cfg.home.lead_mode, "auto");
  assert.equal(cfg.home.columns_breakpoint, 1280);
  assert.equal(cfg.sidebar.order.join(","), "author,ambient,tags,friends");
  assert.equal(cfg.post.cover_max_height, 380);
  assert.equal(cfg.appearance.palette, "paper");
  assert.match(themeConfig.themeVars(cfg.appearance), /--accent:#534AB7/);
  assert.match(themeConfig.themeVars(cfg.appearance), /--measure:720px/);
});

test("保存主题分组、深合并并立即持久化", () => {
  const after = themeConfig.saveThemeConfig("home", { per_page: 9, headings: { auto_lead: "最新测试" } });
  assert.equal(after.home.per_page, 9);
  assert.equal(after.home.headings.auto_lead, "最新测试");
  assert.equal(after.home.headings.featured, "精选");
  themeConfig.invalidateThemeConfig();
  const reloaded = themeConfig.getThemeConfig();
  assert.equal(reloaded.home.per_page, 9);
  assert.equal(reloaded.home.headings.auto_lead, "最新测试");
  assert.equal(reloaded.post.related_count, 3);
});

test("非法配置被拒绝且不覆盖原值", () => {
  assert.throws(() => themeConfig.saveThemeConfig("home", { per_page: 999 }), /每页文章数/);
  assert.throws(() => themeConfig.saveThemeConfig("appearance", { palette: "evil" }), /配色方案/);
  assert.throws(() => themeConfig.saveThemeConfig("widgets", { playlist: [{ title: "坏", url: "javascript:alert(1)" }] }), /音频地址/);
  assert.throws(() => themeConfig.saveThemeConfig("footer", { links: [{ label: "坏", url: "javascript:x" }] }), /地址/);
  const cfg = themeConfig.getThemeConfig();
  assert.equal(cfg.home.per_page, 9);
  assert.equal(cfg.appearance.palette, "paper");
});

test("多分组保存、导入、重置与差异摘要", () => {
  const next = themeConfig.saveThemeConfigPatch({
    appearance: { palette: "sage", radius: 10 },
    stats: { show_today: false },
    widgets: { playlist: [{ title: "测试曲", url: "https://example.com/a.mp3", cover: "" }] },
    footer: { links: [{ label: "归档", url: "/archives/", visible: true }] },
    sidebar: { order: ["tags", "author"], hidden: ["friends"] },
  });
  assert.equal(next.appearance.palette, "sage");
  assert.equal(next.stats.show_today, false);
  assert.equal(next.widgets.playlist.length, 1);
  assert.equal(next.footer.links.length, 1);
  assert.deepEqual(next.sidebar.order, ["tags", "author", "ambient", "friends"]);
  assert.deepEqual(next.sidebar.hidden, ["friends"]);
  assert.match(themeConfig.diffSummary(themeConfig.DEFAULTS.stats, next.stats), /show_today/);

  const replaced = themeConfig.replaceThemeConfig({ home: { per_page: 12 } });
  assert.equal(replaced.home.per_page, 12);
  assert.equal(replaced.home.lead_mode, "auto");
  assert.equal(replaced.appearance.palette, "paper");

  const reset = themeConfig.resetThemeConfig();
  assert.equal(reset.home.per_page, 6);
  assert.equal(reset.sidebar.order[0], "author");
});

test("侧栏计划按页面类型与配置过滤卡片", () => {
  const theme = themeConfig.DEFAULTS;
  const sidebar = {
    tags: [{ name: "t" }],
    contacts: [{ name: "GitHub" }],
    links: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }, { name: "e" }],
  };
  const home = siteData.computeSidebarPlan("/", theme, sidebar);
  assert.deepEqual(home.cards, ["author", "ambient", "tags", "friends"]);
  assert.equal(home.contacts, true);
  assert.equal(home.friends.length, 4);
  const article = siteData.computeSidebarPlan("/2026/10/01/demo/", theme, sidebar);
  assert.deepEqual(article.cards, ["author", "ambient", "tags"]);
  assert.equal(article.contacts, false);
  const about = siteData.computeSidebarPlan("/about/", theme, sidebar);
  assert.deepEqual(about.cards, ["ambient", "tags", "friends"]);
  const link = siteData.computeSidebarPlan("/link/", theme, sidebar);
  assert.equal(link.cards.includes("friends"), false);
});
