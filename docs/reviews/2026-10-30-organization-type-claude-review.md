Schema枚举与策略类型集合一致，无漂移。审查结束，结果如下。

## 第四批A（组织类型治理）只读审查结论

**未发现可触发的实际漏洞或回归。**

逐项核对结果：

- `apps/api/src/platform/organization-type-policy.ts:1-6` 类型矩阵与产品口径完全一致：GROUP 仅挂 GROUP、COMPANY/BU/事业部可互嵌且挂 GROUP/OTHER、DEPARTMENT 可挂上述或 DEPARTMENT/OTHER 但不可挂 TEAM、TEAM/OTHER 允许全部父类，`rootAllowed` 对所有类型为真（支持森林）。
- `assertOrganizationTypeTimeline`（同文件 20-38 行）以变更的 `validFrom/validTo` 结合全量版本边界生成时间点集合，并同时校验被改动单元自身边和以其为父的直接子边——满足"覆盖未来所有版本边界及受影响直接子边"。
- 三处接入点（`people.service.ts:68` createOrgUnit、`department-management.service.ts:57,87` create/import、`organization-temporal.service.ts:34,232` plan create/publishOrg）均在写入后、同一事务内调用该函数，异常统一转换为 `ConflictException` 并在 Prisma 事务（Serializable）中抛出，保证整单回滚、不改旧数据。
- `organization-temporal.service.ts:232` 的触发条件 `old.type!==version.type||old.parentOrgUnitId!==version.parentOrgUnitId||(!old.active&&version.active)` 正确覆盖"仅类型/父级变化"与"停用→启用"两类场景，且仅改名等维护不触发检查，不受历史非法边影响——与题述"已红测复现并修复"的现状一致。
- 结构性环/父级有效期校验（`assertOrganizationTimeline`，另一文件）在各接入点均与类型校验并列调用，未被替换或绕过。
- 权限：`organization-type-rules.service.ts:10-13` 静态规则只需任意角色具备 `organization.read`；`:14-21` 诊断要求**同一角色**同时满足 `dataScope==='TENANT'` 且含 `organization.read`，不存在跨角色拼接借权（`role.dataScope==='TENANT' && role.permissionCodes.includes(...)` 在单个 `role` 对象上判断）。
- Web 侧 `organization-type-policy.ts`、`OrganizationTypeRules.tsx`、`DepartmentDrawer.tsx`、`OrganizationRoutePages.tsx` 均从服务端 `/organization/type-rules` 拉取规则用于 UI 提示/禁用选项，保存仍统一走 `/organization/changes`、`/organization/departments` 等既有接口，未绕过服务端生效期判断；`canAudit` 基于 `grants`（每角色一条，与后端 `actor.roles` 同构）判断同角色 TENANT+org.read，与后端口径一致。
- `scripts/check-organization-type-rules.cjs` 与新增单测（`apps/api/test/organization-type-policy.test.mjs`、`apps/web/test/organization-type-policy.test.cjs`）覆盖了矩阵边界、批量导入整批回滚、审批/规划同源校验、停用旧结构重新启用拦截、纯改名不受历史非法边影响、诊断权限隔离等场景，与规范描述吻合（**未执行这些测试，仅静态核对用例内容与实现逻辑是否自洽**）。

**静态审查边界说明**：未运行脚本/测试，未连接数据库，无法验证运行时行为（如事务隔离级别下的真实并发冲突、实际 Prisma 枚举绑定错误等）；仅能确认代码路径与断言逻辑在阅读层面自洽且与规范一致。
