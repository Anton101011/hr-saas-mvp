# 首批企业组织闭环独立代码复核

用户已授权开发并要求客观独立审查。请只读复核当前项目 `/Users/dongxuma/hr-saas-mvp` 的首批实现，不迎合原作者，不修改任何代码，不运行命令或数据库操作，不读取.env、.local、账号密码、数据目录、home配置、node_modules、dist或无关文件。

你可以读取以下具体文件及它们直接引用的源码、对应测试、Prisma schema与本批migration：

- apps/api/src/roles/role.service.ts、role.dto.ts、role.controller.ts
- apps/api/src/auth/jwt-auth.guard.ts、auth.service.ts、permission.guard.ts
- apps/api/src/platform/organization-access.service.ts、organization-temporal-policy.ts、organization-snapshot.service.ts、organization-capacity.service.ts、position-ledger.service.ts、employee-change-execution.service.ts
- apps/api/src/people/employee-change.*、employment.service.ts、organization-temporal.service.ts、organization-catalog.service.ts、department-management.service.ts、people.service.ts、organization-workspace.service.ts
- apps/api/src/workflows/workflow.service.ts、apps/api/src/app.module.ts
- apps/web/components/RoleManagementScreen.tsx、EmployeeChangeRequests.tsx、ApprovalCenter.tsx、organization/CapacityView.tsx、org-routes/DepartmentDrawer.tsx
- apps/mobile/components/ApprovalScreen.tsx、EmployeeChangeRequests.tsx、OrganizationScreen.tsx
- apps/api/test/role-lifecycle.test.mjs、employee-change*.test.mjs、org-scope-read.test.mjs、org-scoped-write.test.mjs、staffing-metrics*.test.mjs、transfer-capacity-preview.test.mjs、readiness.test.mjs
- packages/database/prisma/schema.prisma、migrations/20261029010000_role_lifecycle/migration.sql
- packages/contracts/openapi.yaml

设计：Role.active默认true，禁用保留历史，影响签名+版本防并发，JWT每请求剔除停用直接/派生角色。组织按动作授权scope读取与写入，祖先仅路径、数字与成本中心不可见；按未来时点核对源/目标/完整后代。人事异动申请不修改正式任职，终审同事务执行，拒绝不执行，基线变化/容量冲突/重复审批应拒绝，不能自审；保留管理员直接调岗路径。岗位与组织统一overHc为HC单位，人数另列overPeople，核定未知null。Readiness超时503不泄露连接详情。

重点查真实漏洞或正确性问题：
1. 组织聚合、字典/明细/导出、历史与Session引导端是否仍有越域泄漏？写scope有没有借其他权限、多个角色或未来迁移越权？contextOnly元数据脱敏是否完整？
2. 角色禁用是否仍可通过模板/派生任职审批得到权限？impact签名覆盖变更、并发与事务是否正确？UI确认能否错用另一角色的impact？
3. 异动审批是否存在已批准未执行、二次执行、角色撤权仍执行、自我变更、容量双计/漏计、未来任职损坏、离职遗漏预留、最后管理员失效？异常是否回滚整个workflow？
4. excludeAssignmentIds是否仅来源于该员工、是否正确用于组织/岗位/预算预演？unknown/zero与HC/FTE口径是否合理？
5. 前后端契约和显示是否导致功能不可用，iOS是否仍只读或泄露敏感快照？

本轮新增代码已跑单测，真实隔离HTTP已覆盖角色、双人异动、冲突、scope读取、离职与清理；请不要将这些文字当成独立运行证明。只报告有文件行号、触发条件和影响的可执行发现；区分确定问题和待验证，不把更复杂架构当必需修复。返回约1200—2200汉字：按严重性排序的发现、建议最小修复及整体结论。没有发现也应明确静态审查局限。不要输出凭据或完整源码。
