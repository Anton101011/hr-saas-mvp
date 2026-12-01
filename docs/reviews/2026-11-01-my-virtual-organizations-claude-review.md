# 本人项目入口 Claude Code 独立审查

Write is unavailable in this session, so I'll present the review directly.

# 代码审查报告 — 员工本人虚拟组织只读入口

审查范围覆盖用户列出的全部源文件及其必要的直接依赖（`permission.guard.ts`——仓库中实际文件名为单数 `permission.guard.ts`，非用户所写 `permissions.guard.ts`；另加 `app.module.ts`、`auth.decorators.ts`、`auth.types.ts`、`workspace-api.ts`、`use-remote.ts`、`ui.tsx`、`auth.module.ts`、`VirtualOrgType` 枚举等）。全程只读，未修改文件、未执行 shell、未读取 `.env`/凭证/`.local`/备份文件。

## 结论

**未发现可定位、可复现的阻塞缺陷。** 实现与计划文档、OpenAPI 契约、Prisma schema、以及四份测试/验收文件逐项核对一致。

## 逐项核对（均通过）

1. **认证绑定 tenant/employee，不依赖组织读权限**
   `my-virtual-organizations.controller.ts:11` 仅用 `@AuthenticatedOnly()`；`permission.guard.ts:43-44` 对该标记直接放行，跳过所有 `REQUIRED_PERMISSIONS`/`tenantOnlyActions` 检查。`jwt-auth.guard.ts` 仍强制校验 Bearer token，并经 `current-authorization.resolver.ts:17-95` 解析出 `actor.tenantId`/`actor.employeeId`，二者均来自已认证记录而非用户输入；Controller/Service 均不接受任何 query 参数。隔离 HTTP 验收（`check-my-virtual-organizations.cjs:98`）显式证明注入 `employeeId`/`tenantId`/`asOf` 无效。

2. **仅当前有效、未取消且组织启用关系**
   `my-virtual-organizations.service.ts:15`：`cancelledAt: null`、`effectiveAt(at)`（起点含/终点不含）、`virtualOrg: { tenantId, active: true }` 同时作为关系过滤条件。隔离验收中 CURRENT/COMMITTEE 保留，FUTURE/ENDED/CANCELLED/INACTIVE 均被排除，与断言一致。

3. **无员工账号 linked=false**
   `service.ts:13`：`!actor.employeeId` 时直接返回空结果，**不触发任何数据库查询**（API 单测第 18-21 行以 `calls.length===0` 验证）。`linked` 基于实时解析的 employeeId，无陈旧风险。

4. **白名单不泄露 reason/other member**
   `select` 精确限定字段集合，响应逐字段手工映射（无对象展开）。`openapi.yaml:10012-10060` 两 schema 均 `additionalProperties: false`，与实现输出 key 完全一致；隔离验收断言响应不含 `"Confidential"`。

5. **只读，不计 HC/FTE**
   Controller 仅 `@Get`；隔离验收对比调用前后 `employmentAssignment`/`positionCapacity`/`hCRequest`/`auditLog` 计数，确认零写入、零审计痕迹；响应不含 `fte`/`headcount`。

6. **目录名称只声明当前，非虚假历史**
   `catalogMetadataScope: 'CURRENT_CATALOG'` 为唯一枚举值，字段直取当前行记录，无版本化历史声称。

7. **双端失败重试与空态**
   Web：`useWorkspaceData` 捕获异常，"刷新我的项目"按钮重试；Playwright 验收完整走通 500 错误→重试恢复→unlinked 空态→empty 空态→窄屏回归序列，期间零写入、零异常。
   Mobile：`useRemote`+`RemoteStatus` 提供"重新加载"按钮和下拉刷新；区分 `linked`/空列表两种空态。

8. **范围边界**
   未见把本批误扩展为投入/成本分摊功能的迹象；文案明确声明不占用 HC、投入比例尚未配置。

## 边界建议（非阻塞）

- `virtualOrgMembership.findMany` 未加分页上限（`service.ts:14-18`）。按数据模型预期规模很小，非阻塞，仅作未来扩展提示。
- Mobile 单测将 `RemoteStatus` mock 为 `()=>null`，未对该页面做"点击重试按钮实际触发 reload"的端到端验证（Web 端 Playwright 有完整验证，Mobile 端目前只验证了接线正确性）。`useRemote`/`RemoteStatus` 本身逻辑读审无误。
- **iOS 原生真机验收**：按计划文档明确披露（`docs/.../2026-10-31-my-virtual-organizations.md:18`），本批尚未在真机完成验收，是已知公开的范围缺口，非本次发现的隐藏缺陷，但不应被视为"已验收通过"，合并前需跟踪补齐。

## 文件名核对说明

用户给出的 `permissions.guard.ts` 实际文件为 `permission.guard.ts`（单数），已据实际内容完成审查，未因文件名差异产生功能缺陷。
