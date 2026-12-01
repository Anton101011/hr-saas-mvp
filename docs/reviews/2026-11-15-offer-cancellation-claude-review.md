# HR SaaS 关于 Offer 撤销 / 入职前取消清理逻辑的只读代码评审

## 评审范围与方法说明
仅读取并分析指定的 5 个文件（`employee-affiliations.ts`、`headcount.service.ts`、`employee-change-execution.service.ts`、`cost-allocation.service.ts`、测试与验收脚本），未运行任何命令、未执行测试/脚本、未修改任何文件。

---

## 一、确认无误的部分

1. **事务原子性**：`headcount.service.ts:190-260` 的 `updateOfferStatus` 整体包在单个 `this.prisma.$transaction(..., { isolationLevel: Serializable })` 内，所有写操作（assignment 清理、affiliation 清理、cost 清理、employee/user 状态更新、审计日志）都在同一 `tx` 中执行；任何子步骤抛异常（如 409）都会使整个事务回滚，不存在"部分落地"的风险。单测 `offer-affiliation-cancellation.test.mjs:30` 也显式断言了 `isolationLevel === 'Serializable'`。

2. **租户隔离**：审查范围内所有 `findFirst`/`updateMany` 都显式携带 `tenantId`（来自 `actor.tenantId` 或函数参数），`endEmployeeAffiliations`/`endCostAllocations` 也都要求显式传入 `tenantId`，没有发现跨租户越权查询。

3. **仅限"入职前"可撤销**：`headcount.service.ts:231-232` 明确要求 `employee.status === 'PRE_ONBOARDING'`，查不到即抛 `ConflictException`（409）。这正确阻止了已到岗员工（`ACTIVE` 等状态）走撤销分支，与验收脚本 `check-offer-affiliation-cancellation.cjs:138-143`（`confirm-arrival` 后撤销应返回 409、`offer`/`employee` 状态不变）设计的预期一致，未发现回归风险（但见下文"证据局限"——我未能真正运行此脚本）。

4. **当前/未来关系与成本分割清理逻辑正确且自洽**：`employee-affiliations.ts:6-13` 与 `cost-allocation.service.ts:72-76` 的 `endCostAllocations` 均采用相同模式——"未来"记录（`validFrom >= at`）整体标记 `cancelledAt = at`，"当前"记录（`validFrom < at` 且仍 open）仅收尾 `validTo = at`；两条查询的边界条件（`gte`/`lt`，`validTo: null` 或 `gt`）互斥且无重叠/无遗漏。这与该模式在代码库其它位置（如 `organization-catalog.service.ts:197-198`）的用法完全一致，是项目既定约定，非本次新增风险。

5. **Revision 失效机制**：`cost-allocation.service.ts:75` 在 `endCostAllocations` 末尾对 `EmployeeCostAllocationProfile.revision` 做一次 `increment`，使任何携带旧 `_baseVersionId` 的待批草稿在之后 approve 时，因 `publishCostAllocation` 中的 `claimed.count === 0`（`cost-allocation.service.ts:53-54`）而被正确拒绝。`VirtualOrgMembership` 没有单独聚合版本号，而是沿用项目既有的"逐行乐观锁 `version++`"模式（`employee-affiliations.ts:8,12`），与 `organization-catalog.service.ts:197-198` 完全一致，不是缺陷。

---

## 二、发现的具体问题

### 缺陷 1（中高危）：Offer 撤销清理路径未复用既有的"当前/未来拆分"助手，EmploymentAssignment / AssignmentReportingOverride 的处理与同一流程中的 Membership/CostAllocation 语义不一致

- **位置**：`headcount.service.ts:234-237` 对比 `employee-change-execution.service.ts:54-58`（`endAssignmentSources`）与 `100-104`（真实离职 `SEPARATION` 分支）

真实员工离职（`employee-change-execution.service.ts` 的 `decideInTransaction` SEPARATION 分支）对 `EmploymentAssignment` 做了严格的"当前/未来"拆分：
- `validFrom >= now` → `cancelledAt = now`（整体作废，视为从未真正生效）
- `validFrom < now` 且仍 open → `validTo = now`（收尾，保留历史真实发生过）

而 `headcount.service.ts:234-236` 针对"接受后撤销（Offer ACCEPTED→CANCELLED）"的清理，是直接一次性 `updateMany({ cancelledAt: null }, { cancelledAt: now })`，**不区分已经开始（`validFrom < now`）还是尚未开始的 assignment**，一律整体作废。`assignmentReportingOverride.updateMany`（第235行）同理，也是"一刀切" `cancelledAt: now`，而没有像 `endAssignmentSources` 那样对已经生效的 override 做 `validTo` 收尾。

