# Claude Code 第二批独立审查与处理

Write 工具在本次会话中不可用，无法写入计划文件；且本次任务本质是只读代码审查（非实施计划），我将审查结论直接作为回复呈现。

# 第二批代码审查报告（只读）

**审查范围**：`apps/api/src/people/job-profile*`、`competency*`、`jd-draft*`、`organization-plan*`、`organization-temporal.service.ts`；`packages/database/prisma/schema.prisma` 及 `20261029020000_job_standards` / `20261029030000_organization_plans` 迁移；对应 Web 组件与新测试。
**说明**：全程只读阅读代码，未执行写库脚本，未读取 `.env`/密钥/备份文件，未实际运行任何测试。

## 检查边界说明
- 仓库内未找到 iOS 项目（无 `.xcodeproj`，无 `apps/ios`），故"对应 iOS 组件"**无代码可审查**，不计入本批缺陷。
- Web 端对应组件为 `apps/web/components/organization/JobStandards.tsx`（+`job-standards-policy.ts`，覆盖 job-profile/competency/jd-draft）与 `apps/web/components/org-routes/OrganizationPlanning.tsx`（+`newplanning-model.ts`，覆盖 organization-plan）。
- 薪酬引擎、多国合规等未承诺能力不在本批范围，未纳入缺陷判定。

---

## 缺陷 1（中等严重性，UI/DTO 不匹配，可复现）：JD 发布版下拉框的"废止"过滤是死代码，可选中已废止版本

**位置**
- 过滤函数：`apps/web/components/organization/job-standards-policy.ts:22-24`（`publishedJDVersions`，依据 `row.retiredAt`、`row.state` 过滤）
- 调用处：`apps/web/components/organization/JobStandards.tsx:32,70`（数据来自 `GET /organization/jds/:id/versions`）
- 返回数据源：`apps/api/src/people/organization-catalog.service.ts:81-84`（`jdVersions()` 直接 `return this.prisma.jDVersion.findMany(...)`，无字段映射）
- 数据模型：`packages/database/prisma/schema.prisma:1285-1299`，`JDVersion` 仅有 `id/tenantId/jdId/versionNo/content/publishedAt`，**没有 `retiredAt`，也没有 `language`**；"废止"状态只存在于 `JDDraft.state`（该表也没有 `retiredAt` 列，见 `20261029020000_job_standards/migration.sql:93-109`），二者从未 join。

**根因**：前端 `JDVersion` 类型虚构了 `retiredAt?`、`language?` 字段并据此过滤，但真实接口返回的对象这两个字段永远是 `undefined`，导致判定 `!row.retiredAt && row.state !== 'RETIRED'` 对所有行恒真，等价于不过滤。

**复现步骤**
1. 创建 JD 身份，起草并发布 JDDraft 得到版本 v1。
2. 对该已发布草稿执行 `POST /organization/jd-drafts/:id/retire`，使其 `state='RETIRED'`；v1 对应的 `JDVersion` 记录本身不变。
3.（可选）再发布一轮得到 v2。
4. 在"编辑岗位画像"表单选择该 JD 身份，"固定 JD 发布版本"下拉框中 v1（已废止来源）与 v2 **同时出现、无任何禁用或标记**。
5. 选中 v1 并保存，前端请求会被后端 `job-profile.service.ts:21-22` 拦截返回 400（"A non-retired published JD version in this tenant is required"）。

**影响**：非安全/越权问题——后端 `content()`（`job-profile.service.ts:21-22`）与 `bind()`（同文件第98行）均有服务端二次校验，已废止版本始终无法真正绑定成功。但造成明显可用性缺陷：用户可选中注定被拒绝的选项，提交才报错。此外，现有单测 `apps/web/test/job-standards-policy.test.cjs:23-26` 使用人工构造的、带 `retiredAt` 字段的 mock 数据验证该函数，测试本身通过，但掩盖了该函数在真实 API 数据契约下完全失效的事实——属于"mock 形状与真实响应形状不一致"的测试风险。

**修复建议**（二选一）
1. 后端 `jdVersions()`（`organization-catalog.service.ts:81-84`）按 `publishedVersionId` 反查 `JDDraft`，把来源草稿的 `state`/废止信息带出；
2. 或前端改为基于 `/organization/jd-drafts` 列表（含 `publishedVersionId`→`state`）推导每个 `JDVersion` 是否废止，而不是依赖 `JDVersion` 行上不存在的字段；同时建议修正/移除对不存在的 `language` 字段的展示依赖。

