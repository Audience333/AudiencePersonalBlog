import db from "./db.js";

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

export const SIDEBAR_CARDS = ["author", "ambient", "tags", "friends"];

const envNumber = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
};

export const PALETTES = {
  paper: {
    accent: "#534AB7", accentStrong: "#26215C", accentSoft: "#EEEDFE", accentBorder: "#AFA9EC",
    bgPage: "#FAF9F4", bgCard: "#FFFEFB", bgSubtle: "#FAF9F4", bgMuted: "#F1EFE8",
    border: "#D3D1C7", borderSoft: "#E8E6DE", divider: "#F1EFE8",
  },
  mist: {
    accent: "#185FA5", accentStrong: "#0C2D4A", accentSoft: "#E6F0FA", accentBorder: "#9CC3E6",
    bgPage: "#F5F8FA", bgCard: "#FFFFFF", bgSubtle: "#F5F8FA", bgMuted: "#EAF0F5",
    border: "#C9D5DF", borderSoft: "#E2E9EF", divider: "#ECF1F5",
  },
  sage: {
    accent: "#3B6D4F", accentStrong: "#1E3A2A", accentSoft: "#E8F1EC", accentBorder: "#A9C9B5",
    bgPage: "#F6F8F4", bgCard: "#FFFEFB", bgSubtle: "#F6F8F4", bgMuted: "#ECEFE7",
    border: "#C9D0C2", borderSoft: "#E3E7DF", divider: "#EEF1EA",
  },
  ink: {
    accent: "#4A4A46", accentStrong: "#222220", accentSoft: "#ECECE8", accentBorder: "#BDBDB6",
    bgPage: "#F8F7F3", bgCard: "#FFFEFB", bgSubtle: "#F8F7F3", bgMuted: "#EFEEE8",
    border: "#CFCEC7", borderSoft: "#E5E4DE", divider: "#EFEEE8",
  },
};

export const PALETTE_LABELS = { paper: "纸白紫（默认）", mist: "雾蓝", sage: "鼠尾草绿", ink: "墨灰" };

