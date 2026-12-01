# 成本分配独立审查

Write 工具在本次会话中不可用，无法落盘计划文件；由于本任务是只读审查而非代码变更，我直接在此输出完整审查结论。

## 审查范围
计划文档、cost-allocation 服务/控制器/DTO、organization-temporal 服务/DTO、employee-change-execution 服务、Prisma schema 新增3模型与 `20261113030000_cost_allocations` 迁移 SQL、openapi.yaml 成本契约、Web（CostAllocations.tsx、OrganizationRoutePages.tsx、OrganizationChanges.tsx、MyCostAllocations.tsx、AdminLayout.tsx）、Mobile（MyCostAllocationsScreen.tsx、app/index.tsx）及对应测试、check-cost-allocation.cjs、check-backup-restore.cjs。未读取 `.env`、账号凭证、备份文件及 `.local` 目录内容；未执行任何命令或修改文件。

## 结论
**未发现阻塞级（Blocker）缺陷。** 核对的10项一致性/安全要求（10000基点整组唯一有效中心、总部起草/独立审核发布可无update权限、Profile revision基线、Serializable并发、未来生效拆分保留历史与后续排期、SQL延迟100%约束与不可变明细触发器、成本中心停用检查、离职原子回收、自助本人白名单、只存比例无薪酬/FTE推导）在代码与迁移SQL中均有对应实现，并有真实 pglite 约束测试、服务单元测试、HTTP/浏览器脚本覆盖，审查未发现与之矛盾之处。

发现 1 项非阻塞产品完整性缺口：

## 发现

**[建议/P2] 成本分配草稿缺少撤回入口**
- 位置：`apps/web/components/org-routes/CostAllocations.tsx:85-123`（仅有"提交成本分配审批"按钮，DRAFT/PENDING状态均无撤回按钮，也无编辑现有草稿路径）
- 对照：`apps/web/components/organization/OrganizationChanges.tsx:14-15` 显式将 `COST_ALLOCATION` 排除在通用的"编辑草稿/撤回"按钮之外，提示用户去成本分配页处理，但成本分配页未补上该动作
- 后端能力确认存在：`apps/api/src/people/organization-temporal.controller.ts:21,29` 的 `PATCH /organization/changes/:id` 与 `POST /organization/changes/:id/withdraw` 对 `COST_ALLOCATION` 同样生效，service 层未按 kind 限制
- 影响：起草人误填比例/误选中心后无法在UI自助撤回或修正，须等审核人驳回或直接调用API，增加运维负担；不影响数据正确性或权限边界，非阻塞
- 建议：在申请列表中为 `own && ['DRAFT','PENDING'].includes(status)` 补充调用现有 `/organization/changes/:id/withdraw` 的按钮

## 已核对且未发现问题的关键点
- **10000基点+唯一中心**：应用层 `validateCostAllocationPayload` + DB 层唯一索引 `EmployeeCostAllocationLine_tenantId_allocationId_costCenterId_key` + 延迟触发器 `cost_allocation_assert_complete` 双重防护
- **总部起草/独立审核发布**：`organization-temporal.service.ts:130`（起草需租户级organization.update）、`:149-150,209-211`（审核仅需租户级organization.changes.approve，可无update权限），与计划一致
- **Profile revision基线+Serializable**：`_baseVersionId` compare-and-increment 原子声明；`decide()`与离职`endCostAllocations`均在Serializable事务中互斥执行
- **未来生效拆分/历史保留**：source/next切分逻辑、同起点取消重建保留旧明细，逐行核对与`atTime`/`effectiveAt`边界语义一致，并有check-cost-allocation.cjs:117-127断言覆盖
- **SQL延迟100%与不可变明细**：`cost_allocation_no_overlap` EXCLUDE约束、header/line immutable触发器、DEFERRABLE INITIALLY DEFERRED完整性触发器均存在，`cost-allocation-constraints.test.mjs`用真实pglite逐条验证（含级联删除跳过检查路径）
- **成本中心停用+离职原子回收**：`organization-workspace.service.ts:37`阻止停用被引用中心；`employee-change-execution.service.ts:107`在离职事务内与其他任职清理同步调用`endCostAllocations`
- **自助本人白名单**：`self()`仅返回linked/asOf/metadataScope/state/allocation，check-cost-allocation.cjs:151验证query注入employeeId/asOf无法绕过
- **只存比例无薪酬/FTE推导**：契约与前后端展示均仅basisPoints/百分比，未见与薪酬或FTE关联的计算

矩阵挂载与原生iOS验证按说明不在本次范围内，未评估。
