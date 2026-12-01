# Claude Code 组织架构图方案审查

来源：本机 Claude Code 2.1.228；只读模式。

会话 ID：`dadd7241-28af-4593-ad7c-1502efa795f5`

以下保留审查原文；其中 P0 是审查方对开发前规格阻塞的标记，不代表当前线上事故。

---

我已阅读参考图及以下关键文件，并据此完成只读审查：`overview-model.ts`、`OrganizationTree.tsx`、`OverviewPage.tsx`、`organization-snapshot.service.ts`、`organization-temporal-policy.ts`、`organization-policy.ts`、`schema.prisma`。以下是审查结论（未做任何修改）。

## 总体结论
分析文档方向正确、证据意识强（多处主动标注"无图例证据""待确认"），与现有代码的时间/编制/状态规则基本吻合。但 `departmentDepth` 推导、`在岗`新字段、`POSITION_ROLLUP` 编制模式**目前在代码中完全没有实现基础**，属于需要先设计落地算法再排期的新工作，不是现成字段改名。

---

## 逐问题审查

### 1. 是否误把参考图岗位层级当行政组织？
**未发现问题。** 文档第2节已正确区分"岗位(General Manager/Area Manager/F17-F19…)"与"组织(OPS1-5/Network Operations)"，第3-4节设计只用组织节点，未将岗位职级混入行政树。现有代码（`overview-model.ts`、`OrganizationTree.tsx`）也只消费 `SnapshotUnit`，未引入岗位节点。**结论正确，无阻塞。**

### 2. departmentDepth / treeDepth / viewDepth 是否清楚？公司/BU 顺序非固定是否覆盖？
- `organization-snapshot.service.ts:72-74` 的 `level` 字段确认即文档所说的 **treeDepth**（沿 `parentOrgUnitId` 数祖先层数），目前没有任何 `departmentDepth` 计算逻辑——文档第4节描述的算法是全新设计，不是对现有字段的重命名。**P0：需要先把 departmentDepth 推导算法写成明确规格（含 GROUP、OTHER 两种 schema 中存在但文档未提及的类型如何处理），再进入开发，否则容易出现"用 treeDepth 冒充业务级次"的回归。**
- `schema.prisma` 的 `OrgUnitType` 枚举为 `GROUP | COMPANY | BUSINESS_UNIT | BUSINESS_DIVISION | DEPARTMENT | TEAM | OTHER`，且 `OrgUnit.parentId` 无类型约束，证实"公司/BU 顺序不固定"的担忧是对的，文档的"不要硬编码级联"建议成立。**P1：文档的分级基点描述为"公司/BU/事业部"，已覆盖 BUSINESS_DIVISION，但未说明 GROUP（多见于集团顶层）与 OTHER 落入哪一级，需要补充。**

### 3. 在岗建议与停职占编规则是否冲突？有无重复计数/误导空缺？
- `organization-temporal-policy.ts:3` 确认 `countedEmployeeStatuses = ACTIVE/SUSPENDED/PENDING_EXIT`，与文档描述的现状一致。
- 组织级 `activeCount`/`suspendedCount`/`pendingExitCount` 三个字段**已经存在**（`organization-snapshot.service.ts:87-88`），但只按**直属**（`orgUnitId === o.orgUnitId`）统计，没有子树聚合版本。文档提议的"在岗 = ACTIVE + 有效主岗的 PENDING_EXIT"理论上可由现有字段相加得到，但**子树范围的聚合尚未实现**，需要新增。**P1。**
- 关于文档第5.3节担心的"核定10、在岗9、停职占编1 → 误显示可招聘1"：实际检查 `availableHc` 的计算（`organization-temporal-policy.ts:44`）是 `approvedHc - occupancyHc - reservedHc - pendingHc`，**已经使用 occupancyHc 而非 actualCount/在岗数**，现有代码本就不会出现这个 bug。**这是文档对"新展示字段若被错误复用计算逻辑"的风险提示，不是当前代码的缺陷**，建议审查结论中把这条从"待修复的代码问题"改写为"新字段上线时的实现约束"，避免误导开发认为现状有 bug。
- 组织层面的 `reservedHc`/`pendingHc` **已经**通过 `capacity.direct/subtree`（`organization-snapshot.service.ts:76-81`）聚合自岗位数据，文档第5节"需要补齐占编/预留字段"的描述比实际差距略悲观，可以收敛。

