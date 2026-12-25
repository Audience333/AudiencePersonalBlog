import crypto from "node:crypto";
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import imageSize from "image-size";

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_HTML_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 5000;
const TOTAL_BUDGET_MS = 9000;
const MAX_REDIRECTS = 3;
const SUCCESS_TTL = 6 * 60 * 60 * 1000;
const FAILURE_TTL = 5 * 60 * 1000;
const MAX_CACHE = 200;
const cache = new Map();

export function normalizeAvatarUrl(value) {
  let s = String(value || "").trim();
  if (!s || s.length > 1000) return "";
  if (s.startsWith("//")) s = `https:${s}`;
  if (s.startsWith("/")) return s.startsWith("/\\") ? "" : s;
  if (/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(s) && s.length <= 200000) {
    return s.replace(/\s+/g, "");
  }
  try {
    const u = new URL(s);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.hostname) return u.toString();
  } catch { /* ignore */ }
  return "";
}

export function avatarUrlFor(link) {
  const avatar = normalizeAvatarUrl(link && link.avatar);
  if (!avatar) return "";
  if (!/^https?:\/\//i.test(avatar)) return avatar;
  const id = Number(link && link.id);
  if (!Number.isInteger(id) || id <= 0) return "";
  const version = crypto.createHash("sha1").update(avatar).digest("hex").slice(0, 10);
  return `/img/avatar/${id}?v=${version}`;
}

function isPrivateV4(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function isPrivateIp(ip) {
  let value = String(ip || "").replace(/^\[|\]$/g, "");
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  if (net.isIPv4(value)) return isPrivateV4(value);
  if (!net.isIPv6(value)) return true;
  const low = value.toLowerCase();
  if (low.startsWith("::ffff:")) {
    const tail = low.slice(7);
    if (net.isIPv4(tail)) return isPrivateV4(tail);
  }
  if (low === "::" || low === "::1") return true;
  const first = low.split(":")[0];
  if (/^f[cd][0-9a-f]{0,2}$/.test(first)) return true;
  if (/^fe[89ab][0-9a-f]?$/.test(first)) return true;
  if (/^ff/.test(first)) return true;
  if (low.startsWith("2001:db8:")) return true;
  return false;
}

export function isBlockedAddress(ip) {
  return isPrivateIp(ip);
}

async function resolveSafe(hostname) {
  const host = String(hostname || "").replace(/^\[|\]$/g, "");
  if (!host || host.toLowerCase() === "localhost" || host.toLowerCase().endsWith(".localhost")) {
    throw new Error("blocked host");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("blocked address");
    return [{ address: host, family: net.isIPv4(host) ? 4 : 6 }];
  }
  const rows = await dns.lookup(host, { all: true, verbatim: true });
  if (!rows.length || rows.some((row) => isPrivateIp(row.address))) throw new Error("blocked address");
  return rows;
}

function safeLookup(hostname, options, callback) {
  let opts = options;
  let cb = callback;
  if (typeof options === "function") {
    cb = options;
    opts = {};
  }
  resolveSafe(hostname).then((rows) => {
    if (opts && opts.all) return cb(null, rows);
    const wanted = opts && opts.family ? rows.find((row) => row.family === opts.family) : rows[0];
    if (!wanted) return cb(new Error("no address"));
    return cb(null, wanted.address, wanted.family);
  }).catch((err) => cb(err));
}

function requestOnce(url, { accept, maxBytes, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn(value);
    };
    let u;
    try {
      u = new URL(url);
    } catch {
      reject(new Error("invalid url"));
      return;
    }
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) {
      reject(new Error("unsupported url"));
      return;
    }
    const lib = u.protocol === "https:" ? https : http;
    let req;
    try {
      req = lib.request(u, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; AudienceBlogAvatar/1.0)",
          "Accept": accept,
          "Accept-Encoding": "identity",
        },
        lookup: safeLookup,
        timeout: timeoutMs,
      }, (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          const location = res.headers.location;
          let redirect = "";
          try {
            if (location) redirect = new URL(location, u).toString();
          } catch { /* ignore invalid redirect */ }
          finish(resolve, { redirect });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finish(reject, new Error(`HTTP ${status}`));
          return;
        }
        const declared = Number(res.headers["content-length"] || 0);
        if (declared > maxBytes) {
          res.destroy();
          finish(reject, new Error("response too large"));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            res.destroy();
            finish(reject, new Error("response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          finish(resolve, {
            body: Buffer.concat(chunks),
            contentType: String(res.headers["content-type"] || ""),
            url: u.toString(),
          });
        });
        res.on("error", (err) => finish(reject, err));
      });
    } catch (err) {
      reject(err);
      return;
    }
    timer = setTimeout(() => {
      req.destroy(new Error("timeout"));
      finish(reject, new Error("timeout"));
    }, timeoutMs);
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
      finish(reject, new Error("timeout"));
    });
    req.on("error", (err) => finish(reject, err));
    req.end();
  });
}

