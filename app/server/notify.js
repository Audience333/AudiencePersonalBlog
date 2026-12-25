import { config } from "./config.js";
import { postPath } from "./util.js";

// 可选的新评论通知：配置 COMMENT_NOTIFY_URL 后异步 POST JSON，不阻塞评论提交。
// 可用于 ntfy / Server酱 / 自建 Webhook；如需鉴权可再配置 COMMENT_NOTIFY_TOKEN（Authorization: Bearer）。
export function notifyNewComment(comment, post) {
  const url = String(process.env.COMMENT_NOTIFY_URL || "").trim();
  if (!url) return;
  const postUrl = `${config.siteUrl}${postPath(post)}`;
  const text = `新评论来自 ${comment.nick} · ${post.title}\n${String(comment.body || "").slice(0, 200)}\n${postUrl}`;
  const payload = {
    title: "博客有新评论",
    text,
    content: text,
    nick: comment.nick,
    post: post.title,
    url: postUrl,
    comment: comment.body,
  };
  const headers = { "Content-Type": "application/json" };
  const token = String(process.env.COMMENT_NOTIFY_TOKEN || "").trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  fetch(url, { method: "POST", headers, body: JSON.stringify(payload) })
    .then((res) => {
      if (!res.ok) console.error(`[notify] webhook HTTP ${res.status}`);
    })
    .catch((err) => console.error("[notify] webhook failed:", err.message));
}