### 4. 编制口径切换、缺失值、父子聚合是否可执行？
- `capacity.direct`/`capacity.subtree` 两种口径在后端**已经分离**，不存在"按节点静默混用 DIRECT/SUBTREE"的现状问题，这点文档的担心在当前代码里不成立（好现象，不需要重构修 bug，只需要新投影直接复用）。
- 但 `summaries` 只在 `orgCapacities.filter(c => c.orgUnitId === o.orgUnitId)` **存在对应 OrgCapacity 记录时才计算**；没有配置 OrgCapacity 的组织，`capacity.direct/subtree` 直接是 `null`——这与文档"未配置显示—"的要求一致，可以直接复用。
- 文档提出的第二种口径 `POSITION_ROLLUP`（岗位汇总，不依赖该组织是否有 OrgCapacity 记录）**目前完全没有对应计算路径**，现有 `positions.filter(p => ids.has(p.orgUnitId))` 逻辑只在存在 OrgCapacity 记录的分支内使用。**P1：需要新增一条独立于 OrgCapacity 存在性的岗位汇总聚合，并清楚标注 `capacityBasis: POSITION_ROLLUP`，不能复用现有 `summaries` 结构。**

### 5. 筛选保留路径是否会让父级指标被误解为只含搜索命中？
实测 `searchUnits`（`overview-model.ts:12-24`）只过滤"哪些节点进入前端数组"，而 `buildTree` 读取的 `directCount`/`subtreeCount` 来自后端对**全量**组织数据算出的 `unit.directCount`/`unit.subtreeCount`（`organization-policy.ts` 的 `organizationSummary`），**不会因为前端搜索过滤而被重新计算**，所以当前代码不存在"父级指标被污染成只含命中项"的 bug。但文档要求的 `contextOnly` 标记（视觉上区分"祖先上下文节点"与"实际命中节点"）**目前前端完全没有实现**，`searchUnits` 返回的是打平数组，没有区分命中/上下文。**P2：新投影需要显式在节点上输出是否为 contextOnly，前端据此做弱化展示，这是新增需求，非修复。**

### 6. 轻量投影、权限、历史一致性、导出是否有遗漏？
- `OrganizationSnapshotService.read`（全文件）已经统一用单个 `at` 时间戳做 `effectiveAt` 过滤，贯穿组织版本、岗位版本、编制、任职、状态，这个"同一 asOf" 模式可以直接被新投影复用，历史一致性设计思路可行。
- 权限方面：当前 `/organization/snapshot` 只校验租户级 `can('organization.read')`（`OverviewPage.tsx:16`），**未发现**它调用 `organization-policy.ts` 中已经存在的 `allowedOrganizationIds`（基于角色 `dataScope: ORG_SUBTREE/SELECTED_ORGS` 的组织级可见性过滤）。**未读取后端 controller/路由文件，无法确认该过滤是否在别处（如 Controller 层）生效** —— 这是本次审查的证据缺口，建议实施前专门确认一下现有快照端点是否已有组织级数据域过滤，再决定新投影是否要补这层权限，避免重复实现或遗漏。
- 导出（SVG/PNG）逻辑在 `OrganizationTree.tsx:60-92` 中已通过 `measure(tree)` 按真实节点数动态算画布尺寸，换成新字段集（4行文本）后需要重新核对节点高度估算（当前 `symbolSize:[170,78]` 是为"3行文本+长名字"设计的），这是实现细节，非架构问题。

