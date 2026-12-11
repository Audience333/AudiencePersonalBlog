import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import { config } from "./config.js";
import { textStats } from "./util.js";

marked.setOptions({ gfm: true, breaks: false });

const SITE_HOST = (() => {
  try { return new URL(config.siteUrl).host; } catch { return "audience.ink"; }
})();

const allowedTags = sanitizeHtml.defaults.allowedTags.concat([
  "img", "figure", "figcaption", "del", "ins", "sup", "sub", "mark", "kbd", "details", "summary", "hr",
]);

const sanitizeOptions = {
  allowedTags,
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading", "decoding"],
    code: ["class"],
    pre: ["class"],
    span: ["class"],
    h1: ["id"], h2: ["id"], h3: ["id"], h4: ["id"], h5: ["id"], h6: ["id"],
    th: ["colspan", "rowspan"], td: ["colspan", "rowspan"],
    figure: ["class"], figcaption: [],
    details: ["open"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => {
      const href = attribs.href || "";
      let external = false;
      try {
        const u = new URL(href, config.siteUrl);
        external = (u.protocol === "http:" || u.protocol === "https:") && u.host !== SITE_HOST;
      } catch { /* relative */ }
      if (external) {
        return { tagName: "a", attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" } };
      }
      return { tagName: "a", attribs };
    },
    img: (tagName, attribs) => ({
      tagName: "img",
      attribs: { ...attribs, loading: "lazy", decoding: "async" },
    }),
  },
  disallowedTagsMode: "discard",
};

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function headingSlug(text) {
  return String(text)
    .toLowerCase()
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z#0-9]+;/gi, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60) || "section";
}

export function renderMarkdown(markdown) {
  const source = String(markdown || "");
  let html = marked.parse(source, { async: false });
  const used = new Map();
  const toc = [];

  // 为标题补稳定 id，并构建目录
  html = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (whole, level, inner) => {
    const text = inner.replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/gi, " ").trim();
    let id = headingSlug(text);
    const count = used.get(id) || 0;
    used.set(id, count + 1);
    if (count) id = `${id}-${count}`;
    if (Number(level) <= 3) toc.push({ level: Number(level), text, id });
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });

  // 带 title 的图片渲染为图注：![alt](src "说明")
  html = html.replace(/<p>\s*(<img\b[^>]*>)\s*<\/p>/g, (whole, img) => {
    const title = (img.match(/\stitle="([^"]*)"/) || [])[1];
    if (!title) return whole;
    const alt = (img.match(/\salt="([^"]*)"/) || [])[1] || "";
    const caption = title || alt;
    if (!caption) return whole;
    return `<figure class="md-figure">${img}<figcaption>${caption}</figcaption></figure>`;
  });

  html = sanitizeHtml(html, sanitizeOptions);
  const stats = textStats(html);
  return { html, toc, text: stats.text, words: stats.words, minutes: stats.minutes };
}

export function stripMarkdown(markdown, length = 0) {
  const { text } = renderMarkdown(markdown);
  return length ? `${text.slice(0, length)}${text.length > length ? "…" : ""}` : text;
}

export function renderInlineMarkdown(markdown) {
  // 评论按纯文本处理；保留换行由模板负责
  return String(markdown || "");
}

export { escapeRegExp };
