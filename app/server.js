import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import { config } from "./server/config.js";
import db from "./server/db.js";
import { cleanupSessions, csrfMiddleware, sessionMiddleware, verifyCsrf } from "./server/auth.js";
import { siteLocals } from "./server/site-data.js";
import adminRouter from "./server/routes/admin.js";
import siteRouter from "./server/routes/site.js";
import { publishScheduled } from "./server/content.js";
import { pruneVisitorDays } from "./server/stats.js";
import { getThemeConfig } from "./server/theme-config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.disable("x-powered-by");
if (config.trustProxy) app.set("trust proxy", 1);

app.set("view engine", "ejs");
app.set("views", path.join(here, "views"));

// 安全头
app.use((req, res, next) => {
  const nonce = crypto.randomBytes(16).toString("base64");
  res.locals.cspNonce = nonce;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "media-src 'self' https:",
      "font-src 'self'",
      "connect-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
    ].join("; "),
  );
  next();
});

// 静态资源
// 后台子域根路径进入工作台
app.use((req, res, next) => {
  if (req.path === "/" && String(req.hostname || "").startsWith("admin.")) return res.redirect("/admin");
  next();
});

app.use("/css", express.static(path.join(here, "public", "css"), { maxAge: "7d" }));
app.use("/js", express.static(path.join(here, "public", "js"), { maxAge: "7d" }));
app.use("/img/uploads", express.static(config.uploadDir, { maxAge: "30d", immutable: true }));
app.use("/img", express.static(path.join(config.siteDir, "source", "img"), { maxAge: "7d" }));
app.use("/fonts", express.static(path.join(config.siteDir, "source", "fonts"), { maxAge: "365d", immutable: true }));
app.get("/sw.js", (_req, res) => {
  const file = path.join(here, "public", "sw.js");
  if (!fs.existsSync(file)) return res.status(404).type("text/plain").send("not found");
  res.type("application/javascript").sendFile(file);
});
app.get("/favicon.ico", (_req, res) => {
  const file = path.join(config.siteDir, "source", "img", "favicon.svg");
  if (!fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

app.use(express.urlencoded({ extended: false, limit: "4mb" }));
app.use(express.json({ limit: "4mb" }));
app.use(cookieParser());
app.use(sessionMiddleware);
app.use(csrfMiddleware);
app.use(siteLocals);
app.use(verifyCsrf);

app.use("/admin", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/admin", adminRouter);
app.use(siteRouter);

app.use((req, res) => {
  if (req.path.startsWith("/admin")) {
    return res.status(404).render("admin/notfound", { title: "页面不存在", section: "" });
  }
  res.status(404).render("404", { title: "页面不存在 · 观众" });
});

app.use((err, req, res, _next) => {
  console.error("[error]", err);
  if (req.path.startsWith("/admin/api/") || req.get("accept")?.includes("application/json")) {
    return res.status(500).json({ error: "服务器处理失败，请重试。" });
  }
  if (!res.locals.site) {
    return res.status(500).type("text/plain").send("服务器处理失败，请稍后重试。");
  }
  if (req.path.startsWith("/admin")) {
    return res.status(500).render("admin/error", { title: "服务器错误", section: "", message: config.prod ? "服务器处理失败，请稍后重试。" : err.message });
  }
  res.status(500).render("error", { title: "服务器错误", status: 500, message: config.prod ? "服务器处理失败，请稍后重试。" : err.message });
});

const server = app.listen(config.port, config.host, () => {
  console.log(`audience.ink dynamic site listening on http://${config.host}:${config.port}`);
});

function scheduledTick() {
  try {
    const changed = publishScheduled();
    if (changed) console.log(`[scheduler] 已发布 ${changed} 篇定时文章`);
  } catch (err) {
    console.error("[scheduler]", err.message);
  }
}
scheduledTick();

const sessionTimer = setInterval(() => {
  try { cleanupSessions(); } catch (err) { console.error("[session-cleanup]", err.message); }
}, 60 * 60 * 1000);
sessionTimer.unref();

const scheduleTimer = setInterval(scheduledTick, 60 * 1000);
scheduleTimer.unref();

function statsTick() {
  try {
    pruneVisitorDays(getThemeConfig().stats.retention_days);
  } catch (err) {
    console.error("[stats-cleanup]", err.message);
  }
}
statsTick();
const statsTimer = setInterval(statsTick, 6 * 60 * 60 * 1000);
statsTimer.unref();

function shutdown(signal) {
  console.log(`[shutdown] ${signal}`);
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