---

## 已检查、未发现缺陷的方面（供参考）

1. **草稿/能力评价证据权限隔离与租户隔离**：所有查询均以 `tenantId` 过滤；能力评估证据读取受 `privateRead`（`competency.service.ts:47`）限制为本人或租户级 `employees.read_private`；草稿"仅作者可编辑"与非写权限者列表收窄均正确实现。

2. **作者不可自审 + 乐观并发**：`job-profile.service.ts:71`、`jd-draft.service.ts:47`、`organization-plan.service.ts:112` 均显式拒绝自审；数据库 CHECK 约束（`profile_independent_review`、`jd_independent_review`、`organization_plan_independent_review`）提供纵深防御。乐观并发统一用"`version` + 条件 `updateMany` + 受影响行数校验"模式，版本陈旧统一抛 `ConflictException`。`OrganizationPlanService.authorStillAuthorized`（第103-107行）在审批时重新核验申请人权限，防止"申请时合规、审批时已被收权"的提权窗口。

3. **发布版不可变、绑定版本固定、废止 JD 不允许新绑定**：数据库触发器 `reject_published_standard_update` 对 `JobProfileVersion`/`ProfileRequirement`/`CompetencyAssessment` 的 `UPDATE` 一律拒绝；`PositionProfileBinding` 绑定具体发布版 ID 不受后续修订影响；`bind()` 与 `content()` 均做"目标非 RETIRED"且"引用 JD 版本来源草稿未废止"的双重校验（唯一薄弱点即缺陷1所述前端展示层）；`position_profile_no_overlap` EXCLUDE 约束与应用层 `overlaps()` 校验一致防止绑定区间重叠。

4. **规划 preview 无写入、副作用回滚、六类操作原子发布、基线冲突**：`simulate()`（`organization-plan.service.ts:88`）全程在一个事务内运行，无论成功失败都通过抛出 `PreviewRollback` 触发 Prisma 自动回滚，预演对业务数据无持久化副作用。六类操作在 `apply()` 中按优先级排序后于同一 Serializable 事务内逐一发布，任一失败整体回滚，并对新建组织的父子引用做循环检测。基线冲突检测 `checkBaseline()` 在 submit 与 approve 两个节点都重新执行，覆盖 grade/job/org/position 及容量，防止"预演时合法、发布时已失效"的竞态。

5. **未来生效与 HC/人数/FTE 口径**：版本表（`orgUnitVersion`/`positionVersion`/`positionCapacity`）始终写入真实生效值，主表仅作"兼容投影"在立即生效时同步；权威读取路径（如 `position-ledger.service.ts` 的 `assertAvailable`）均读取版本化容量表，未发现关键路径误用主表字段。FTE 三位小数精度口径在前后端多处一致实现。

6. **UI 请求/DTO 匹配**（除缺陷1外）：`profileRequestBody()`、`planningOperationPayload()` 生成字段与对应 DTO/policy 白名单逐项核对一致；JD 草稿编辑态正确省略 `jdId`；能力字典创建/更新字段区分正确。

> 上述"未发现缺陷"结论基于静态阅读，非测试验证结果。

## 结论
本批次在权限隔离、乐观并发、发布不可变性、规划预演原子性与基线冲突检测等关键正确性维度实现扎实，多处采用应用层+数据库约束双重防御。唯一确认的可复现缺陷是**缺陷1**：Web 端 JD 版本选择器的"废止"过滤因依赖后端从未返回的字段而失效，中等严重性的 UI/数据契约不匹配问题，不影响后端数据完整性，但建议修复以避免用户体验混乱和误导性测试覆盖。

## 根执行者核对

已确认JD列表缺少生命周期字段；已增加同租户事务读取来源草稿，返回PUBLISHED/RETIRED，保留旧版内容和绑定。新增单元测试先失败后通过，真实HTTP回归增加对应断言。

审查关于“无iOS代码”的结论不正确：本项目使用Expo React Native，入口为apps/mobile/app/index.tsx，岗位标准为apps/mobile/components/JobStandardsScreen.tsx；没有xcodeproj不能推出无iOS实现。已继续进行移动端类型与Hermes验证；真机验证仍未完成。
