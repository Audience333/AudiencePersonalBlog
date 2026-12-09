import { db } from "./db.js";
import { config } from "./config.js";
import { allSettings } from "./settings.js";
import { renderMarkdown } from "./markdown.js";
import { postPath } from "./util.js";
import { searchEntries, listPublished } from "./content.js";

const XML = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&apos;");

function absolute(path) {
  return `${config.siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

export function searchXml() {
  const entries = searchEntries().map((post) => {
    const { html } = renderMarkdown(post.body);
    return `  <entry>
    <title>${XML(post.title)}</title>
    <url>${XML(postPath(post))}</url>
    <content><![CDATA[${html.replaceAll("]]>", "]]&gt;")}]]></content>
  </entry>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<search>
${entries.join("\n")}
</search>`;
}

export function atomXml() {
  const s = allSettings();
  const posts = searchEntries().slice(0, 20);
  const updated = posts[0]?.updated_at || new Date().toISOString();
  const entries = posts.map((post) => {
    const { html } = renderMarkdown(post.body);
    const url = absolute(postPath(post));
    return `  <entry>
    <title>${XML(post.title)}</title>
    <link href="${XML(url)}"/>
    <id>${XML(url)}</id>
    <updated>${XML(post.updated_at)}</updated>
    <published>${XML(post.published_at)}</published>
    <summary>${XML(post.summary || "")}</summary>
    <content type="html">${XML(html)}</content>
  </entry>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${XML(s.title)}</title>
  <subtitle>${XML(s.subtitle)}</subtitle>
  <link href="${XML(config.siteUrl)}/"/>
  <link href="${XML(absolute("/atom.xml"))}" rel="self"/>
  <id>${XML(config.siteUrl)}/</id>
  <updated>${XML(updated)}</updated>
  <author><name>${XML(s.author)}</name></author>
${entries}
</feed>`;
}

export function rssXml() {
  const s = allSettings();
  const posts = searchEntries().slice(0, 20);
  const items = posts.map((post) => {
    const { html } = renderMarkdown(post.body);
    const url = absolute(postPath(post));
    return `    <item>
      <title>${XML(post.title)}</title>
      <link>${XML(url)}</link>
      <guid>${XML(url)}</guid>
      <pubDate>${new Date(post.published_at).toUTCString()}</pubDate>
      <description>${XML(post.summary || "")}</description>
      <content:encoded><![CDATA[${html.replaceAll("]]>", "]]&gt;")}]]></content:encoded>
    </item>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${XML(s.title)}</title>
    <link>${XML(config.siteUrl)}/</link>
    <description>${XML(s.description)}</description>
    <language>zh-CN</language>
${items}
  </channel>
</rss>`;
}

export function sitemapXml() {
  const { posts } = listPublished({ page: 1, perPage: 100000 });
  const categories = db.prepare("SELECT slug FROM categories ORDER BY name").all();
  const tags = db.prepare("SELECT slug FROM tags ORDER BY name").all();
  const urls = [
    { loc: "/", priority: "1.0" },
    ...posts.map((p) => ({ loc: postPath(p), lastmod: p.updated_at, priority: "0.8" })),
    ...categories.map((c) => ({ loc: `/categories/${encodeURIComponent(c.slug)}/`, priority: "0.5" })),
    ...tags.map((t) => ({ loc: `/tags/${encodeURIComponent(t.slug)}/`, priority: "0.4" })),
    { loc: "/archives/", priority: "0.5" },
    { loc: "/about/", priority: "0.5" },
    { loc: "/resource/", priority: "0.4" },
    { loc: "/link/", priority: "0.4" },
  ];
  const body = urls.map((u) => `  <url>
    <loc>${XML(absolute(u.loc))}</loc>${u.lastmod ? `\n    <lastmod>${XML(u.lastmod)}</lastmod>` : ""}
    <priority>${u.priority}</priority>
  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>`;
}

export function robotsTxt() {
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /preview\n\nSitemap: ${config.siteUrl}/sitemap.xml\n`;
}
