import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import db, { audit, now } from "./db.js";
import { config, hashValue, randomToken } from "./config.js";
import { clientIp, ipHash, safeReturnTo } from "./util.js";

const SESSION_COOKIE = "blog_session";
const CSRF_COOKIE = "blog_csrf";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;

const attempts = new Map();

export function seedAdmin() {
  const count = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  if (count > 0) return;
  if (config.prod && !config.adminPassword) {
    throw new Error("数据库没有管理员，请先运行 scripts/import-admin-user.js 或设置 ADMIN_PASSWORD");
  }
  const password = config.adminPassword || "admin1234";
  if (!config.adminPassword) {
    console.warn("[auth] 未设置 ADMIN_PASSWORD，已创建本地开发账号 admin / admin1234，请尽快修改。");
  }
  const hash = bcrypt.hashSync(password, 12);
  const t = now();
  db.prepare(
    "INSERT INTO users (username, password_hash, created_at, password_changed_at) VALUES (?,?,?,?)",
  ).run(config.adminUsername, hash, t, t);
  console.log(`[auth] 已创建管理员 ${config.adminUsername}`);
}

function tooMany(key) {
  const list = (attempts.get(key) || []).filter((t) => Date.now() - t < WINDOW_MS);
  attempts.set(key, list);
  return list.length >= MAX_ATTEMPTS;
}

function recordFailure(key) {
  const list = (attempts.get(key) || []).filter((t) => Date.now() - t < WINDOW_MS);
  list.push(Date.now());
  attempts.set(key, list);
  if (attempts.size > 5000) attempts.clear();
}

export function login(req, res) {
  const key = ipHash(req);
  const returnTo = safeReturnTo(req.body?.returnTo || req.query?.returnTo || "/admin");
  if (tooMany(key)) {
    return res.status(429).render("admin/login", {
      title: "登录", error: "尝试过于频繁，请 15 分钟后再试。", username: "", csrf: res.locals.csrf, returnTo,
    });
  }
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  const ok = !!user && bcrypt.compareSync(password, user.password_hash);
  if (!ok) {
    recordFailure(key);
    audit("login_failed", { detail: username.slice(0, 40), ipHash: key });
    return res.status(401).render("admin/login", {
      title: "登录", error: "用户名或密码错误。", username, csrf: res.locals.csrf, returnTo,
    });
  }
  attempts.delete(key);
  const token = randomToken(32);
  const id = hashValue(token);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  db.prepare(
    `INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, last_seen_at, ip_hash, user_agent)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(id, user.id, csrf, now(), expires.toISOString(), now(), key, String(req.get("user-agent") || "").slice(0, 200));

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.prod,
    maxAge: SESSION_TTL_MS,
    path: "/",
  });
  audit("login", { userId: user.id, ipHash: key });
  return res.redirect(returnTo);
}

export function logout(req, res) {
  if (req.sessionId) db.prepare("DELETE FROM sessions WHERE id = ?").run(req.sessionId);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.redirect("/admin/login");
}

export function sessionMiddleware(req, res, next) {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
  const token = req.cookies?.[SESSION_COOKIE];
  req.user = null;
  req.sessionId = null;
  if (token) {
    const id = hashValue(token);
    const row = db.prepare(
      `SELECT s.id, s.csrf, s.expires_at, u.id AS uid, u.username
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    ).get(id, now());
    if (row) {
      req.user = { id: row.uid, username: row.username };
      req.sessionId = row.id;
      req.csrf = row.csrf;
      res.locals.currentUser = req.user;
      db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now(), row.id);
    }
  }
  res.locals.currentUser = req.user;
  next();
}

function ensureCsrfCookie(req, res) {
  let token = req.cookies?.[CSRF_COOKIE];
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token || "")) {
    token = randomToken(24);
    res.cookie(CSRF_COOKIE, token, {
      httpOnly: false,
      sameSite: "lax",
      secure: config.prod,
      maxAge: 2 * 60 * 60 * 1000,
      path: "/",
    });
    req.cookies[CSRF_COOKIE] = token;
  }
  return token;
}

export function csrfMiddleware(req, res, next) {
  const token = req.csrf || ensureCsrfCookie(req, res);
  req.csrf = token;
  res.locals.csrf = token;
  next();
}

export function verifyCsrf(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).host;
      if (host !== req.get("host")) return res.status(403).type("text").send("跨站请求被拒绝。");
    } catch {
      return res.status(403).type("text").send("跨站请求被拒绝。");
    }
  }
  const sent = req.get("x-csrf-token") || req.body?._csrf || "";
  if (!req.csrf || sent !== req.csrf) {
    return res.status(403).type("text").send("表单已过期，请刷新页面后重试。");
  }
  next();
}

export function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith("/api/") || req.xhr || req.get("accept")?.includes("application/json")) {
    return res.status(401).json({ error: "未登录" });
  }
  return res.redirect(`/admin/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
}

export function changePassword(req, res) {
  const current = String(req.body?.current_password || "");
  const nextPassword = String(req.body?.new_password || "");
  const confirm = String(req.body?.confirm_password || "");
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  const fail = (msg) => res.status(400).render("admin/account", {
    title: "账号与安全", error: msg, sessions: listSessions(req.user.id), csrf: res.locals.csrf,
  });
  if (!user || !bcrypt.compareSync(current, user.password_hash)) return fail("当前密码不正确。");
  if (nextPassword.length < 10) return fail("新密码至少 10 个字符。");
  if (nextPassword !== confirm) return fail("两次输入的新密码不一致。");
  const hash = bcrypt.hashSync(nextPassword, 12);
  db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(hash, now(), user.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").run(user.id, req.sessionId);
  audit("password_changed", { userId: user.id, ipHash: ipHash(req) });
  res.redirect("/admin/account?ok=1");
}

export function listSessions(userId) {
  return db.prepare(
    "SELECT id, created_at, last_seen_at, expires_at, user_agent FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC",
  ).all(userId);
}

export function revokeOtherSessions(req, res) {
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").run(req.user.id, req.sessionId);
  audit("sessions_revoked", { userId: req.user.id, ipHash: ipHash(req) });
  res.redirect("/admin/account?revoked=1");
}

export function cleanupSessions() {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
}

export const sessionCookieName = SESSION_COOKIE;
export const csrfCookieName = CSRF_COOKIE;
export { clientIp };
