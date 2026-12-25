import db from "./db.js";
import { config } from "./config.js";
import { allSettings, navItems } from "./settings.js";
import { allContacts, categoriesWithCounts, groupedLinks, tagsWithCounts } from "./content.js";
import { avatarUrlFor } from "./avatar.js";
import { responsiveInfo } from "./media.js";
import { getSiteStats } from "./stats.js";
import { getThemeConfig, themeVars } from "./theme-config.js";
import {
  dateParts, datetimeLocalValue, formatArchiveId, formatDate, isHttpUrl, maskEmail,
  policeBeianUrl, postPath, categoryPath, tagPath,
} from "./util.js";

const WORK_STATUS = {
  online: "已上线", live: "已上线", active: "已上线", released: "已上线",
  wip: "开发中", building: "开发中", dev: "开发中",
  beta: "测试中", maintenance: "维护中", paused: "已暂停", offline: "已下线",
  archived: "已归档", archive: "已归档",
};

function workStatusLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return WORK_STATUS[raw.toLowerCase()] || raw;
}

function stackList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/[,，、]/).map((v) => v.trim()).filter(Boolean);
  return [];
}

export function parsePlaylist(text) {
  const tracks = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    const parts = raw.split("|").map((part) => part.trim());
    const title = parts[0] || "";
    const url = parts[1] || "";
    const cover = parts[2] || "";
    if (!title || !url) continue;
    if (!/^https:\/\//i.test(url) && !url.startsWith("/")) continue;
    tracks.push({ title: title.slice(0, 80), url: url.slice(0, 500), cover: /^https:\/\//i.test(cover) || cover.startsWith("/") ? cover.slice(0, 500) : "" });
  }
  return tracks.slice(0, 20);
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("zh-CN");
}

function imgAttrs(url, opts = {}) {
  const info = responsiveInfo(url || "");
  const attrs = [`src="${htmlAttr(info.src)}"`];
  if (info.srcset) attrs.push(`srcset="${htmlAttr(info.srcset)}"`);
  if (opts.sizes) attrs.push(`sizes="${htmlAttr(opts.sizes)}"`);
  if (info.width && info.height) attrs.push(`width="${info.width}" height="${info.height}"`);
  attrs.push(`alt="${htmlAttr(opts.alt || "")}"`);
  if (opts.className) attrs.push(`class="${htmlAttr(opts.className)}"`);
  const eager = opts.loading === "eager";
  attrs.push(`loading="${eager ? "eager" : "lazy"}"`);
  if (opts.fetchpriority) attrs.push(`fetchpriority="${htmlAttr(opts.fetchpriority)}"`);
  attrs.push('decoding="async"');
  if (opts.ariaHidden) attrs.push('aria-hidden="true"');
  attrs.push(`data-full="${htmlAttr(info.src)}"`);
  return attrs.join(" ");
}

export function computeSidebarPlan(path, theme, sidebar) {
  const current = String(path || "/");
  const isArticle = /^\/\d{4}\/\d{2}\/\d{2}\//.test(current);
  let decoded = current;
  try { decoded = decodeURIComponent(current); } catch { /* keep raw */ }
  const hideAuthor = decoded.indexOf("/about") === 0;
  const cards = [];
  for (const key of theme.sidebar.order) {
    if (theme.sidebar.hidden.includes(key)) continue;
    if (isArticle && theme.sidebar.article_hidden.includes(key)) continue;
    if (key === "author" && hideAuthor) continue;
    if (key === "ambient" && (!theme.widgets.enabled || (!theme.widgets.show_clock && !theme.widgets.weather_enabled && !theme.widgets.radio_enabled))) continue;
    if (key === "tags" && !sidebar.tags.length) continue;
    if (key === "friends" && (decoded.indexOf("/link") === 0 || !sidebar.links.length)) continue;
    cards.push(key);
  }
  const contacts = cards.includes("author") && sidebar.contacts.length > 0 && (!isArticle || theme.sidebar.contacts_on_article);
  return { isArticle, cards, contacts, friends: sidebar.links.slice(0, theme.sidebar.friends_limit) };
}

export function siteLocals(req, res, next) {
  const site = allSettings();
  const theme = getThemeConfig();
  const categories = categoriesWithCounts();
  const tags = tagsWithCounts();
  const contacts = allContacts();
  const links = groupedLinks().flatMap((g) => g.links).slice(0, 4);
  const sidebar = { categories, tags, contacts, links };
  res.locals.site = site;
  res.locals.theme = theme;
  res.locals.siteUrl = config.siteUrl;
  res.locals.nav = navItems(site);
  res.locals.siteStats = getSiteStats();
  res.locals.musicTracks = theme.widgets.playlist;
  res.locals.themeStyle = themeVars(theme.appearance);
  res.locals.sidebar = sidebar;
  res.locals.sidebarPlan = computeSidebarPlan(req.path, theme, sidebar);
  res.locals.year = Number(dateParts(new Date().toISOString()).year);
  res.locals.currentPath = req.path;
  res.locals.helpers = {
    formatDate,
    formatNumber,
    parsePlaylist,
    datetimeLocal: datetimeLocalValue,
    policeBeianUrl,
    postPath,
    categoryPath,
    tagPath,
    linkAvatar: avatarUrlFor,
    archiveId: formatArchiveId,
    maskEmail,
    img: imgAttrs,
    workStatusLabel,
    stackList,
    isHttpUrl,
    htmlText,
    htmlAttr,
  };
  next();
}

export function htmlText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function htmlAttr(value) {
  return htmlText(value).replace(/"/g, "&quot;");
}

export function isActive(path, target) {
  if (!target) return false;
  if (target === "/") return path === "/";
  return path === target || path.startsWith(`${target.replace(/\/$/, "")}/`);
}
