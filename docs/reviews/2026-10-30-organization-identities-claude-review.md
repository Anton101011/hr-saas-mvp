Confirmed — no `active` field, so this entry always creates active orgs, consistent with my analysis. This closes out the review.

## 审查结论（第四批B：独立法人/经营单元与组织归属）

逐项核对了迁移 `20261030020000_organization_identities`、schema、`organization-identity-policy.ts`、`organization-identity.service/controller/dto.ts`、`organization-temporal.service.ts`（ORG_IDENTITY 审批）、`organization-plan.service/policy.ts`、`organization-access/snapshot.service.ts`、`people.service.ts`/`department-management.service.ts` 四个创建/导入入口，以及 Web `OrganizationIdentities.tsx`/`DepartmentDrawer.tsx`/`OrganizationPlanning.tsx`/`organization-identity-policy.ts`(web) 和 mobile `OrganizationScreen.tsx`，并与 `scripts/check-organization-identities.cjs`、`organization-identity-constraints.test.mjs`、`organization-identity-creation.test.mjs` 的契约逐条对照（均未实际运行，仅静态比对代码路径与断言）。

**未发现可复现漏洞或回归。** 核心风险点均有对应实现且逻辑自洽：

- kind/tenant 一致性：`OrgUnit(Version)_tenantId_legalEntityId_fkey` 复合FK + `enforce_org_governance_identity_kinds` 触发器双重约束（migration.sql:56-65, 110-128），应用层 `assertOrganizationIdentityRange` 先行校验同租户同kind（organization-identity-policy.ts:8-22）。
- 双时态exclusion：`org_identity_bitemporal_no_overlap` GIST排除约束(migration.sql:83-86)，且 append 版本时业务段与知识段均不重叠（policy.ts:40-42）。
- 连续覆盖校验：`assertOrganizationIdentityRange` 按 validFrom 排序逐段校验无缺口/未启用则拒绝（policy.ts:14-21），四个入口（people.service.ts:68-69、department-management.service.ts:59-60/95-96、organization-temporal.service.ts:33/235）及 plan baseline 均一致调用。
- 停用拒引用：`publishOrganizationIdentity` 停用前检查 orgUnitVersion 当前/预约活跃引用(policy.ts:35)。
- 自审/越权：`organization-temporal.service.ts:153`、`organization-plan.service.ts:124` 均拒绝 requestedById===actor.userId 审批；提交/撤回与审批权限分离（permission 分支 line146/121）。
- 停用review角色不收通知：reviewers 查询过滤 `role.active:true`(organization-temporal.service.ts:197, organization-plan.service.ts:129)，UserRole 无单独撤销位，Role.active即停用语义，正确。
- baseline/版本冲突原子回滚：Serializable事务 + `_baseVersionId`/`checkBaseline` 深比较 + updateMany 条件行数校验，失败即整体ConflictException回滚。
- 历史clone保归属：`publishOrg` 关闭旧版本时复制 legalEntityId/operatingUnitId 到新知识段(organization-temporal.service.ts:241)。
- 祖先 contextOnly 四字段置空：organization-access.service.ts:57、organization-snapshot.service.ts 投影一致。
- scoped用户无变化字段不误拒：`authorizeChange` 仅当值真正变化才需要tenant授权(organization-temporal.service.ts:207-209)，前端 `organizationIdentityPatch` 仅在有变化时才提交字段，两端一致。
- 前端/mobile 只读历史不回填当前：`OrganizationIdentities.tsx`/mobile 均标注"未来定义不生效"、"仅路径不可见"，取值均来自服务端按 asOf/knownAt 返回。

静态检查边界说明：未实际执行迁移、`check-organization-identities.cjs`、单元/集成测试，也未进行并发压测或在真实PostgreSQL上验证GIST排除约束与触发器的运行期行为；对Serializable隔离级别下的真实竞态（如高并发下`updateMany`乐观锁竞争）未做运行时验证，仅基于代码逻辑推断其正确性。其余20项未实现能力（算薪、外部企业API等）超出本批范围，不在此报告。
