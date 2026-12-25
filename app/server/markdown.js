import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import { config } from "./config.js";
import { textStats } from "./util.js";
import { responsiveInfo } from "./media.js";

marked.setOptions({ gfm: true, breaks: false });

const SITE_HOST = (() => {
  try { return new URL(config.siteUrl).host; } catch { return "audience.ink"; }
})();

const allowedTags = sanitizeHtml.defaults.allowedTags.concat([
  "img", "figure", "figcaption", "del", "ins", "sup", "sub", "mark", "kbd", "details", "summary", "hr",
]);

const baseSanitizeOptions = {
  allowedTags,
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading", "decoding", "srcset", "sizes"],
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
  disallowedTagsMode: "discard",
};

function buildSanitizeOptions(relMe = false) {
  return {
    ...baseSanitizeOptions,
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href || "";
        let external = false;
        try {
          const u = new URL(href, config.siteUrl);
          external = (u.protocol === "http:" || u.protocol === "https:") && u.host !== SITE_HOST;
        } catch { /* relative */ }
        if (external) {
          return {
            tagName: "a",
            attribs: { ...attribs, target: "_blank", rel: relMe ? "noopener noreferrer me" : "noopener noreferrer" },
          };
        }
        return { tagName: "a", attribs };
      },
      img: (tagName, attribs) => ({
        tagName: "img",
        attribs: { ...attribs, loading: "lazy", decoding: "async" },
      }),
    },
  };
}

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

const CODE_LABELS = {
  js: "JavaScript", javascript: "JavaScript", ts: "TypeScript", typescript: "TypeScript",
  jsx: "JSX", tsx: "TSX", py: "Python", python: "Python", cpp: "C++", "c++": "C++", cc: "C++",
  c: "C", java: "Java", go: "Go", rust: "Rust", cs: "C#", csharp: "C#", html: "HTML", css: "CSS",
  scss: "SCSS", json: "JSON", yaml: "YAML", yml: "YAML", bash: "Bash", sh: "Shell", shell: "Shell",
  sql: "SQL", md: "Markdown", markdown: "Markdown", xml: "XML", php: "PHP", rb: "Ruby", kotlin: "Kotlin",
};

function escapeAttr(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function enhanceCodeBlocks(html, enableCopy = true) {
  return html.replace(/<pre><code(?:\s+class="([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g, (whole, className, code) => {
    const classes = String(className || "");
    const langMatch = classes.match(/language-([A-Za-z0-9_+#.-]+)/);
    const lang = langMatch ? langMatch[1] : "";
    const label = lang ? (CODE_LABELS[lang.toLowerCase()] || lang) : "代码";
    const classAttr = classes ? ` class="${escapeAttr(classes)}"` : "";
    const copyButton = enableCopy
      ? '<button type="button" class="code-copy" data-copy-code aria-label="复制代码">复制</button>'
      : "";
    return `<div class="code-block">
  <div class="code-head"><span class="code-lang">${escapeAttr(label)}</span>${copyButton}</div>
  <pre><code${classAttr}>${code}</code></pre>
</div>`;
  });
}

// 本地媒体图片补 srcset / width/height / data-full；所有正文图片保留原图地址供灯箱使用
function enhanceImages(html) {
  return html.replace(/<img\b([^>]*)>/g, (whole, attrs) => {
    const srcMatch = attrs.match(/\bsrc="([^"]*)"/);
    if (!srcMatch) return whole;
    const src = srcMatch[1].replace(/&amp;/g, "&");
    const info = responsiveInfo(src);
    let out = attrs;
    if (!/\bdata-full=/.test(out)) out += ` data-full="${escapeAttr(src)}"`;
    if (info.srcset && !/\bsrcset=/.test(out)) out += ` srcset="${escapeAttr(info.srcset)}"`;
    if (!/\bsizes=/.test(out)) out += ' sizes="(max-width: 760px) 100vw, 700px"';
    if (info.width && info.height && !/\bwidth=/.test(out)) out += ` width="${info.width}" height="${info.height}"`;
    return `<img${out}>`;
  });
}

function normalizeTitleText(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/[\s\u3000]+/g, "")
    .replace(/[—–\-_:：·•]/g, "")
    .toLowerCase();
}

// 正文开头与文章标题完全相同的标题或首段不重复展示
export function stripLeadingDuplicateTitle(source, title) {
  const target = normalizeTitleText(title);
  if (!target) return source;
  const lines = String(source || "").replace(/^\uFEFF/, "").split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return source;
  const first = lines[i].trim();
  const heading = first.match(/^#{1,6}\s+(.+?)\s*#*$/);
  if (heading && normalizeTitleText(heading[1]) === target) {
    i += 1;
    while (i < lines.length && !lines[i].trim()) i++;
    return lines.slice(i).join("\n");
  }
  const blockLike = /^(#{1,6}\s|>|```|~~~|!\[|\||[-*+]\s|\d+\.\s)/.test(first);
  if (!blockLike && normalizeTitleText(first) === target) {
    if (i + 1 >= lines.length || !lines[i + 1].trim()) {
      i += 2;
      while (i < lines.length && !lines[i].trim()) i++;
      return lines.slice(i).join("\n");
    }
  }
  return source;
}

export function renderMarkdown(markdown, options = {}) {
  const raw = String(markdown || "");
  const source = options.title ? stripLeadingDuplicateTitle(raw, options.title) : raw;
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

  html = sanitizeHtml(html, buildSanitizeOptions(!!options.relMe));
  const stats = textStats(html);
  html = enhanceCodeBlocks(html, options.codeCopy !== false);
  html = enhanceImages(html);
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
