# 通知模块只读审查报告

**审查范围**：`apps/api/src/notifications/*`、`apps/web/components/Notifications.tsx`、`apps/web/app/notifications/page.tsx`、`apps/mobile/components/NotificationsScreen.tsx`、`navigation.ts`/`AdminLayout.tsx`、`apps/web/app/page.tsx`、`apps/mobile/app/index.tsx`、`openapi.yaml` 通知相关定义、`notifications-service.test.mjs`、`notifications-ui.test.cjs`、`scripts/check-notifications.cjs`（另发现 `apps/web/test/notifications-browser.cjs`、`workspace-landing.test.mjs` 亦属此功能测试，一并核对）。按说明未读取 `.env`、`.local`、凭据、备份及 `node_modules` 内容。

## 总体结论
本次审查**未发现可被利用的具体安全漏洞**。该模块在租户/收件人隔离、首次已读时间不可变、分页边界、权限守卫、字段白名单、安全文本渲染、UI 失败恢复、员工落地跳转等方面均有对应的服务端强制逻辑和自动化测试覆盖，实现质量较高。以下按检查项列出结论，并标注证据局限。

### 1. 租户 + 收件人隔离 — 未发现问题
`notifications.service.ts:35-41` 所有读写查询均以 `{ tenantId: actor.tenantId, recipientUserId: actor.userId }` 为基础条件，`actor` 来自 `CurrentActor` 装饰器读取 `request.actor`（`auth.decorators.ts:12-15`），而非客户端可控的查询参数。`ListQuery` 类型里即使客户端传入 `tenantId`/`recipientUserId` 也不会被使用（`notifications-service.test.mjs:68-72` 已验证“参数注入无效”）。`scripts/check-notifications.cjs:108-117` 的端到端用例同样验证了同租户跨账号、跨租户均不可读取/标记他人消息（403/404）。

**证据局限**：实际鉴权守卫（如何把 JWT 解析并写入 `request.actor`、`RequirePermissions` 元数据如何被全局 Guard 消费）的代码文件不在本次审查文件清单内，未读取。该机制被另外 22 个控制器复用，属已有基础设施，非本次新增，故仅记录为“未验证范围”，不计为缺陷。

### 2. 首次已读时间在重试下不可变 — 未发现问题
`markRead`（`notifications.service.ts:47-53`）采用 CAS 模式：`updateMany` 的 where 条件带 `readAt: null`，只有首次调用能成功写入；重复调用时 `updateMany` 匹配 0 行，随后 `findFirst` 返回已持久化的首个 `readAt`，天然幂等。`notifications-service.test.mjs:56-62,85-91` 覆盖了重复调用、已读消息重复标记、并发两次调用返回同一时间戳的场景；`check-notifications.cjs:124-134` 在真实数据库上验证了“仅目标行变化、重复标记保留首个时间”。

### 3. 严格查询边界 — 未发现问题
`positiveInteger`（`notifications.service.ts:12-17`）对 `page`/`pageSize` 要求纯数字字符串且为正安全整数；`pageSize > 100` 直接拒绝；`skip > 2147483647` 防止整数溢出攻击分页（`notifications.service.ts:32`）。`unreadOnly` 严格比对 `'true'/'false'/true/false`，拒绝 `'1'`、`'yes'` 等（`notifications.service.ts:33`）。异常输入在触达数据库前即被拒绝（`notifications-service.test.mjs:51-55` 验证 `f.calls.length===0`）。

### 4. 权限守卫 — 未发现问题
控制器两端点均声明 `@RequirePermissions('notifications.read_self')`（`notifications.controller.ts:12,17`），并有单测验证元数据存在（`notifications-service.test.mjs:73-77`）及真实 HTTP 403（`check-notifications.cjs:113-114`）。前端同样做了防御性二次拦截：`AdminLayout.tsx:19,20,31` 侧边菜单仅展示有权限的路由，无权限直接渲染 403 页面；移动端 `NotificationsScreen.tsx:14-15` 在无权限时既不发起列表请求（`useRemote(permitted ? url : null)`），也不渲染“标记已读”按钮。

### 5. 字段白名单投影 — 未发现问题
`notificationSelect`/`publicNotification`（`notifications.service.ts:6-23`）严格限定输出字段（`id/eventType/title/body/businessType/businessId/readAt/createdAt`），不包含 `tenantId`/`recipientUserId` 等内部字段。单测通过注入 `privateField:'PRIVATE'` 验证序列化结果不包含该字段（`notifications-service.test.mjs:20,32-35`），与 OpenAPI `Notification` schema（`openapi.yaml:5552-5575`）字段完全一致。