### 7. 哪些建议应移出本次范围？
文档自己已经标注了大部分应延后项（状态色、顶部代理负责人卡替换、FTE展示、岗位混排视图），审查同意全部延后，并补充两条建议一并移出：
- §6 投影类型里的 `metricsComplete`/`contextOnly`/`capacityBasis` 等字段设计偏"面向未来"，建议先只实现当期两个口径（ORG_APPROVED_SUBTREE / POSITION_ROLLUP）必须的字段，`UNCONFIGURED` 等补充语义可以留到实现中按需加，不必一次性定型完整 TS type。
- 权限的组织级数据域过滤（第6条提到的 `allowedOrganizationIds` 复用）如果确认现状未接入，应该作为独立子任务排期，不要和"去掉负责人字段+加编制/在岗口径"这个主任务混在一起验收，避免范围蔓延。

---

## 阻塞项（必须在开发前澄清，按优先级）
1. **P0** — `departmentDepth` 推导算法未落地：需明确 GROUP/OTHER 两种类型的处理方式、以及非标准结构（如"部门下挂BU"）的检测/提示规则，并写出伪代码或测试用例。
2. **P1** — 子树范围的"在岗"（onPostCount）聚合、`POSITION_ROLLUP` 编制聚合均无现成代码，需作为新函数设计（可仿照 `organization-policy.ts` 的 `organizationSummary` 模式）。
3. **P1** — 需确认现有组织级权限过滤（`allowedOrganizationIds`）是否已应用于快照/图谱接口，避免新投影遗漏或重复数据域控制。
4. **P2** — `contextOnly`（祖先上下文节点标记）前端目前无实现，需要新投影显式输出。

## 建议收敛后的验收清单（在文档第8节基础上精简）
- 新增 `departmentDepth` 单测覆盖：集团→公司→BU→部门 和 BU→公司→部门 两种顺序下业务级次标注正确；GROUP/OTHER 类型有明确、可测试的处理策略。
- 图节点/tooltip/导出文件均无负责人、直属/下级人数字样。
- 子树范围"在岗"数值与直属 `activeCount+pendingExitCount` 之和在单层组织上一致；多层聚合不重复计数（同一员工在并集中只算一次）。
- `ORG_APPROVED_SUBTREE` 与 `POSITION_ROLLUP` 两种编制来源切换后数字不同且互不覆盖；组织无 OrgCapacity 记录时两种模式均能分别给出"未配置"或岗位汇总值，不是都显示 0。
- 搜索/折叠后，未命中但作为路径上下文的节点有视觉区分（`contextOnly`），其自身统计仍为完整范围值。
- 历史 `asOf` 回溯下部门业务级次、编制、在岗数三者与当时组织结构一致，不被当前状态污染。
- 原有部门管理、负责人配置、HC/FTE 校验、审批路由功能回归无影响（建议附加一次手工冒烟，而非仅靠类型检查）。

以上是完整只读审查结果，未做任何文件修改或命令执行。

---

# 第二轮：补充算法与权限证据复核

同一 Claude Code 会话：`dadd7241-28af-4593-ad7c-1502efa795f5`。

已读取并核对 `organization-temporal.controller.ts`、`permission.guard.ts`、`organization-temporal.service.ts` 三处守卫代码。

## 复核结论

**权限结论：成立，首轮"待确认"可以闭环。** 证据链完整且一致：

1. `organization-temporal.controller.ts:11` 路由声明 `@RequirePermissions('organization.read')`；
2. `permission.guard.ts:9-13` 的 `tenantOnlyActions` 集合显式包含 `organization.read`，且第33-36行逻辑是"若该权限码属于 tenantOnlyActions，则必须存在**同一权限码**对应的 `dataScope==='TENANT'` 角色，否则拒绝"——不存在"借用其他动作的租户角色越权"的路径；
3. `organization-temporal.service.ts:16-21` 的 `grant()` 在 Controller 守卫之后再次独立校验同一条件（`dataScope==='TENANT' && permissionCodes.includes('organization.read')`），属于纵深防御式重复校验，不是漏判；
4. 两层校验通过后，`snapshot()` 的 Prisma 事务本身用 `tenantId: actor.tenantId` 限定读取范围。

