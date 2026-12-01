# 项目投入独立审查

I'm unable to write to the plan file or exit plan mode in this session (those tools aren't available here), so I'll deliver the review directly as text.

## 结论
已只读通读全部指定文件（服务/控制器/DTO/策略/迁移/schema/OpenAPI/Web/Mobile/测试脚本），未执行代码、未访问 .env/凭证/.local 文件。**未发现可复现的阻塞性缺陷**。核心的串行化并发、分段结束（含同系列级联取消）、转岗 prepare/批准二次校验、离职原子结束+取消未来，以及未知/零语义，在代码路径上与计划文档描述的口径一致，且已有测试（policy/service 单测、生命周期测试、HTTP 验收脚本）覆盖了这些路径的关键场景。

## 已核实、未发现问题的关键路径

1. **分段拆分与边界** — `apps/api/src/people/project-allocation.service.ts:30-47`：`at` 的推导（省略时取 `max(now, validFrom)`；显式时间拒绝过去/早于 validFrom/晚于等于 validTo）与 `sameStart` 判断一致；拆分时旧行只改 `validTo`、保留原 `plannedFte`，新行继承 `seriesId ?? 旧行id`，与"旧期间保留原投入"口径一致。

2. **同系列级联结束** — `apps/api/src/people/organization-catalog.service.ts:186-201`：`end()` 对 `member` 用 `seriesId ?? id` 回溯整个系列，`overlaps(endAt, null)` 正确只命中端点在 `endAt` 之后（含跨越 `endAt` 的当前段）的行；`validFrom>=endAt` 整段取消，`validFrom<endAt` 截断 `validTo`，与 `apps/api/test/project-allocation-lifecycle.test.mjs` 期望一致，不会误伤 `seriesId` 为 `null` 的独立关系（fixture 中的 `independent` 行验证）。对已结束/已取消的 source 入口直接拒绝（409），不可重复 `end()`。

3. **容量策略** — `apps/api/src/platform/project-allocation-policy.ts`：用整数千分位避免浮点误差；`projectAllocationViolation` 按所有项目/主岗周期的边界点扫描，`active.length!==1`（0个或≥2个有效PRIMARY）即判违规，与 SECONDARY 不计入容量、跨项目合计校验的口径相符。`projectAllocationSummary` 的四态判定（仅主岗已知且无未知项目时计算 `availableFte`）与规格一致。

4. **转岗未来边界** — `apps/api/src/platform/employee-change-execution.service.ts:32-46`：转岗前提校验拒绝"当前主岗尚未生效"和"已存在未来排期主岗"，再用 `assertProjectAllocationCapacity(..., primaryFteOverride=workloadFte)` 模拟新FTE对现有项目投入的容量影响；批准路径（`decideInTransaction`）在执行时刻重新调用 `prepareInTransaction`，等价于"批准再次校验"。

5. **离职原子收回** — `decideInTransaction` SEPARATION 分支（同文件99-107行）先按 `validFrom>=now`/`<now` 分别"取消未来"/"截断当前"处理 `employmentAssignment`，随后对 `virtualOrgMembership` 做同样处理（104-105行），语义与"离职结束当前成员关系、取消未来成员关系"一致，且不区分 `seriesId`，不会漏掉独立关系。

6. **并发/串行化** — 所有写路径均用 `Serializable` 隔离级别；`apps/api/src/platform/api-exception.filter.ts:13` 全局把 `P2034` 等冲突码映射为 409，能覆盖"两笔并发对同一员工不同项目配置投入、只允许一笔成功"的写偏斜场景。

## 非阻塞的接口完整性问题（建议修，非缺陷）

1. **`seriesId` 未进入共享契约** — `packages/database/prisma/schema.prisma:1357` 新增了 `seriesId`，服务端会透传给客户端（`project-allocation.service.ts:53`、`organization-catalog.service.ts:160/201`），`scripts/check-project-allocation.cjs:121` 也直接从裸 JSON 读取 `future.seriesId`；但 `packages/contracts/openapi.yaml` 的 `OrganizationVirtualMembership`（约7518-7563行）未声明该字段，`packages/contracts/src/generated.d.ts:3574-3598` 生成类型也没有 `seriesId`。schema 无 `additionalProperties:false`，运行时不报错，但 TypeScript 消费方（Web/Mobile）无类型支持，与"扩展 OpenAPI 与共享类型"的执行检查项不完全对齐。

2. **权限守卫白名单未收录新路由** — `apps/api/src/auth/permission.guard.ts:24-33` 的 `scopedOrganizationWrites` 收录了 `addMember`/`endMember`，未收录 `ProjectAllocationController.update`。现状行为无差异（服务层已硬性要求 TENANT scope），但若未来给 `organization.update` 引入更细粒度授权，容易被忽略造成不一致，建议留意。

## 范围边界确认（非缺陷）
成本分摊、矩阵挂载、项目目录双时态、iOS 原生真机验证均未实现，代码中无相关逻辑残留或误导性占位；审批发布未接入投入维护（直接维护+审计），均与计划文档声明一致。

## 说明
本次为纯静态阅读，未运行测试/数据库/脚本。建议合并前按计划"执行检查"清单实际跑一遍 `project-allocation-constraints.test.mjs`、`project-allocation-policy/service/lifecycle.test.mjs`、`check-project-allocation.cjs` 及 Web/Mobile 测试以获得运行时确认。