async function fetchWithRedirects(url, { accept, maxBytes, deadline }) {
  let current = url;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("timeout");
    const result = await requestOnce(current, {
      accept,
      maxBytes,
      timeoutMs: Math.min(FETCH_TIMEOUT_MS, remaining),
    });
    if (result.redirect !== undefined) {
      if (!result.redirect || i === MAX_REDIRECTS) throw new Error("too many redirects");
      current = result.redirect;
      continue;
    }
    return result;
  }
  throw new Error("too many redirects");
}

function detectImage(buffer) {
  if (!buffer || !buffer.length) return null;
  try {
    const dims = imageSize(buffer);
    if (!dims || !dims.width || !dims.height) return null;
    const map = {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      gif: "image/gif",
      webp: "image/webp",
      avif: "image/avif",
      ico: "image/x-icon",
    };
    const rawType = String(dims.type || "").toLowerCase();
    const type = map[rawType] || (rawType === "ico" ? "image/x-icon" : "");
    return type ? { type, ext: rawType } : null;
  } catch {
    if (buffer.length >= 6 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) {
      return { type: "image/x-icon", ext: "ico" };
    }
    return null;
  }
}

function htmlAttr(tag, name) {
  const re = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'=<>\\x60]+))", "i");
  const match = tag.match(re);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function discoverIconUrls(html, baseUrl) {
  const urls = [];
  const tags = String(html || "").match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const rel = htmlAttr(tag, "rel").toLowerCase();
    if (!/\bicon\b/.test(rel) && !/apple-touch-icon/.test(rel)) continue;
    const href = decodeHtml(htmlAttr(tag, "href"));
    if (!href) continue;
    try {
      const u = new URL(href, baseUrl);
      if (u.protocol === "http:" || u.protocol === "https:") urls.push(u.toString());
    } catch { /* ignore */ }
    if (urls.length >= 4) break;
  }
  try {
    const origin = new URL(baseUrl).origin;
    urls.push(`${origin}/favicon.ico`);
  } catch { /* ignore */ }
  return [...new Set(urls)].slice(0, 5);
}

function cacheSet(key, entry) {
  if (cache.size >= MAX_CACHE && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, entry);
}

export async function loadRemoteAvatar(link) {
  const avatar = normalizeAvatarUrl(link && link.avatar);
  const siteUrl = (() => {
    try {
      const u = new URL(String(link && link.url || ""));
      return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
    } catch {
      return "";
    }
  })();
  if (!/^https?:\/\//i.test(avatar) && !siteUrl) return null;

  const key = `${link && link.id || 0}:${avatar}:${siteUrl}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const tried = new Set();
  let found = null;

  async function tryImage(url) {
    if (!url || tried.has(url)) return null;
    tried.add(url);
    try {
      const res = await fetchWithRedirects(url, {
        accept: "image/avif,image/webp,image/png,image/gif,image/x-icon,image/*;q=0.8",
        maxBytes: MAX_IMAGE_BYTES,
        deadline,
      });
      if (/^(text|application)\/(x?html|json)/i.test(res.contentType)) return null;
      const image = detectImage(res.body);
      if (!image) return null;
      return { body: res.body, type: image.type, ext: image.ext };
    } catch {
      return null;
    }
  }

  const candidates = [];
  if (/^https?:\/\//i.test(avatar)) {
    candidates.push(avatar);
    if (/^http:\/\//i.test(avatar)) candidates.push(avatar.replace(/^http:\/\//i, "https://"));
  }
  if (siteUrl) {
    try {
      const origin = new URL(siteUrl).origin;
      candidates.push(`${origin}/favicon.ico`);
    } catch { /* ignore */ }
  }

  for (const url of [...new Set(candidates)]) {
    found = await tryImage(url);
    if (found) break;
  }

  if (!found && siteUrl) {
    try {
      const page = await fetchWithRedirects(siteUrl, {
        accept: "text/html,application/xhtml+xml",
        maxBytes: MAX_HTML_BYTES,
        deadline,
      });
      if (/html|xhtml/i.test(page.contentType) || /<link\b/i.test(page.body.toString("utf8"))) {
        const icons = discoverIconUrls(page.body.toString("utf8"), page.url || siteUrl);
        for (const icon of icons) {
          found = await tryImage(icon);
          if (found) break;
        }
      }
    } catch { /* ignore fallback discovery failures */ }
  }

  cacheSet(key, { value: found, expires: Date.now() + (found ? SUCCESS_TTL : FAILURE_TTL) });
  return found;
}
