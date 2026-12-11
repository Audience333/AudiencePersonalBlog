# 观众 · 动态博客（app）

Express + EJS + SQLite 的动态站点，替代 Hexo 静态生成。内容、页面、站点设置、友链、联系方式与评论保存后立即生效，不执行 `hexo generate`，也不需要重启服务。

## 目录

```text
app/
  server.js              应用入口、安全头、静态资源、错误处理
  server/                数据库、认证、内容、Markdown、评论、备份
  server/routes/         主站与后台路由
  views/                 EJS 模板（主站 + admin）
  public/css|js/         站点与后台样式/脚本
  scripts/               内容导入、管理员导入、部署、验收
  test/                  node:test 单元测试
  data/                  blog.db、上传文件、备份（gitignored）
```

字体、图片和旧站前缀资源通过 `SITE_DIR/source` 提供；生产为 `/srv/blog/source`。

## 本地运行

```bash
cd app
npm install
cp .env.example .env   # 如无 .env.example，可参考下方变量
npm run import         # 从 ../source 导入 Hexo 内容（可重复执行，默认跳过已存在项）
npm start
```

默认监听 `127.0.0.1:3001`：主站 `/`，后台 `/admin`。

### 环境变量

```text
NODE_ENV=production          # 生产必须，启用安全 Cookie 与错误隐藏
PORT=3001
HOST=127.0.0.1
SITE_URL=https://audience.ink
SITE_DIR=/srv/blog           # 包含 source/fonts、source/img、source/sw.js
HEXO_SOURCE=/srv/blog/source # 一次性导入来源，也用于后续增量导入
BLOG_DB=/srv/blog/app/data/blog.db
SESSION_SECRET=<至少 32 字符随机值>
ADMIN_USERNAME=admin
TRUST_PROXY=1                # Caddy 反代时启用
WALINE_DB=                   # 仅迁移旧评论时临时指定
```

生产环境若数据库没有管理员，启动会失败；可先运行 `node scripts/import-admin-user.js` 复用旧后台密码，或临时提供 `ADMIN_PASSWORD`。

## 内容与评论

- 文章状态：草稿、已发布、定时、回收站；草稿不出现在公开页面、RSS、Sitemap 与搜索中。
- 已发布文章编辑时，自动保存只保存在本机；点击“更新线上”才替换公开版本。
- Markdown 导入支持 Front Matter、未知字段保留、slug 冲突提示和相对图片警告；无 Front Matter 时优先读取正文 H1，其次使用文件名，并自动修复乱码文件名与 GBK/UTF-8 编码；导入只填入编辑器，不保存、不发布。
- 草稿可以修改 slug；已发布文章锁定 slug，避免旧链接失效。“保存草稿”和“发布”使用独立字段，避免状态被覆盖。
- 页脚支持两个备案号：工信部备案号与公安备案号。公安备案号可自动生成公安部查询链接，也可在后台填写自定义链接；留空则不显示。
- 文章支持封面图、正文图片和图片说明：`![alt](url "说明")` 会渲染为带图注的图；编辑器可打开图片选择器、上传新图，或直接粘贴/拖放图片，首页卡片与精选区会自动使用封面或正文首图作为缩略图。
- 文章可导出 `.md`，与导入共用序列化规则。
- 评论存入 `comments` 表，服务端渲染，支持无 JavaScript 表单提交、回复树、垃圾标记与软删除。
- 评论迁移：`WALINE_DB=/path/waline.sqlite npm run import -- --comments`，使用 `legacy_id` 保证重复执行不重复导入。

## 测试与验收

```bash
npm test                 # 24 项单元测试：Markdown 消毒/图注、导入编码/标题、slug、内容、缩略图、评论树、定时发布、备案链接
BASE_URL=http://127.0.0.1:3001 ADMIN_USERNAME=admin ADMIN_PASSWORD=... node scripts/smoke.js
```

`smoke.js` 覆盖登录、CSRF、后台页面、预览、MD 导入、草稿改 slug、发布、评论、审核、图片上传/图注/封面/缩略图、设置即时生效、两个备案号、备份与清理，共 57 项。`prod-verify.mjs` 对线上 HTTPS 页面、资源、安全头与评论写入做 29 项检查。它们会创建并删除验收数据，建议只在测试或预发布环境运行。

## 生产部署（阿里云 ECS）

当前部署结构：

```text
/srv/blog/app        应用与依赖
/srv/blog/source     字体、图片、导入来源
/srv/blog/app/data   blog.db、uploads、backups
/etc/systemd/system/blog.service
Caddy: audience.ink / admin.audience.ink → 127.0.0.1:3001
```

首次或升级部署：

```bash
# 本地打包（排除 node_modules/data/.env）
tar -czf audience-app.tar.gz -C app --exclude=node_modules --exclude=data --exclude=.env .
scp -i key audience-app.tar.gz deploy-server.sh blog.service root@host:/tmp/
ssh root@host "bash /tmp/deploy-server.sh"
```

脚本会先备份 `/srv/blog`，安装依赖，生成仅 root 可读的 `.env`，导入内容与旧管理员密码，运行测试并重启 `blog.service`。

### Caddy 切换与回滚

切换前备份 `Caddyfile`，然后用 `caddy validate` 验证并 `systemctl reload caddy`。回滚时恢复 Caddyfile 即可回到旧静态站；旧站、旧后台和 Waline 服务在观察期内保持运行。

### 备份

- 后台「备份与记录」生成 `VACUUM INTO` 的 SQLite 快照，可下载与删除。
- 媒体文件需随服务器目录备份；建议定期打包 `/srv/blog/app/data`。
- 恢复数据库前停止 `blog.service`，替换 `blog.db`（同时处理 `-wal/-shm`）后启动并检查登录、文章与评论。

## 安全要点

- 会话使用 HttpOnly + SameSite=Lax Cookie；生产 HTTPS 下 Secure 生效。
- CSRF token 双重校验，POST 同时检查 Origin。
- 登录与评论均有限流；登录失败不区分账号是否存在。
- 后台预览与主站共用 Markdown 白名单消毒；CSP 禁止内联脚本与外部脚本。
- 上传仅接受位图，校验真实图片尺寸；SVG 默认拒绝；被引用媒体不能直接删除。
- 生产凭据只写入服务器 `.env`，权限 600，不进入 Git 或文档。
