# 抖音 Web 接口迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 amagi 更新到 `edd8764311e8ac90d5db816bd7148c1b84c71530`，让抖音已有扩展解析优先使用 Web 能力，保留必要的 App 回退，并验证消费结果。

**Architecture:** 保留现有配置字段与抖音解析、评论、渲染流程，在数据获取边界选择移动 Web、普通 Web 和 App。详情补充保留普通 Web 的高码率、音轨及文章正文；评论与回复使用相同请求模式，沿用既有多图和 Live Photo 消费逻辑。

**Tech Stack:** TypeScript、amagi v7、Vitest、pnpm、Vite。

**Spec:** 用户本次请求与仓库 `AGENTS.md`。

## Global Constraints

- amagi 子模块必须固定到 `edd8764311e8ac90d5db816bd7148c1b84c71530`。
- 仅迁移抖音；沿用 `laboratory.douyinApp` 字段，避免配置迁移与无关重构。
- amagi、richtext 按源码依赖使用，不单独构建；不得手改子模块生成类型。
- Cookie、签名凭据、设备身份不进入日志、测试快照或提交。
- 真实接口验证与离线回归分别记录；平台返回的评论集合差异不能宣称逐条一致。

## Review Focus

- 移动 Web 作品缺少码率或音轨：普通 Web 补充数据，仍能选择可播放源。
- 限时日常、空详情或错误作品 ID：有限回退，成功响应必须对应目标作品。
- Web 评论缺少用户字段、缩略图：多图和 Live Photo 保留，缺失字段不使渲染崩溃。
- Web/App 评论排序不同：以共同 CID 比较内容，一级评论和回复模式一致。
- 未配置 App 签名地址：Web 能力可开启，App 回退才依赖签名服务。

---

### Task 1: 更新依赖与详情获取

**Files:** `packages/amagi`、core 的 `vite.config.ts` / `vitest.config.ts` / `tsconfig.json`、`src/platform/douyin/content/work.ts`、`douyin.ts`、`types.ts`、`test/douyin-api-consumers.test.ts`。

**Interfaces:** 消费 amagi `web.work({ aweme_id, request_mode })`、`web.slidesInfo({ aweme_id })`、`app.webCookieWork({ aweme_id })`、`app.work({ aweme_id })`；输出供既有解析器使用的完整作品详情。

- [x] 增加 Web 返回贴字、日常标记和可播放视频的消费者测试，确认旧 App 优先逻辑失败。
- [x] 实现移动 Web 优先、普通 Web 媒体补充、可用凭据的 App 回退，验证空详情和 ID 不匹配。
- [x] 运行详情、画质、图集、文章及推送消费者回归，期望全部通过。

### Task 2: 评论、分享口令与配置入口

**Files:** `content/comments.ts`、评论获取边界、`share/shareCommand.ts`、`apps/tools.ts`、相关 core 测试、WebUI 实验室依赖规则及文案、`guide/configuration.mdx`。

**Interfaces:** 评论及回复通过 `request_mode: 'web-mobile'` 获取，失败时按现有配置回退 App；分享口令优先使用 amagi 已验证的匿名兑换，保留原签名口令回退。

- [x] 增加移动 Web 一级评论与回复多图、Live Photo、失败回退的测试，确认旧接口选择失败。
- [x] 移植接口选择，修正可选用户与图片字段的消费，验证媒体和富文本结果。
- [x] 增加无签名配置可启用能力的测试，移除对应签名必填依赖并同步说明。
- [x] 运行评论、口令、配置验证回归，期望全部通过。

### Task 3: 端到端一致性与项目检查

**Files:** core 的接口集成测试与可重复的实网验证脚本。

**Interfaces:** 使用真实 amagi SDK、公开作品 ID、可用的本地配置；仅输出检查结果，不输出凭据或整份响应。

- [x] 用真实 SDK 的受控 HTTP 响应验证 Web/App 两条路径的解析、媒体、评论和回退结果。
- [x] 对公开视频、图集、合辑和带图评论执行实网验证，按作品 ID、共同 CID、媒体形态记录一致性及限制。
- [x] 执行 `pnpm lint`、`pnpm format:check`、core 全量 Vitest、`pnpm build:core` 与 Web 构建，记录实际结果。
- [x] 检查最终 diff 与子模块状态，确认没有生成产物或敏感数据进入改动。

**实网对比记录（2026-12-08）：**

- 视频 `7713778196202668709`：移动 Web、桌面 Web、App 均返回目标作品；视频码率项分别为 4、11、1，Web 双模式合并保留桌面 Web 的 11 项和移动 Web 的扩展字段。
- 图集 `7712002071218368953`：三端均为 2 张 `clip_type=5` 实况图，均有 2 条动态视频；移动 Web 与 App 返回相同的 2 条贴字，桌面 Web 没有贴字。
- 合辑 `7715663111840524175`：三端均有 6 张，clip 类型为 `[4,4,4,4,4,2]`，5 条动态视频；移动 Web 与 App 返回相同的 4 条贴字，桌面 Web 没有贴字。
- 文章 `7613245291227090185`：三端都返回 `aweme_type=163` 与 `article_info`。本次实网脚本只核对字段存在；正文与头图优先级由受控 SDK 集成测试验证。
- 评论作品 `7713485319828411882`：移动 Web 与 App 各返回 5 条，集合和顺序不同；共同的 3 个 CID 正文哈希相同。两端图片数为 17 与 15，本样本没有 Live Photo。共同首条评论各取 3 条回复，CID 与顺序一致。
- 实网校验按共同 CID 对比；不据此宣称评论列表完全一致。多图/Live Photo 消费由受控 SDK 集成测试覆盖。

**验证结果：**

- 抖音与 amagi 相关定向 Vitest：7 个文件、140 项通过（2026-12-09 复跑）。
- core 全量 Vitest：45 个文件、648 项中 645 项通过；统计海报的 3 项因仓库缺少 `ktr/template/statistics/{group,global}/data` mock 目录而失败，其他测试通过（2026-12-09 复跑）。
- `pnpm --filter karin-plugin-kkk exec tsc --noEmit --pretty false`、`pnpm --filter docs run types:check`、`pnpm lint`、`pnpm build:core`、`pnpm --filter web run build` 均成功。Lint 有既存 React 警告。
- 本次涉及文件的 `oxfmt --check` 成功。仓库级 `pnpm format:check` 报告 570 个现有格式问题，未对无关文件执行全仓格式化。
- 最终检查确认 amagi 子模块固定在目标提交且内部干净；构建产物处于忽略目录；临时探测会话文件已删除。