### 6. 安全文本渲染 — 未发现问题
Web 端（`Notifications.tsx:35-36`）与移动端（`NotificationsScreen.tsx:39-40`）均通过 JSX/RN `Text` 节点插值渲染 `title`/`body`，未使用 `dangerouslySetInnerHTML` 或等价的原生 HTML 注入方式。`notifications-ui.test.cjs:30,54-55` 用 `<img src=x onerror=alert(1)>` 作为正文构造 XSS payload，断言渲染树中不存在 `a`/`img`/`dangerouslySetInnerHTML` 节点；`notifications-browser.cjs:5,51-52` 在真实浏览器中进一步断言该 payload 以纯文本显示且页面内 `img, a` 计数为 0，无 `pageerror`。

**观察（非漏洞，架构说明）**：响应中包含 `businessType`/`businessId`，但 UI 刻意不将其渲染为可点击链接/跳转（上述测试已验证），避免了“消息携带的业务 ID 被不当渲染为跳转从而绕过目标资源自身鉴权”的风险面；目标资源的授权仍应（且按现有架构设计）由各自资源端点在被访问时独立校验，本模块未引入旁路。

### 7. UI 失败恢复 — 未发现问题
Web/移动端 `markRead` 失败时捕获异常、展示错误提示并保留未读状态和“标记已读”按钮（`Notifications.tsx:22`、`NotificationsScreen.tsx:25`），不会乐观地清除未读标记；列表加载失败展示 `role="alert"` 提示并提供“重新加载消息”按钮（`Notifications.tsx:31`）。单测（`notifications-ui.test.cjs:67-76,87-95`）及浏览器端到端测试（`notifications-browser.cjs:55-61,74-79`）均验证了失败重试路径和空态/错误态的可恢复性，且验证了“标记已读失败/成功不会触发全局会话刷新（`/me`）”，避免了不必要的重新鉴权请求。

### 8. 员工落地跳转 — 未发现问题
Web 端 `app/page.tsx` 通过 `defaultWorkspacePath(can)` 跳转：先判断 `organization.read`（管理员落地），否则按 `workspaceRoutes` 顺序查找第一个有权限的路由，若仅有 `notifications.read_self` 权限的员工会被导向 `/notifications`（`navigation.ts:20-22`，`workspace-landing.test.mjs:4-6` 验证）；完全无授权账号导向“账号尚未分配功能权限”提示页而非任意默认页（`workspace-landing.test.mjs:9`）。移动端 `app/index.tsx:28` 仅在 `permissionCodes.includes('notifications.read_self')` 时显示“消息中心”入口，且该 Tab 不在底部常驻 `tabs` 数组中，只能通过受权限保护的入口按钮进入，无旁路访问路径。

## 需要注意的次要点（非安全缺陷，供参考）
1. `notifications.service.ts:39` 排序使用 `[{createdAt:'desc'},{id:'desc'}]`，`id` 为 UUIDv4，仅作为同一时间戳下的稳定并列排序 tiebreaker，不代表创建顺序语义——属正常设计，非问题，仅提醒阅读代码者不要误解其含义。
2. 数据库索引 `@@index([tenantId, recipientUserId, createdAt])`（`schema.prisma:1005`）未包含 `id`，分页查询在 `createdAt` 大量重复时理论上会有少量额外排序成本；数据量级下无实际影响，仅为性能侧记录，非安全问题。

## 证据局限说明
- 未读取/核实的内容：全局鉴权 Guard（如何从 JWT 解析 `request.actor`、如何基于 `REQUIRED_PERMISSIONS` 元数据实际拒绝请求）的实现文件不在本次指定审查范围内，本报告的“权限守卫有效”结论建立在该机制被代码库内 23 个其他控制器一致复用、且 `check-notifications.cjs` 端到端用例对 403/401 行为做了真实 HTTP 验证的基础上，而非直接阅读了 Guard 源码。
- `.local/` 目录下存在 `notifications-review-request.md`、`notifications-claude-review.json/.stderr` 及 `.local/notifications-verified/` 镜像文件，按指示未读取，故无法判断其中是否包含先前评审结论或不一致之处。
- 本次为纯静态只读审查，未执行任何构建、测试或命令，上述关于测试“验证了…”的描述均基于阅读测试源码后对其断言逻辑的静态解读，未实际运行测试套件确认其当前通过状态。