因此结论是：**窄范围角色（ORG_SUBTREE/SELECTED_ORGS/SELF）若没有 `organization.read` 的 TENANT 授权，会被直接拒绝（403），不会降级为"全租户可读但未按组织过滤"。** 首轮审查中"未发现代码证据证实该端点已接入 `allowedOrganizationIds`"的表述本身没错（确实没调用这个函数），但补充材料正确指出：没调用它不等于存在越权，因为访问门槛本身是"要么拿到租户级授权要么完全拒绝"，这比"组织级子树过滤"更严格而非更松。该点首轮作为"待确认证据缺口"列出是恰当的，现已验证排除为风险项，应从阻塞项中移除。

对应要求"新图接口本期维持同一租户级边界，不偷偷开放窄角色全租户图"是合理且与现状一致的最小改动范围，无需新设计。若未来要放开窄角色访问，需要新增组织级数据域过滤（目前 `allowedOrganizationIds` 存在但未被这条路径使用），这应作为独立任务，同意不纳入本轮。

## 其余疑点复核

**departmentDepth 算法：设计已基本闭环，仍有两处需要在实现前拍板，不算分析缺陷。**
- 业务容器重置规则（GROUP/COMPANY/BU/BUSINESS_DIVISION 计数清零、TEAM/OTHER 透明）逻辑自洽，能处理"公司在BU之上"和"BU在公司之上"两种顺序，闭环了首轮 P0 关于类型覆盖不全的疑虑。
- "部门下又挂业务容器"时的提示机制属于新 UX/数据质量功能，目前代码里没有任何同类"跨层级结构提示"的先例（`organization-temporal-policy.ts` 的 `assertOrganizationTimeline` 只检查有效性时间线的连续性和循环，不检查类型序列是否合理），这部分是**全新校验逻辑**，建议实现前明确：提示是只读展示（图上标注），还是要落一条 `OrganizationMigrationIssue` 记录（表已存在，`organization-snapshot.service.ts:24` 已经读取该表用于现有迁移问题展示，复用它是合理路径，但需要显式决定"结构异常"是否算一种新的 `kind`）。这是唯一建议补一句话到规格里的点，不算阻塞。
- "parentId 指向未提供的祖先 → 级次未知、不当作真实根"与现有 `effectiveAt`/事务内一次性拉取全量 `orgUnitVersion` 的模式（`organization-snapshot.service.ts:13`）天然兼容，因为祖先链在同一次查询结果里要么完整存在要么确实缺失，不需要额外查询，可行。

**在岗口径：补充材料已准确收敛首轮措辞**，明确"新增显示指标，不是修复 bug"，且重申不碰 `availableHc`/HC 审批公式，与上轮核实的代码事实一致（`availableHc` 已用 `occupancyHc` 而非在岗数计算，未被牵连）。子树去重按员工ID、兼岗不重复计头，这点在现有 `organizationSummary`（`organization-policy.ts:7-9` 用 `seen.add(employee.id)` 去重）里已有同构实现可直接参照，可行性无异议。

**编制两种模式**：与上轮核实一致，`OrgCapacity.SUBTREE` 已分离、`POSITION_ROLLUP` 仍需新函数（现有 `summaries` 依赖 `OrgCapacity` 记录存在性，新模式要独立于它），这点补充材料承认"是新函数"，与首轮结论一致，无新增分歧。

## 尚待确认（非阻塞，建议排期时标注）
1. 跨容器结构提示是否落库（`OrganizationMigrationIssue`）还是纯前端展示——需产品/工程一次性拍板。
2. `departmentDepth` 为 `null` 的 TEAM/OTHER 节点在"按部门级次截断"时的停止规则，补充材料已说明"不绕过已截断的部门祖先"，但具体截断算法（按 treeDepth 还是按最近 DEPARTMENT 祖先数)仍需写成伪代码级别的测试用例。

总体：首轮 P0/P1 中的权限疑虑已被证据充分推翻，departmentDepth 算法疑虑基本闭环，仅剩结构异常提示的落地形式一项需要在开发前明确，不构成新的阻塞。