export const DEFAULTS = {
  home: {
    hero_visible: true,
    lead_mode: "auto",
    per_page: 6,
    columns_breakpoint: 1280,
    headings: {
      featured: "精选", auto_lead: "最新", after_lead: "更多文章", after_featured: "最新文章",
      latest: "最新文章", search: "检索结果", all_link: "全部文章 →",
    },
    card_fields: {
      summary: true, category: true, reading_time: true, views: false, tags: true, thumbnail: true, work_meta: true,
    },
  },
  sidebar: {
    order: ["author", "ambient", "tags", "friends"],
    hidden: [],
    article_hidden: ["friends"],
    contacts_on_article: false,
    friends_limit: 4,
  },
  widgets: {
    enabled: true,
    show_clock: true,
    clock_format: "24",
    show_date: true,
    weather_enabled: true,
    weather_city: process.env.WEATHER_CITY || "成都",
    weather_lat: envNumber("WEATHER_LAT", 30.5728),
    weather_lon: envNumber("WEATHER_LON", 104.0668),
    radio_enabled: true,
    default_volume: 0.6,
    playlist: [],
  },
  post: {
    cover_max_height: 380,
    toc_min_headings: 3,
    floating_toc: true,
    related_count: 3,
    reading_progress: true,
    back_to_top: true,
    code_copy: true,
    lightbox: true,
    show_views: true,
    show_updated: true,
    show_comment_link: true,
    comment_zero_label: "参与讨论",
    license_text: "CC BY-NC-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  },
  pages: {
    page_labels: { about: "PROFILE · 关于", resource: "LIBRARY · 资源库", link: "NETWORK · 友链" },
    archive: { eyebrow: "ARCHIVE · 全部记录", title: "归档", meta: "按时间排列", months: true },
    link: { info_card: true, grid: true },
    resource: { cards: true },
  },
  footer: {
    show_stats: true,
    links: [
      { label: "归档", url: "/archives/", visible: true },
      { label: "友链", url: "/link/", visible: true },
      { label: "随机一篇", url: "/random/", visible: true },
      { label: "RSS", url: "/atom.xml", visible: true },
    ],
  },
  appearance: { palette: "paper", radius: 12, measure: 720, container_max: 1920 },
  stats: { enabled: true, show_today: true, retention_days: 180 },
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base, patch) {
  if (!isObject(patch)) return base;
  const out = Array.isArray(base) ? base.slice() : { ...(isObject(base) ? base : {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (isObject(value) && isObject(out[key])) out[key] = deepMerge(out[key], value);
    else out[key] = value;
  }
  return out;
}

function boolVal(value, fallback, label, strict) {
  if (value === undefined || value === null || value === "") return fallback;
  if (value === true || value === 1 || value === "1" || value === "true" || value === "on") return true;
  if (value === false || value === 0 || value === "0" || value === "false" || value === "off") return false;
  if (strict) throw new ConfigError(`${label} 必须是开关值`);
  return fallback;
}

function intVal(value, fallback, label, min, max, strict) {
  if (value === undefined || value === null || value === "") return fallback;
  const num = Number(value);
  if (!Number.isInteger(num)) {
    if (strict) throw new ConfigError(`${label} 必须是整数`);
    return fallback;
  }
  if (num < min || num > max) {
    if (strict) throw new ConfigError(`${label} 需在 ${min}–${max} 之间`);
    return fallback;
  }
  return num;
}

function numVal(value, fallback, label, min, max, strict) {
  if (value === undefined || value === null || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) {
    if (strict) throw new ConfigError(`${label} 必须是数字`);
    return fallback;
  }
  if (num < min || num > max) {
    if (strict) throw new ConfigError(`${label} 需在 ${min}–${max} 之间`);
    return fallback;
  }
  return num;
}

function strVal(value, fallback, label, max, strict, { allowEmpty = true } = {}) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" && typeof value !== "number") {
    if (strict) throw new ConfigError(`${label} 格式不正确`);
    return fallback;
  }
  const text = String(value).trim();
  if (!allowEmpty && !text) {
    if (strict) throw new ConfigError(`${label} 不能为空`);
    return fallback;
  }
  if (text.length > max) {
    if (strict) throw new ConfigError(`${label} 不能超过 ${max} 个字符`);
    return text.slice(0, max);
  }
  return text;
}

function enumVal(value, fallback, label, values, strict) {
  if (value === undefined || value === null || value === "") return fallback;
  const text = String(value);
  if (!values.map(String).includes(text)) {
    if (strict) throw new ConfigError(`${label} 不是有效选项`);
    return fallback;
  }
  return values.includes(text) ? text : Number(text);
}

function urlVal(value, fallback, label, strict) {
  const text = strVal(value, fallback, label, 500, strict);
  if (!text) return "";
  if (!/^(\/|https?:\/\/|mailto:)/i.test(text)) {
    if (strict) throw new ConfigError(`${label} 需以 /、http(s):// 或 mailto: 开头`);
    return fallback;
  }
  return text;
}

function normalizeHome(input, strict) {
  const def = DEFAULTS.home;
  const src = isObject(input) ? input : {};
  const headingsIn = isObject(src.headings) ? src.headings : {};
  const headings = {};
  const headingLabels = {
    featured: "精选区标题", auto_lead: "自动头条标题", after_lead: "自动头条后列表标题", after_featured: "精选后列表标题",
    latest: "默认列表标题", search: "检索结果标题", all_link: "全部文章链接文案",
  };
  for (const key of Object.keys(def.headings)) headings[key] = strVal(headingsIn[key], def.headings[key], headingLabels[key], 40, strict);
  const fieldsIn = isObject(src.card_fields) ? src.card_fields : {};
  const card_fields = {};
  const fieldLabels = { summary: "摘要", category: "栏目", reading_time: "阅读时长", views: "阅读量", tags: "标签", thumbnail: "缩略图", work_meta: "作品信息" };
  for (const key of Object.keys(def.card_fields)) card_fields[key] = boolVal(fieldsIn[key], def.card_fields[key], `卡片显示「${fieldLabels[key]}」`, strict);
  return {
    hero_visible: boolVal(src.hero_visible, def.hero_visible, "首页 Hero 开关", strict),
    lead_mode: enumVal(src.lead_mode, def.lead_mode, "头条模式", ["auto", "featured", "off"], strict),
    per_page: intVal(src.per_page, def.per_page, "每页文章数", 3, 24, strict),
    columns_breakpoint: enumVal(src.columns_breakpoint, def.columns_breakpoint, "双列断点", [0, 1280, 1440, 1500], strict),
    headings, card_fields,
  };
}

function keyList(value, allowed, fallback) {
  if (value === undefined) return fallback.slice();
  if (!Array.isArray(value)) return fallback.slice();
  return value.map(String).filter((key) => allowed.includes(key));
}

function normalizeSidebar(input, strict) {
  const def = DEFAULTS.sidebar;
  const src = isObject(input) ? input : {};
  const rawOrder = Array.isArray(src.order) ? src.order.map(String) : def.order.slice();
  const order = [];
  for (const key of rawOrder) {
    if (SIDEBAR_CARDS.includes(key) && !order.includes(key)) order.push(key);
  }
  for (const key of SIDEBAR_CARDS) if (!order.includes(key)) order.push(key);
  const hidden = Array.from(new Set(keyList(src.hidden, SIDEBAR_CARDS, def.hidden)));
  const articleHidden = Array.from(new Set(keyList(src.article_hidden, SIDEBAR_CARDS, def.article_hidden)));
  return {
    order,
    hidden,
    article_hidden: articleHidden,
    contacts_on_article: boolVal(src.contacts_on_article, def.contacts_on_article, "文章页显示联系方式", strict),
    friends_limit: intVal(src.friends_limit, def.friends_limit, "侧栏友链数量", 1, 10, strict),
  };
}

function normalizePlaylist(value, def, strict) {
  if (value === undefined) return clone(def);
  if (!Array.isArray(value)) {
    if (strict) throw new ConfigError("歌单格式不正确");
    return clone(def);
  }
  const out = [];
  value.slice(0, 20).forEach((item, index) => {
    if (!isObject(item)) {
      if (strict) throw new ConfigError(`歌单第 ${index + 1} 行格式不正确`);
      return;
    }
    const title = String(item.title ?? "").trim().slice(0, 80);
    const url = String(item.url ?? "").trim().slice(0, 500);
    const cover = String(item.cover ?? "").trim().slice(0, 500);
    if (!title && !url && !cover) return;
    if (!title || !url) {
      if (strict) throw new ConfigError(`歌单第 ${index + 1} 行需要同时填写歌名和音频地址`);
      return;
    }
    if (!/^https:\/\//i.test(url) && !url.startsWith("/")) {
      if (strict) throw new ConfigError(`歌单第 ${index + 1} 行音频地址需以 https:// 或 / 开头`);
      return;
    }
    if (cover && !/^https:\/\//i.test(cover) && !cover.startsWith("/")) {
      if (strict) throw new ConfigError(`歌单第 ${index + 1} 行封面地址需以 https:// 或 / 开头`);
      return;
    }
    out.push({ title, url, cover });
  });
  return out;
}

function normalizeWidgets(input, strict) {
  const def = DEFAULTS.widgets;
  const src = isObject(input) ? input : {};
  return {
    enabled: boolVal(src.enabled, def.enabled, "此刻卡片开关", strict),
    show_clock: boolVal(src.show_clock, def.show_clock, "时钟开关", strict),
    clock_format: enumVal(src.clock_format, def.clock_format, "时钟制式", ["24", "12"], strict),
    show_date: boolVal(src.show_date, def.show_date, "显示日期开关", strict),
    weather_enabled: boolVal(src.weather_enabled, def.weather_enabled, "天气开关", strict),
    weather_city: strVal(src.weather_city, def.weather_city, "天气城市", 20, strict, { allowEmpty: false }),
    weather_lat: numVal(src.weather_lat, def.weather_lat, "天气纬度", -90, 90, strict),
    weather_lon: numVal(src.weather_lon, def.weather_lon, "天气经度", -180, 180, strict),
    radio_enabled: boolVal(src.radio_enabled, def.radio_enabled, "电台开关", strict),
    default_volume: numVal(src.default_volume, def.default_volume, "默认音量", 0, 1, strict),
    playlist: normalizePlaylist(src.playlist, def.playlist, strict),
  };
}

function normalizePost(input, strict) {
  const def = DEFAULTS.post;
  const src = isObject(input) ? input : {};
  return {
    cover_max_height: intVal(src.cover_max_height, def.cover_max_height, "封面最大高度", 200, 700, strict),
    toc_min_headings: intVal(src.toc_min_headings, def.toc_min_headings, "目录显示阈值", 0, 12, strict),
    floating_toc: boolVal(src.floating_toc, def.floating_toc, "浮动目录开关", strict),
    related_count: intVal(src.related_count, def.related_count, "相关阅读数量", 0, 6, strict),
    reading_progress: boolVal(src.reading_progress, def.reading_progress, "阅读进度条开关", strict),
    back_to_top: boolVal(src.back_to_top, def.back_to_top, "回到顶部开关", strict),
    code_copy: boolVal(src.code_copy, def.code_copy, "代码复制开关", strict),
    lightbox: boolVal(src.lightbox, def.lightbox, "图片灯箱开关", strict),
    show_views: boolVal(src.show_views, def.show_views, "显示阅读量", strict),
    show_updated: boolVal(src.show_updated, def.show_updated, "显示更新日期", strict),
    show_comment_link: boolVal(src.show_comment_link, def.show_comment_link, "显示评论入口", strict),
    comment_zero_label: strVal(src.comment_zero_label, def.comment_zero_label, "零评论入口文案", 20, strict, { allowEmpty: false }),
    license_text: strVal(src.license_text, def.license_text, "版权协议名称", 60, strict),
    license_url: urlVal(src.license_url, def.license_url, "版权协议链接", strict),
  };
}

function normalizePages(input, strict) {
  const def = DEFAULTS.pages;
  const src = isObject(input) ? input : {};
  const labelsIn = isObject(src.page_labels) ? src.page_labels : {};
  const page_labels = {};
  const labelNames = { about: "关于页", resource: "资源库页", link: "友链页" };
  for (const key of Object.keys(def.page_labels)) page_labels[key] = strVal(labelsIn[key], def.page_labels[key], `${labelNames[key]}页头标签`, 40, strict);
  const archiveIn = isObject(src.archive) ? src.archive : {};
  const linkIn = isObject(src.link) ? src.link : {};
  const resourceIn = isObject(src.resource) ? src.resource : {};
  return {
    page_labels,
    archive: {
      eyebrow: strVal(archiveIn.eyebrow, def.archive.eyebrow, "归档页标签", 40, strict),
      title: strVal(archiveIn.title, def.archive.title, "归档页标题", 30, strict, { allowEmpty: false }),
      meta: strVal(archiveIn.meta, def.archive.meta, "归档页说明", 40, strict),
      months: boolVal(archiveIn.months, def.archive.months, "归档月份筛选开关", strict),
    },
    link: {
      info_card: boolVal(linkIn.info_card, def.link.info_card, "友链页本站信息开关", strict),
      grid: boolVal(linkIn.grid, def.link.grid, "友链网格开关", strict),
    },
    resource: { cards: boolVal(resourceIn.cards, def.resource.cards, "资源库卡片开关", strict) },
  };
}

function normalizeFooterLinks(value, def, strict) {
  if (value === undefined) return clone(def);
  if (!Array.isArray(value)) {
    if (strict) throw new ConfigError("页脚链接格式不正确");
    return clone(def);
  }
  const out = [];
  value.slice(0, 12).forEach((item, index) => {
    if (!isObject(item)) {
      if (strict) throw new ConfigError(`页脚链接第 ${index + 1} 行格式不正确`);
      return;
    }
    const label = String(item.label ?? "").trim().slice(0, 30);
    const url = String(item.url ?? "").trim().slice(0, 300);
    if (!label && !url) return;
    if (!label || !url) {
      if (strict) throw new ConfigError(`页脚链接第 ${index + 1} 行需要同时填写名称和链接`);
      return;
    }
    if (!/^(\/|https?:\/\/|mailto:)/i.test(url)) {
      if (strict) throw new ConfigError(`页脚链接第 ${index + 1} 行地址需以 /、http(s):// 或 mailto: 开头`);
      return;
    }
    out.push({ label, url, visible: boolVal(item.visible, true, `页脚链接「${label}」显示`, strict) });
  });
  return out;
}

function normalizeFooter(input, strict) {
  const def = DEFAULTS.footer;
  const src = isObject(input) ? input : {};
  return {
    show_stats: boolVal(src.show_stats, def.show_stats, "页脚浏览量开关", strict),
    links: normalizeFooterLinks(src.links, def.links, strict),
  };
}

function normalizeAppearance(input, strict) {
  const def = DEFAULTS.appearance;
  const src = isObject(input) ? input : {};
  return {
    palette: enumVal(src.palette, def.palette, "配色方案", Object.keys(PALETTES), strict),
    radius: intVal(src.radius, def.radius, "卡片圆角", 8, 16, strict),
    measure: intVal(src.measure, def.measure, "正文行宽", 660, 780, strict),
    container_max: intVal(src.container_max, def.container_max, "最大容器宽度", 1400, 1920, strict),
  };
}

function normalizeStats(input, strict) {
  const def = DEFAULTS.stats;
  const src = isObject(input) ? input : {};
  return {
    enabled: boolVal(src.enabled, def.enabled, "统计总开关", strict),
    show_today: boolVal(src.show_today, def.show_today, "页脚今日数据提示", strict),
    retention_days: intVal(src.retention_days, def.retention_days, "访客记录保留天数", 7, 3650, strict),
  };
}

const GROUP_NORMALIZERS = {
  home: normalizeHome,
  sidebar: normalizeSidebar,
  widgets: normalizeWidgets,
  post: normalizePost,
  pages: normalizePages,
  footer: normalizeFooter,
  appearance: normalizeAppearance,
  stats: normalizeStats,
};

function normalizeConfig(input, strict) {
  const raw = isObject(input) ? input : {};
  const out = {};
  for (const group of Object.keys(GROUP_NORMALIZERS)) {
    const source = raw[group] === undefined ? DEFAULTS[group] : raw[group];
    out[group] = GROUP_NORMALIZERS[group](source, strict);
  }
  return out;
}

let cache = null;
let cacheAt = 0;
const TTL = 1500;

function persist(config) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('theme_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(config));
}

export function invalidateThemeConfig() {
  cache = null;
  cacheAt = 0;
}

export function getThemeConfig() {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  let parsed = null;
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'theme_config'").get();
    if (row && row.value) parsed = JSON.parse(row.value);
  } catch (err) {
    console.error("[theme-config] 读取失败，使用默认配置：", err.message);
  }
  cache = normalizeConfig(parsed, false);
  cacheAt = Date.now();
  return cache;
}

