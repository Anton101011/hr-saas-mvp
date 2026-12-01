无法写入计划文件（Write 工具在本次会话被禁用），直接在此给出完整只读审查结论。

## 审查范围
`current-authorization.{resolver,service,controller}.ts`、`jwt-auth.guard.ts`、`auth.types.ts`、`permission.guard.ts`、`auth.decorators.ts`、`role.{dto,service}.ts`、`employee-field-policy.ts`、`employee-scope.service.ts`、`authorization-policy.ts`、`people.service.ts`/`people.controller.ts`、`20261030010000_role_field_policies` 迁移及 `RoleFieldPolicy` 模型、Web `RoleManagementScreen/AuthorizationDetails/AdminLayout/role-field-policy.ts`、Mobile `AuthorizationScreen/app/index.tsx`，以及 `current-authorization.test.mjs`、`employee-field-policy.test.mjs`、`role-field-policy-constraints.test.mjs`。全部只读阅读，未访问 `.env`/账号/备份/密钥，未写文件、未运行写库脚本。

## 结论
**未发现具体可触发的漏洞或回归。** 已明确的产品边界均在代码中落地并有对应测试覆盖，逐项核对如下：

1. **权限解释同源 resolver**：`jwt-auth.guard.ts:39` 与 `current-authorization.service.ts:63` 都调用同一个 `CurrentAuthorizationResolver.resolve`（`current-authorization.resolver.ts:17`），没有鉴权与解释走不同逻辑分叉。

2. **停职/禁用目标查看**：`current-authorization.service.ts:63` 在 `availability.available=false` 时直接返回空 `roles`/`permissionCodes`，不调用 `resolver.resolve`（测试 `current-authorization.test.mjs:44-52`、`:59-74` 验证）。本人无法借此登录：`resolver.resolve` 内 (`current-authorization.resolver.ts:36`) 对非 ACTIVE/SUSPENDED 状态直接 `throw UnauthorizedException`，`jwt-auth.guard.ts` 复用同一方法，故冻结账号下一次请求即被拒。

3. **跨 tenant/同角色范围负测**：`authorize()`（`current-authorization.service.ts:53`）要求**同一个** role 同时满足 `dataScope==='TENANT'` 且 `permissionCodes` 含 `rbac.users.read`，杜绝跨角色拼接越权；`findFirst` 均带 `tenantId: actor.tenantId`（`:59`、`:76`），跨 tenant 查询返回 404（测试 `:80-87`）。`PermissionGuard`（`permission.guard.ts:54`）对 `rbac.*` 同样要求同角色 TENANT 范围，两处一致，属纵深防御。

4. **事件白名单、无 raw summary、UNKNOWN coverage**：`events()`（`current-authorization.service.ts:73-110`）仅在白名单 action 内返回结构化 `details`，字段逐一类型/枚举校验；未通过校验的旧格式标记 `LEGACY_UNVERIFIED` 且不带 `details`；固定返回 `coverage:'UNKNOWN'`、`historicalReconstruction:false`。测试 `:24-43`、`:99-116` 验证原始 `summary`/非 UUID 角色码不会泄出。

5. **字段读取需要同角色 `employees.read_private` + 行范围覆盖、策略收窄、授权取并集**：`people.service.ts:175-187` 的 `coveredRoles` 对每个角色单独核实范围覆盖后才纳入 `employeeFieldAccess`（`employee-field-policy.ts:22-29`，取并集的最高开放等级），不存在跨角色拼接权限/范围的漏洞（测试 `employee-field-policy.test.mjs:35-43`）。

6. **本人 FULL**：`people.service.ts:185-186`、`employee-field-policy.ts:18-20` 直接给 `FULL`/`SELF`，不扩展可编辑性（测试 `:54-60`）。

7. **写入需同一 TENANT `employees.create` 且 `editable`，不从 private 读权限推导**：`people.service.ts:198-205` 的 `writeRoles` 仅取 `dataScope==='TENANT' && permissionCodes` 含 `employees.create` 的角色；测试 `:73-81` 验证不能借用 `employees.read_private` 角色放行写入；控制器层 `employees.create` 还受 `PermissionGuard.tenantOnlyActions`（`permission.guard.ts:10`）约束。

8. **省略策略保留 / 显式空数组禁止**：`role.service.ts:138-142` 仅在显式提供 `fieldPolicies` 或原角色缺失策略时才重建；`role.service.ts:88-96` 对显式传入但长度≠2（含空数组）直接 `BadRequestException`。

9. **LEGACY_PERMISSION 兼容+明确标记，迁移/新角色均初始化显式等价行**：`migration.sql:27-31` 为既有角色批量写入等价显式行；`role.service.ts:113`（create）、`:139`（首次 update 且原无策略）均兜底调用 `initialEmployeeFieldPolicies`；`employee-field-policy.ts` 的 `source`/`writeSource` 明确标记来源，前端据此渲染提示。

10. **员工 contact PATCH 未新增**：`people.controller.ts` 只有 `POST /employees`、`GET /employees/:id`，无任何写 email/phone 的端点；`fieldAccess.editable` 仅作展示元信息，当前无消费它发起写请求的路径。

11. **mutation 响应始终工作字段，GET 受控读取**：`createEmployee` 返回体不含 `email`/`phone`；`getEmployee` 按 `readMode!=='HIDDEN'` 才附加该 key，`HIDDEN` 时完全不出现该键（非 `null`）。

12. **前端只读表单 Enter 误触发写入**：`AuthorizationDetails.tsx`/`AuthorizationScreen.tsx` 均无 `<form>`；`RoleManagementScreen.tsx` 的 `RoleEditor` 在 `readOnly` 时所有输入 `disabled`，保存按钮也只在非只读时渲染，未发现只读态 Enter 误触发 `PUT /roles/:id` 的路径。

## 非安全性观察（非漏洞，供参考）
`RoleManagementScreen.tsx:32,45`：`fieldOverrides` 初始化就被“查找或默认”结果占满两条，导致之后勾选/取消权限复选框时字段策略表格不会自动跟随默认值变化（需手动改读取模式/可编辑下拉）；效果是偏保守（隐藏/不可编辑），不构成授权放大问题，但与界面文案“未单独配置的旧字段默认…”不一致（该提示因此永不显示）。属 UI 文案与行为不一致的小瑕疵，建议后续顺手优化，不影响本次授权边界结论。

## 验证方式说明
本次为静态只读审查，未实际执行测试。建议后续在具备写权限环境运行：
- `node --test apps/api/test/current-authorization.test.mjs apps/api/test/employee-field-policy.test.mjs`
- `node --test packages/database/test/role-field-policy-constraints.test.mjs`

以实际验证上述断言成立。


## 根执行者处理

审查未发现具体可触发的漏洞或回归。非安全性观察已处理：字段表现在始终明确为显式策略，更改功能权限后需单独核对字段读写，不再显示不可达的默认联动提示。保留独立字段配置，避免勾选功能权限时自动放大字段访问。修正未改变授权行为；现有11项相关UI行为及类型检查通过，并重新执行全量验收以绑定最终源码指纹。
