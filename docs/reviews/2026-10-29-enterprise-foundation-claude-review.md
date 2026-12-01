# 首批企业组织闭环 Claude Code 独立复审

只读审查，未运行测试。以下保留原文；指出的管理员口径问题随后已用红绿测试修复，见追加处理记录。

Write 工具在本次会话中不可用，无法创建计划文件；现将复核结论直接以文本形式提交。

# 首批企业组织闭环独立代码复核结论（只读）

## 1（中，可用性风险，非越权）最后管理员保护口径不一致，存在自锁隐患
- `apps/api/src/roles/role.service.ts:58-61`（`setState` 停用角色）校验的是"任何 `dataScope=TENANT` 且含 `rbac.users.assign_roles` 权限的角色"是否还有其他持有者；
- `apps/api/src/roles/role.service.ts:147-151`（`assign` 调整用户直接角色）却只锁定硬编码的系统角色 `code==='workspace_admin'`。
- 触发条件：租户若新建一个同样具备 `rbac.users.assign_roles`、`TENANT` 范围的自定义角色并作为唯一管理员角色使用，在最后一名用户上通过"用户授权"移除该角色时，`assign()` 不会拦截，可导致全租户无人可再分配角色（自锁，非权限泄漏）。
- 建议：`assign()` 的保护条件改为与 `setState` 一致，按"持有 `rbac.users.assign_roles` 且 `TENANT` 范围的角色集合"统一计数，而非只认 `workspace_admin`。

## 2（低，语义隐藏，非当前bug）`pendingHc` 在FTE校验中被当1人=1FTE复用
- `apps/api/src/platform/organization-capacity.service.ts:46` 将头数单位的 `summary.pendingHc` 直接加入FTE总量。核对 `position-ledger.service.ts` 中 `budgetFteUsage` 注释（"每条未结HC请求保留1个FTE"）可确认这是刻意的保守口径，而非笔误。
- 风险：`pendingHc` 字段命名/类型未体现这层"双重单位"语义（`organization-temporal-policy.ts:42-48`），纯静态阅读容易误判为缺陷；若后续改动该字段类型或拆出独立 `pendingFte`，会不经意改变FTE校验结果。
- 建议：在 `organization-capacity.service.ts:46` 旁加注释说明约定，并在 `openapi.yaml` 对应字段注明语义。

## 3（已复核，未发现问题）角色禁用无法通过模板/派生任职绕过
`jwt-auth.guard.ts:74,84` 对直接与职位派生角色均过滤 `active===false`；派生角色仅允许 `SELF/ORG_SUBTREE` 且排除 `rbac.*`、`workflows.templates.manage`（line 87-88），与 `role.service.ts` 的 `preview()`（line 41）、`update()` 的写入限制（line 108）三处独立实现口径一致，未发现绕过路径。

## 4（已复核，未发现问题）角色 impact 签名、并发与事务
`impactToken` 覆盖角色ID、权限、范围、组织根、直接/派生用户、流程引用、待办（`role.service.ts:46`），`setState` 用Serializable事务+`version`/`impactToken`双重校验（line 53,56,62-63）。前端 `RoleStateDialog` 每实例绑定单一role并在提交前重取token比对，服务端哈希以roleId为输入，未发现跨角色误用impact确认的路径。

## 5（已复核，未发现问题）异动审批执行闭环
`decideInTransaction` 用 `after.path:['status'] equals 'PENDING'` 乐观锁防重复执行（line 104-105）；拒绝分支不进入执行逻辑。`prepareInTransaction` 拒绝 `employee.userId===actor.userId`（line 23），`workflow.service.ts:167` 拒绝 `requesterUserId===actor.userId`，覆盖两类自审路径。离职分支取消未来assignment、结束当前assignment、释放reservation并二次校验最后管理员（line 94-100）；转岗对"存在未来已排期主任岗"显式拒绝（line 35），避免损坏未来任岗。

## 6（待验证，低风险）`excludeAssignmentIds` 来源约束靠约定而非类型断言
唯一生产调用点（`employee-change-execution.service.ts:43`）传入ID仅来自该员工自身assignment，未发现跨员工污染；但 `PositionLedgerService` 签名（`position-ledger.service.ts:41,68,81`）未强制绑定`employeeId`，建议后续加断言固化约束。

## 整体结论
核心路径（JWT每请求重算角色、角色禁用的签名化确认、组织读写scope校验、异动审批执行与并发控制）均与设计描述一致，未发现越权、重复执行、自审批绕过或跨员工容量误算问题。#1需尽快统一管理员保护口径以避免运维自锁事故；#2、#6建议补充注释/断言降低未来维护风险。

## 静态审查局限
- 未运行命令、未连数据库、未执行测试，结论仅基于源码交叉引用；已有HTTP集成测试未被本次复核重新执行验证。
- `organization-workspace.service.ts`、`department-management.service.ts`、`organization-catalog.service.ts`、`organization-temporal.service.ts`、`employment.service.ts`、`people.service.ts` 仅核对方法名是否被 `PermissionGuard` 白名单覆盖，未逐行核对内部字段投影；该白名单是"未登记默认要求TENANT授权"的拒绝优先策略，不会越权泄漏，但可能存在遗漏登记导致合规scoped角色被误拒的功能性问题，未验证。
- Web端 `EmployeeChangeRequests.tsx`、`ApprovalCenter.tsx`、`CapacityView.tsx`、`DepartmentDrawer.tsx` 及 iOS/Mobile 的三个组件未逐行复核，仅按调用接口与已验证的服务端逻辑一致性做推断，未实测移动端快照是否有额外未脱敏字段展示。
- `openapi.yaml`、各 `.test.mjs`、`migration.sql` 未做逐条diff，仅在定位具体字段语义时抽样核对。

## 处理记录

- 管理员解绑与角色权限编辑统一按有效TENANT管理能力判断，补3项回归（其中解绑及编辑两个用例先红后绿）；相关角色/权限25项通过。
- pending HC 保守预留1FTE的口径补注释与契约说明。
- excludeAssignmentIds唯一生产调用来自同员工已查询任职，现无跨员工污染证据；保留内部调用边界说明，不将待验证建议冒充已修bug。
- 浏览器另实测到前端旧TENANT入口限制，已补明确ORG_SUBTREE/SELECTED_ORGS入口与负向权限回归；全局安全权限不开放。