export function validateThemeConfig(input, strict = true) {
  return normalizeConfig(input, strict);
}

export function saveThemeConfigPatch(patch) {
  if (!isObject(patch) || !Object.keys(patch).length) throw new ConfigError("没有需要保存的配置");
  for (const group of Object.keys(patch)) if (!GROUP_NORMALIZERS[group]) throw new ConfigError("未知配置分组");
  const current = getThemeConfig();
  const candidate = deepMerge(current, patch);
  const normalized = normalizeConfig(candidate, true);
  persist(normalized);
  cache = normalized;
  cacheAt = Date.now();
  return normalized;
}

export function saveThemeConfig(group, patch) {
  return saveThemeConfigPatch({ [group]: patch });
}

export function replaceThemeConfig(input) {
  const normalized = normalizeConfig(input, true);
  persist(normalized);
  cache = normalized;
  cacheAt = Date.now();
  return normalized;
}

export function resetThemeConfig() {
  const normalized = normalizeConfig(DEFAULTS, false);
  persist(normalized);
  cache = normalized;
  cacheAt = Date.now();
  return normalized;
}

export function themeVars(appearance = DEFAULTS.appearance) {
  const palette = PALETTES[appearance.palette] || PALETTES.paper;
  return [
    `--accent:${palette.accent}`, `--accent-strong:${palette.accentStrong}`,
    `--accent-soft:${palette.accentSoft}`, `--accent-border:${palette.accentBorder}`,
    `--bg-page:${palette.bgPage}`, `--bg-card:${palette.bgCard}`, `--bg-subtle:${palette.bgSubtle}`, `--bg-muted:${palette.bgMuted}`,
    `--border:${palette.border}`, `--border-soft:${palette.borderSoft}`, `--divider:${palette.divider}`,
    `--radius-card:${appearance.radius}px`, `--radius-bar:${Math.max(4, appearance.radius - 4)}px`,
    `--measure:${appearance.measure}px`, `--container:clamp(980px, 90vw, ${appearance.container_max}px)`,
  ].join(";");
}

export function diffSummary(before, after) {
  const changed = [];
  const walk = (a, b, prefix) => {
    if (Array.isArray(a) || Array.isArray(b)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(prefix);
      return;
    }
    if (isObject(a) && isObject(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (["$", "settings"].includes(key)) continue;
        walk(a[key], b[key], prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(prefix || "value");
  };
  walk(before, after, "");
  return changed.slice(0, 20).join(",");
}
