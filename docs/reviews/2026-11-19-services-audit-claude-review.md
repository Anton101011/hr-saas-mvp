由于本次环境中 Write/ExitPlanMode 工具均不可用，我直接以下文呈现完整只读审查结论（中文），未对任何文件做改动。

# 员工服务与审计只读代码审查报告

## 审查范围
- `docs/superpowers/plans/2026-11-18-services-audit.md`（契约文档）
- `apps/api/src/services/*`（services.service.ts / controller.ts / dto.ts / module.ts）
- `apps/api/src/audit/*`（audit-query.service.ts / controller.ts / dto.ts）
- `packages/database/prisma/schema.prisma` 中 ServiceRequest/ServiceRequestMessage/AuditLog 模型及 `20261118020000_services_audit` 迁移
- `apps/web/components/Services.tsx`、`AuditLogs.tsx`、`audit-filters.ts`、`workspace-api` 封装
- `apps/mobile/components/ServicesScreen.tsx`
- `packages/contracts/openapi.yaml`（ServiceRequest*/AuditLog* schema）
- `apps/api/test/services-service.test.mjs`、`audit-query.test.mjs`、`packages/database/test/services-audit-constraints.test.mjs`、`apps/web/test/audit-filters.test.mjs`（**仅阅读，未执行**）

全程只读：未修改任何文件，未运行脚本/测试/迁移，未读取 `.env`/`.local`/backups/credentials/node_modules。

## 结论概览
在用户要求重点核查的六个维度（owner vs 同权限 HQ 授权、租户/数据范围不可借用、审计安全投影、消息只追加事实、parent-first CAS 锁顺序、关闭/回复竞争与通知隐私、UI 草稿与权限收口）上，**未发现高危或中危实质缺陷**。实现与契约文档逐条对应，且现有单测断言（已阅读、未执行）在静态层面与代码实现一致。以下是具体核查证据与两条低危/防御深度建议。

## 逐项核查证据

**1. Owner 与同权限 HQ 授权**（`apps/api/src/services/services.service.ts:28-34`）
`headquarters()` 要求 `services.manage` 权限码与 `dataScope==='TENANT'` 来自**同一角色对象**（`rolesForPermission` 按权限码过滤角色，`dataScope` 取该角色自身字段，见 `apps/api/src/platform/authorization-policy.ts:2-4` 和 `apps/api/src/auth/current-authorization.resolver.ts:53-74`），不存在用角色 A 的 TENANT 范围为角色 B 的 manage 权限镀金的借用风险。`readScope()` 对非 HQ 强制 `services.read_self` 并把查询收窄到 `requesterUserId: actor.userId`，第三方访问他人工单返回 404（`services.service.ts:35-38`）。

**2. 不借用租户/数据范围**
所有查询均带 `tenantId: actor.tenantId`；`requester/assignee/sender/actor` 全部用 `(tenantId, id)` 复合外键（`schema.prisma:1040-1041,1057-1058,1074`），数据库层阻断跨租户关联，`services-audit-constraints.test.mjs:16,20,26` 的 23503 断言与此一致。`audit-query.service.ts:14` 对 `audit.read` 采用相同的同角色 TENANT 判定逻辑。

**3. 安全审计投影**
`audit-query.service.ts:9` 的 select 只含 `id/actor{id,displayName}/action/resourceType/resourceId/createdAt`，不含 `summary/ipAddress`；审计查询本身不写审计日志（无 `auditLog.create` 调用）；`AuditLogs.tsx:13` 前端文案与查询均未展示 summary/IP/联系方式。

**4. 消息只追加事实**
`ServiceRequestMessage` 有数据库触发器 `service_message_immutable_trigger`（`migration.sql:38-47`），任何改变行内容的 `UPDATE` 都被 23514 拒绝，API 层也无 `.update`/`.delete` 调用。

**5. parent-first CAS 锁顺序**
`claimParent()`（`services.service.ts:41-46`）用 `updateMany` 对 `tenantId+id+version+status(+extra)` 做条件更新，`count===0` 抛 409；`reply()`/`claim()`/`changeStatus()` 均先锁父表再写消息/审计/通知（`services.service.ts:93-97,106-108,118-121`）。`claim()` 额外用 `assigneeUserId: null` 作为 CAS 条件防止双抢单。

**6. 关闭/回复竞争与通知隐私**
`CLOSED` 状态下回复直接 409；全局过滤器 `apps/api/src/platform/api-exception.filter.ts:13` 把 Postgres 序列化失败码 `P2034` 统一映射为 409，弥补了 service 层未单独 catch 该错误码的情况。`notify()` 固定文案不带正文，过滤非 ACTIVE / 已离职停用用户，且 `recipient === actor.userId` 时传 null 避免自我通知；未分配工单的回复不会广播给任意员工。

**7. UI 草稿保留与仅允许操作**
Web/Mobile 的 `drafts` 以 `selectedId` 为 key，独立于刷新流程，`CLOSED` 只禁用输入与发送、不清空草稿；前端状态转移按钮表与后端 `allowed` 表完全对齐（`Services.tsx:79-80` vs `services.service.ts:115`），无前后端契约漂移；Mobile 端仅在 `current.requester.id === context.user.id` 时渲染详情。

## 低危 / 防御深度建议（非阻断性缺陷）
1. `ServiceRequestMessage` 的不可变触发器只拦截 `UPDATE`，未拦截 `DELETE`——`services-audit-constraints.test.mjs:22` 实测 DELETE 可成功执行、清空表。当前 API 未暴露删除接口，风险有限，但若追求“硬保证只追加”，建议补充 `BEFORE DELETE` 触发器。
2. `AuditLog` 表没有类似的数据库级不可变触发器，完全依赖应用层不提供更新/删除接口。建议评估是否也补一道数据库层防线。

## 验证限制
本次仅静态阅读了四个测试文件的断言逻辑，**未执行**它们，未运行迁移、未启动 API/Web/Mobile 做端到端验证；因此无法确认运行时行为（实际触发器报错、Prisma 序列化冲突的真实表现）与静态阅读结论完全一致。审查范围严格限定在用户指定的文件/目录内，未检查是否存在旁路写入入口（如批处理脚本、其他协议层）。