# 博客优化拓展方案（Roadmap）

> 更新于 2026-11-16。本文档为最终方案存档，实施进度以 git 提交为准。

## 现状

- 技术栈：Hexo 8.1.2 + butterfly 5.7.2，独立仓库 `E:\hexo-blog`
- 内容：6 篇文章（3 作品 + 3 文章）+ 3 个页面（关于 / 资源库 / 友链）
- 导航：首页 / 归档 / 资源库 / 友链 / 关于

## 核心约束

1. 全自托管在自有阿里云 ECS，不依赖 GitHub
2. 域名已备案，直接走 HTTPS（Caddy 自动签发）
3. 评论用 Waline，管理后台自建

## 总体架构

```
阿里云 ECS（已备案，Caddy 统一 HTTPS）
├─ audience.ink         → /srv/personal-blog/public   主站（Hexo 静态产物）
├─ admin.audience.ink   → 自建管理后台（Node 服务）
└─ comment.audience.ink → Waline 评论（Docker 容器，本机 SQLite/MySQL）
```

## 功能清单

### P0 · 核心功能（优先）

| 功能 | 方案 |
| --- | --- |
| 评论 | Waline 自托管：访客填昵称+邮箱即可评论、免审核、即时发布；管理员后台可删除 |
| 站内搜索 | butterfly `local_search` + `hexo-generator-searchdb` |
| 字数统计/阅读时长 | `hexo-wordcount` |
| RSS 订阅 | `hexo-generator-feed` |
| Sitemap + robots.txt | `hexo-generator-sitemap` + `source/robots.txt` |

### P1 · 数据与视觉

| 功能 | 方案 |
| --- | --- |
| 访客统计 | butterfly 内置 `busuanzi`（不蒜子） |
| 首页封面/横幅 | `index_img` / `default_top_img` |
| 打字机副标题 | butterfly `subtitle.effect` |
| 作品展示卡片 | 作品配封面图 + 简介卡片 |
| 文章过时提示 | butterfly `noticeOutdate` |

### P2 · 工程化

| 功能 | 方案 |
| --- | --- |
| 自建管理后台 | Node 服务，功能 A–G（见下） |
| 生产部署 | 本地构建 + rsync/scp，或服务器端构建；Caddy 托管静态 |
| 图床 | 阿里云 OSS 或本机存储 |

## 自建管理后台规格（A–G）

- **A 内容管理**：文章/作品/资源库/友链/静态页增删改；Markdown 分屏预览、草稿箱、置顶、定时发布、分类标签、封面图、摘要
- **B 评论管理**：访客昵称+邮箱即时评论、免审核；管理员查看并删除（单条/批量）
- **C 媒体库**：图片上传、分类、压缩、复用
- **D 站点设置**：站名/简介/格言/头像、导航、社交链接、主题开关（表单式，不手写 YAML）
- **E 数据看板**：PV/UV、文章阅读量、评论数、热门文章
- **F 发布与运维**：保存即重新生成、一键全量构建、构建日志、备份/还原
- **G 账号**：单一管理员登录，无多角色

## 部署方式

- 首次上线：本地 `hexo generate` → rsync/scp `public/` 到服务器
- 日常更新：管理后台直接编辑服务器上的 Markdown → 保存即重新生成
- 备份：服务器 `source/` 本地 git 仓库或定期 tar，不推外部平台

## 决策汇总

| 决策项 | 结论 |
| --- | --- |
| 评论系统 | Waline，自托管，免审核，邮箱必填 |
| 管理后台 | 自建，单管理员，A–G 功能 |
| 运行方式 | 全自托管，不依赖 GitHub，已备案 HTTPS |
| 部署 | 本地/服务器构建 + rsync，Caddy 托管静态 |
| 明暗模式 | 关闭（不提供切换） |

## 实施顺序

P0（评论+搜索+字数+RSS+SEO）→ P1（视觉+统计）→ P2（自建后台+部署+图床）。
其中 P2 的自建后台先做最小版 A（内容管理），再逐项补 B/C/E/F。
