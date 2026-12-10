import db from "./db.js";
import { config } from "./config.js";
import { allSettings, navItems } from "./settings.js";
import { allContacts, categoriesWithCounts, groupedLinks, tagsWithCounts } from "./content.js";
import { formatDate, datetimeLocalValue, policeBeianUrl, postPath, categoryPath, tagPath, dateParts } from "./util.js";

export function siteLocals(req, res, next) {
  const site = allSettings();
  const categories = categoriesWithCounts();
  const tags = tagsWithCounts();
  const contacts = allContacts();
  const links = groupedLinks().flatMap((g) => g.links).slice(0, 4);
  res.locals.site = site;
  res.locals.siteUrl = config.siteUrl;
  res.locals.nav = navItems(site);
  res.locals.sidebar = {
    categories,
    tags,
    contacts,
    links,
    stats: {
      posts: db.prepare("SELECT COUNT(*) n FROM posts WHERE status='published'").get().n,
      categories: categories.length,
      tags: tags.length,
    },
  };
  res.locals.year = Number(dateParts(new Date().toISOString()).year);
  res.locals.currentPath = req.path;
  res.locals.helpers = { formatDate, datetimeLocal: datetimeLocalValue, policeBeianUrl, postPath, categoryPath, tagPath };
  next();
}

export function isActive(path, target) {
  if (!target) return false;
  if (target === "/") return path === "/";
  return path === target || path.startsWith(`${target.replace(/\/$/, "")}/`);
}
