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
COMMENT_NOTIFY_URL=          # 可选：新评论 Webhook 地址（JSON POST，如 ntfy / 自建通知）
COMMENT_NOTIFY_TOKEN=        # 可选：Webhook 鉴权 Bearer Token
UPLOAD_DIR=                  # 可选：覆盖媒体上传目录（默认 app/data/uploads）
BACKUP_DIR=                  # 可选：覆盖备份目录（默认 app/data/backups）
WEATHER_CITY=成都            # 可选：天气组件的环境变量默认值（后台「侧栏与组件」可覆盖）
WEATHER_LAT=30.5728          # 可选：天气组件纬度默认值
WEATHER_LON=104.0668         # 可选：天气组件经度默认值
```

生产环境若数据库没有管理员，启动会失败；可先运行 `node scripts/import-admin-user.js` 复用旧后台密码，或临时提供 `ADMIN_PASSWORD`。

## 内容与评论

- 文章状态：草稿、已发布、定时、回收站；草稿不出现在公开页面、RSS、Sitemap 与搜索中。
- 已发布文章编辑时，自动保存只保存在本机；点击“更新线上”才替换公开版本。页面上的“保存到本机”和 Ctrl/Cmd+S 不会改变公开状态；需要下线时，在状态下拉选择“草稿（不公开）”后点击“设为不公开”并确认。
- 上传图片自动校验并按 320 / 640 / 960 / 1280 / 1600 宽度生成 WebP 缩略图，前台输出 `srcset`、宽高与懒加载；历史图片可执行 `npm run migrate:optimize` 补齐缩略图、拆分旧合并标签并整理文案（幂等，可重复执行）。
- Markdown 导入支持 Front Matter、未知字段保留、slug 冲突提示和相对图片警告；无 Front Matter 时优先读取正文 H1，其次使用文件名，并自动修复乱码文件名与 GBK/UTF-8 编码；导入只填入编辑器，不保存、不发布。
- 草稿可以修改 slug；已发布文章锁定 slug，避免旧链接失效。“保存草稿”和“发布”使用独立字段，避免状态被覆盖。
- 页脚支持两个备案号：工信部备案号与公安备案号。公安备案号可自动生成公安部查询链接，也可在后台填写自定义链接；留空则不显示。
- 文章支持封面图、正文图片和图片说明：`![alt](url "说明")` 会渲染为带图注的图；编辑器可打开图片选择器、上传新图，或直接粘贴/拖放图片，首页卡片与精选区会自动使用封面或正文首图作为缩略图。
- 文章页提供代码块语言标签与一键复制、正文图片灯箱、阅读进度条、回到顶部、目录当前章节高亮、相关阅读（同标签/同栏目）、评论数与“随机一篇”入口。
- 作品类文章支持结构化字段（技术栈、项目状态、在线体验、源码、封面替代文本），在文章页显示作品面板与操作按钮；首页/列表取消无勾选时的假“精选”，并提供“全部文章 →”入口。
- 后台：草稿/新文章可自定义 slug（发布后锁定提示）；站点设置导航改为行编辑，头像/默认分享图/站点图标支持从媒体库选择；备份支持“数据库 + 媒体”完整 `tar.gz`；历史版本可查看并恢复；评论邮箱默认掩码显示。
- 页面体验：首页无精选时自动把最新文章作为 Lead 头条卡片；≥1280px 文章列表双列；非文章页扁平页头；归档改为紧凑时间轴；友链页改为卡片网格；资源库列表自动增强为资源卡片；文章开头与标题完全相同的标题/首段自动去重。
- 此刻卡片（侧栏）：实时时钟 + 天气（服务端 `/api/weather` 优先 Open-Meteo、回退 wttr.in，进程缓存 15 分钟）+ 档案电台。电台默认使用浏览器 Web Audio 实时合成 3 首环境音乐（不需要音频文件），也可在后台「站点设置 → 音乐播放器」按行配置自定义歌单（`歌名 | 音频地址 | 可选封面`，音频需 https 或站内 `/` 路径）。
- 统计：文章阅读量（`post_views`）与站点浏览/访客（`site_daily` 按日聚合 + 匿名 HMAC 访客标识，不落库原始 IP）；文章页显示阅读量，页脚显示累计浏览，后台文章列表与概览显示阅读数据。
- 长文阅读：浮动「目录」按钮打开当前文章 H2/H3 列表；移动端文章页侧栏只保留“此刻/电台”卡片，隐藏其余侧栏卡片。
- **后台可配置化（`theme_config`）**：站点设置拆分为 8 个页签——基础信息、首页、侧栏与组件、阅读页、页面与页脚、外观、统计、高级。可配置首页 Hero/头条模式/每页数/双列断点/区块标题/卡片字段，侧栏卡片顺序与显隐/文章页侧栏、此刻卡片（时钟/天气/电台/歌单与音量）、文章页封面高度/目录阈值/相关阅读/进度条/回到顶部/灯箱/代码复制/阅读量/更新日期/评论入口/版权、归档与友链/资源库展示、页脚链接排序与显隐、4 套安全配色与圆角/行宽/容器宽度、统计开关与保留天数；高级页签支持导出/导入/恢复默认 JSON 配置。配置经 `server/theme-config.js` 校验、深合并、缓存并写审计日志，缺省值与当前线上一致；非法值拒绝且不覆盖原配置。导入/重置/保存后前台立即生效，天气地点变化会清空天气缓存。
- 文章可导出 `.md`，与导入共用序列化规则。
- 评论存入 `comments` 表，服务端渲染，支持无 JavaScript 表单提交、回复树、垃圾标记与软删除。评论邮箱为选填且不公开；后台评论页会显示新评论计数，配置 `COMMENT_NOTIFY_URL` 可收到外部 Webhook 通知。
- 评论迁移：`WALINE_DB=/path/waline.sqlite npm run import -- --comments`，使用 `legacy_id` 保证重复执行不重复导入。

## 测试与验收

```bash
npm test                 # 51 项单元测试（含主题配置默认值/校验/合并/导入重置/侧栏计划）
BASE_URL=http://127.0.0.1:3001 ADMIN_USERNAME=admin ADMIN_PASSWORD=... node scripts/smoke.js
```

`smoke.js` 覆盖登录、CSRF、后台页面、预览、MD 导入、草稿改 slug、发布、已发布文章保存草稿不下线、评论（含邮箱选填）、评论审核、版本恢复、结构化作品字段、JSON-LD、图片上传/缩略图/响应式属性、8 个设置页签保存/非法配置拒绝/配置导出、首页自定义标题与头条/此刻电台、侧栏显隐与卡片顺序、外观配色变量、归档时间轴、资源库卡片容器、数据库与完整备份、随机文章与清理，共 93 项。`prod-verify.mjs` 对线上 HTTPS 页面、资源、安全头、SEO/JSON-LD、代码复制、阅读量累加、重复标题去除、友链卡片网格、归档时间轴、天气接口与评论写入做检查。它们会创建并删除验收数据，建议只在测试或预发布环境运行；线上评论验收后可用 `node scripts/cleanup-prod-comment.js <MARKER>` 清理。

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