但在**同一次清理**里，紧接着调用的 `endEmployeeAffiliations`（第238行）对 `VirtualOrgMembership` 和 `EmployeeCostAllocation` 却是用了"当前收尾(validTo)/未来作废(cancelledAt)"的严格拆分逻辑。

结果是：对同一个被"撤销"的待入职员工，如果其 Primary Assignment / 汇报关系覆盖（override）的 `validFrom` 已经早于撤销时刻（例如 `plannedHireDate` 早于撤销操作时间），这部分历史记录会被整体标记为"作废/从未发生"（`cancelledAt`），而其虚拟组织成员资格和成本分摊的同期记录却会被标记为"确实发生过、现已终止"（`validTo`）。这在同一笔原子事务、同一次业务含义（"撤销接受前的入职安排"）下，对不同实体采用了相互矛盾的语义，会导致：
- 依赖 `EmploymentAssignment` 做历史回溯/审计查询的报表与依赖 `VirtualOrgMembership`/`CostAllocation` 的报表，对"该员工当时是否真的在岗/在岗期间归属哪个成本中心"给出不一致的结论。
- `employee-change-execution.service.ts` 中已经存在为此场景设计好的 `endAssignmentSources` 私有方法（且已正确实现拆分逻辑），`headcount.service.ts` 却重新手写了一份简化、且语义更弱的版本，存在代码重复与行为漂移风险。

**建议**（仅供参考，未做修改）：将 `endAssignmentSources` 提升为可共享的模块级函数（类似 `endEmployeeAffiliations`），供 `headcount.service.ts` 的撤销分支复用，保证 Assignment/Override 与 Membership/CostAllocation 采用统一的"当前收尾、未来作废"语义。

### 缺陷 2（低危，代码异味）：对必然存在的 Prisma delegate 使用可选链，可能静默吞掉预留释放失败

- **位置**：`employee-change-execution.service.ts:57`
  ```
  await tx.positionReservation?.updateMany({ where: { tenantId, plannedAssignmentId: { in: ids }, status: 'RESERVED' }, data: { status: 'RELEASED', endedAt: now } });
  ```
  同一文件第104行、`headcount.service.ts:237` 对 `positionReservation` 的调用都是直接访问，没有 `?.`。此处的可选链在正常生产环境下（真实 Prisma `TransactionClient`）不会触发（该 delegate 一定存在），但一旦因为任何原因（mock、未来重构、client 版本不一致等）该属性缺失，代码会**静默跳过预留释放而不抛出任何错误**，使"离职/转岗后职位预留必须被释放"这一不变量在无感知的情况下被破坏。这是防御性代码掩盖潜在接线错误的典型反模式，建议去掉 `?.`，让错误显式暴露。

---

## 三、证据局限性说明（无法通过只读评审完全验证的部分）

1. **验收脚本未执行**：`scripts/check-offer-affiliation-cancellation.cjs` 需要本机 `127.0.0.1:55432` 的真实 PostgreSQL、`127.0.0.1:4000` 运行中的 API 服务、`.env` 中的真实密钥，以及环境变量 `ALLOW_LOCAL_HTTP_TESTS=yes` 才能运行。按只读评审要求我没有运行它，因此脚本中关于"真实数据库约束下"的端到端断言（例如第107-143行：撤销后 membership/cost/reservation/assignment 的真实落库状态，以及到岗后撤销仍返回409）**仅通过静态阅读确认了脚本逻辑设计是合理的，并不能证明它在当前代码上确实能跑通**。

2. **单元测试基于手写 mock，不能验证真实 Prisma 查询语义**：`offer-affiliation-cancellation.test.mjs` 中的 `tx` 是手写的假对象（`fixture` 函数），只验证了调用顺序、`where`/`data` 的字面结构是否符合预期，并不是针对真实数据库执行的集成测试，因此无法验证诸如 `OR`/`gte`/`lt` 组合条件在真实 Postgres 下是否真的如预期匹配/排除对应行（例如边界值 `validFrom === at` 的行为，我是通过纯逻辑推导确认其正确性，而非实际查询验证）。

3. **下游影响范围未全量核实**：缺陷1 指出的 `EmploymentAssignment`/`AssignmentReportingOverride` 语义不一致，其在全系统范围内的实际业务影响（哪些报表/快照查询会因此产生错误结果）需要结合 `organization-snapshot.service.ts`、`org-chart.service.ts`、`position-reporting.service.ts` 等超出本次指定审查范围的文件才能完全确认；本次评审仅限定在给定 5 个文件内分析其内部一致性，未对全部下游消费者做穷尽排查。