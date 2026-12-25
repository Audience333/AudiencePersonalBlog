# Au's Blog

> **2026-12-09 更新**：主站已迁移为 `app/` 下的 **Express + EJS + SQLite 动态站点**，文章、设置和评论保存后立即生效，不再执行 Hexo 构建。运行与部署说明见 `app/README.md`。本文以下 Hexo 部署、旧后台和 Waline 章节仅作为回滚参考。

个人博客。从自研 Three.js「莱茵档案终端」（Vite + Node + SQLite）迁移到 **Hexo 8 + 自研「终端档案」主题**，配套**自建管理后台** + **Waline 评论**，全部自托管在阿里云 ECS（不依赖 GitHub）。

> 本文是项目交接/上手文档。更细的 Claude Code 记忆在
> `C:\Users\Audience\.claude\projects\E--PersonalBlog\memory\`（deploy-workflow.md、hexo-blog-migration.md）。

## 当前状态（2026-11-17）

线上三个服务全部上线，管理后台 A–G 功能全部完成：

| 地址 | 服务 | 技术 |
| --- | --- | --- |
| https://audience.ink | 主站（Hexo 静态） | Hexo 8.1.2 + 自研主题 `themes/butterfly` |
| https://comment.audience.ink | 评论 | Waline（@waline/vercel + SQLite） |
| https://admin.audience.ink | 管理后台 | Node + Express + better-sqlite3 |

**剩余可选**：OSS 图床（需 AccessKey）、PV/UV 统计（busuanzi 或自建）、管理员密码建议更换。

## 仓库 / 目录

| 路径 | 说明 |
| --- | --- |
| `E:\hexo-blog` | 本仓库（Hexo 博客，git，main 分支） |
| `E:\blog-admin` | 管理后台（独立 git 仓库，main 分支） |
| `E:\PersonalBlog` | 旧站（Three.js，已下线，仅作数据/参考） |

内容：6 篇文章（3 作品 + 3 文章）+ 3 页面（关于/资源库/友链）+ 3 条友链。
关键文件：`source/_posts/*.md`（文章）、`source/_data/link.yml`（友链）、`source/_data/contact.yml`（联系方式）、`source/fonts/`（MiSans 分片）、`_config.yml` / `_config.butterfly.yml`（配置）、`themes/butterfly/`（自研主题，勿删）、`source/sw.js`（清理旧站 SW 用，勿删）、`ROADMAP.md`（优化方案）。

## 主题：首页重构（2026-11-17）

- **设计基准**：`E:\PersonalBlog\audience-ink-frontend-spec.md`。0.5px 细线、12px 卡片圆角、单一紫色强调色 `#534AB7`、字号 10–24px、字重仅 400/500。
- **响应式宽度**：容器基础 980px，随视口按 `90vw` 流式加宽，2560 屏封顶 1920px；侧栏 196–240px。≥1500px 时首页 Hero 左右分栏、文章列表双列；正文始终限制 700px 可读行宽并居中。
- **位置**：`themes/butterfly/`。Hexo 会优先加载 `themes/<主题名>`，因此它覆盖了 npm 依赖 `hexo-theme-butterfly`。
- **为什么还叫 butterfly**：管理后台的「站点设置」与备份逻辑写死了 `_config.butterfly.yml`。保留这个目录名和配置文件名，后台的站名、副标题、简介、作者、头像、备案号继续生效。
- **依赖**：模板用 EJS，需要 `hexo-renderer-ejs`（已加入 `package.json`）。首次部署要执行一次 `npm install`。
- **字体**：`source/fonts/` 内置 MiSans 4.003 的 regular(400) / demibold(500) 分片，按字符加载；不依赖外部字体 CDN。全量约 14MB，首次部署会稍慢。
- **页面**：首页 Hero + 最新文章、归档、文章详情（目录/字数/阅读时长/版权/Waline）、关于/资源库、友链、栏目与标签页；所有页面共用同一套侧栏卡片。
- **交互**：右上角搜索图标或 `/` 打开站内检索（读取 `search.xml`），`Esc` 关闭；无入场动画、无阴影、无渐变、无位移动画。
- **数据**：联系方式来自 `source/_data/contact.yml`（后台「联系」页可增删改）；友链仍来自 `source/_data/link.yml`（后台「友链」页）。
- **注意**：视觉常量在 `themes/butterfly/source/css/audience.css` 的 `:root`；备案号在后台「设置」页填写，留空则页脚不显示。

## 生产部署（阿里云 ECS）

- **服务器**：`root@47.117.109.130`（已备案），SSH 私钥 `E:\PersonalBlog\audience.pem`（无密码，gitignored）。
- 本地 Git Bash 有 `ssh`/`scp`，**无 rsync**；服务器有 rsync。

### 服务器上的目录与服务

| 目录 / 服务 | 用途 | systemd | 端口 |
| --- | --- | --- | --- |
| `/srv/hexo-blog` | 主站（source + public + node_modules） | 无（Caddy 直接托管） | — |
| `/srv/admin` | 管理后台 | `admin.service` | 3000 |
| `/srv/waline` | 评论 | `waline.service` | 8360 |
| `/srv/personal-blog` | 旧站（回滚后路，仍在跑） | `personal-blog.service` | 4321 |

- Caddy 配置：`/etc/caddy/Caddyfile`（改动前先备份，`caddy validate` + `systemctl reload caddy`）。
- 备份：`/srv/admin/backups/`（管理后台「备份」页生成）、`/etc/caddy/Caddyfile.bak.*`。

Caddy 反代规则（现状）：
```
audience.ink         → root /srv/hexo-blog/public + file_server
comment.audience.ink → reverse_proxy 127.0.0.1:8360
admin.audience.ink   → reverse_proxy 127.0.0.1:3000
```

### 部署流程

**博客内容/配置（本地 → 服务器）**：
```bash
cd /e/hexo-blog
npx hexo generate
tar -czf /tmp/hexo-deploy.tar.gz _config.yml _config.butterfly.yml package.json package-lock.json scaffolds source public themes ROADMAP.md README.md
scp -i /e/PersonalBlog/audience.pem /tmp/hexo-deploy.tar.gz root@47.117.109.130:/tmp/
ssh -i /e/PersonalBlog/audience.pem root@47.117.109.130 \
  "tar -xzf /tmp/hexo-deploy.tar.gz -C /srv/hexo-blog && cd /srv/hexo-blog && npm install --no-audit --no-fund && chown -R personalblog:personalblog /srv/hexo-blog"
```

> 首次部署自研主题必须带上 `themes/` 并执行 `npm install`（安装 `hexo-renderer-ejs`）；之后只改文章/样式时也建议保留 `themes`，否则服务器会回退到 npm 里的旧 butterfly。

**管理后台（本地 → 服务器）**：
```bash
cd /e/blog-admin
tar -czf /tmp/blog-admin.tar.gz package.json package-lock.json server web .npmrc
scp -i /e/PersonalBlog/audience.pem /tmp/blog-admin.tar.gz root@47.117.109.130:/tmp/
ssh -i /e/PersonalBlog/audience.pem root@47.117.109.130 \
  "tar -xzf /tmp/blog-admin.tar.gz -C /srv/admin && cd /srv/admin && npm install && systemctl restart admin.service"
```

日常更新更简单：**直接用管理后台写文章/改设置，保存即自动构建**，无需本地参与。

## 管理后台

- 登录：`admin`，密码在服务器 `/srv/admin/.env`（`ADMIN_PASSWORD`）。
- 功能（A–G）：看板、文章（增删改+草稿+分屏预览）、评论（查看/删除）、友链表单、页面编辑、站点设置、媒体库、备份、构建。
- 代码：`E:\blog-admin`（`server/` 后端、`web/` 前端 vanilla JS、`marked` 本地预览）。
- 关键依赖：express、better-sqlite3（**锁定 13.0.3**）、bcryptjs、jsonwebtoken、gray-matter、yaml（保注释）、multer、marked。

## 密钥 / 账号位置（不要提交到 git）

| 密钥 | 位置 |
| --- | --- |
| 管理后台登录密码 | `/srv/admin/.env` → `ADMIN_PASSWORD` |
| 管理后台 JWT 密钥 | `/srv/admin/.env` → `JWT_SECRET` |
| Waline 管理员 token | `/srv/waline/.env` → `JWT_TOKEN` |

## 注意事项 / 坑（务必先读）

1. **服务器在国内（阿里云）**：装 better-sqlite3 等原生模块必须走 npmmirror 镜像，否则 GitHub 预编译包下载失败、编译也失败。`.npmrc`（`/srv/admin`、`/srv/hexo-blog`）已配 `registry.npmmirror.com` + `dist-url`。
2. **服务器无 Docker**：Waline 用 Node 方式部署（`node node_modules/@waline/vercel/vanilla.js` + systemd）。
3. **旧站 Service Worker 缓存**：老访客普通窗口可能还显示旧站；`source/sw.js` 是清理 SW（自愈）。用户自己可 Ctrl+Shift+R 或 DevTools → Application → Service Workers → Unregister。
4. **内容有两份，注意同步**：本地 git（`E:\hexo-blog`，版本控制）和服务器（`/srv/hexo-blog/source`，管理后台直接编辑、也是线上实际内容）。**用管理后台写的内容不会自动回本地 git**，需要时把服务器 `source/` 拉回本地再 commit（或本地写 + scp 部署）。
5. **旧站 git 树永久 dirty**：`/srv/personal-blog` 有行尾噪声，**不要在那 `git pull`**，用 scp。
6. **别误删**：`source/sw.js`、`source/_data/link.yml`、线上 `/srv/waline/data/waline.sqlite`（评论数据）。
7. **测试中文用 Node fetch**：从 Git Bash 用 `curl -d` 发中文会按 GBK 编码造成乱码；用 `node --input-type=module -e '…fetch…'` 保证 UTF-8。
8. **备份的 tar**：本地 Windows 的 tar 会把 `E:` 当远程主机，备份功能只在服务器 Linux 上验证；媒体库上传的图片需「构建」后才在站点可访问。
9. **回滚**：新站出问题，把 `/etc/caddy/Caddyfile` 的 `audience.ink` 改回 `reverse_proxy 127.0.0.1:4321` 并 reload 即可回到旧站（旧站服务仍在跑）。

## 下一步 / 待办

- [ ] 管理员密码更换（当前在 `/srv/admin/.env`）
- [ ] 图床接阿里云 OSS（需 AccessKey；当前媒体库是服务器本机存储）
- [ ] PV/UV 看板（busuanzi 或自建计数）
- [ ] 旧站下线清理（`personal-blog.service` 停用 + 删 `/srv/personal-blog`，确认新站稳定后再做）
- [ ] 若长期用管理后台写内容，建立「服务器 source → 本地 git」的同步习惯
