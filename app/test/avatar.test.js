import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audience-avatar-test-"));
process.env.BLOG_DB = path.join(tmp, "test.db");
process.env.SESSION_SECRET = "x".repeat(48);
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.NODE_ENV = "test";

const { default: db } = await import("../server/db.js");
const { avatarUrlFor, isBlockedAddress, normalizeAvatarUrl } = await import("../server/avatar.js");
const { DEFAULTS } = await import("../server/settings.js");

test.after(() => {
  try { db.close(); } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("友链头像地址规范化", () => {
  assert.equal(normalizeAvatarUrl("  https://example.com/avatar.png  "), "https://example.com/avatar.png");
  assert.equal(normalizeAvatarUrl("//example.com/avatar.png"), "https://example.com/avatar.png");
  assert.equal(normalizeAvatarUrl("/img/avatar.jpg"), "/img/avatar.jpg");
  assert.equal(normalizeAvatarUrl("javascript:alert(1)"), "");
  assert.equal(normalizeAvatarUrl("data:image/svg+xml;base64,PHN2Zz4="), "");
  assert.equal(normalizeAvatarUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
});

test("远程友链头像走本地代理并带版本参数", () => {
  const link = { id: 7, avatar: "https://example.com/a.png" };
  const proxied = avatarUrlFor(link);
  assert.match(proxied, /^\/img\/avatar\/7\?v=[0-9a-f]{10}$/);
  assert.notEqual(avatarUrlFor({ ...link, avatar: "https://example.com/b.png" }), proxied);
  assert.equal(avatarUrlFor({ id: 7, avatar: "/img/local.png" }), "/img/local.png");
  assert.equal(avatarUrlFor({ id: 7, avatar: "" }), "");
});

test("头像代理拒绝内网与保留地址", () => {
  assert.equal(isBlockedAddress("127.0.0.1"), true);
  assert.equal(isBlockedAddress("10.0.0.8"), true);
  assert.equal(isBlockedAddress("192.168.1.10"), true);
  assert.equal(isBlockedAddress("169.254.169.254"), true);
  assert.equal(isBlockedAddress("::1"), true);
  assert.equal(isBlockedAddress("fd00::1"), true);
  assert.equal(isBlockedAddress("::ffff:127.0.0.1"), true);
  assert.equal(isBlockedAddress("8.8.8.8"), false);
  assert.equal(isBlockedAddress("1.1.1.1"), false);
});

test("站点默认标题已更新", () => {
  assert.equal(DEFAULTS.title, "Au's Blog");
});

test("友链头像字段保存后可被模板读取", () => {
  const info = db.prepare("INSERT INTO link_groups (name, description, sort) VALUES (?,?,?)")
    .run("测试分组", "", Date.now());
  const link = db.prepare("INSERT INTO links (group_id,name,url,avatar,description,sort) VALUES (?,?,?,?,?,?)")
    .run(Number(info.lastInsertRowid), "测试友链", "https://example.com", normalizeAvatarUrl("https://example.com/a.png"), "", Date.now());
  const row = db.prepare("SELECT * FROM links WHERE id=?").get(Number(link.lastInsertRowid));
  assert.equal(row.avatar, "https://example.com/a.png");
  assert.match(avatarUrlFor(row), /^\/img\/avatar\/\d+\?v=/);
});
