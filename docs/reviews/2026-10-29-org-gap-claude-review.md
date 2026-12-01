# Claude Code 组织架构缺口独立复核原文

- 日期：2026-10-29
- 工具：Claude Code CLI 2.1.228，独立新会话，只读模式
- 会话：`c0d269f3-663e-44f3-8f4c-6c016f1a8fc1`
- 原报告：[组织架构企业级能力缺口审查](</Users/dongxuma/hr-saas-mvp/reports/组织架构 企业级能力 缺口审查.md>)
- 请求：[独立复核要求](2026-10-29-org-gap-independent-review-request.md)
- 原始结果：`.local/claude-org-gap-review-20261029.json`

以下保留 Claude Code 原文。其结论属于独立评审意见；后续针对表述边界的澄清另行记录，未改写原报告或以下原文。

---

（说明:本次为只读分析任务,当前环境未提供写文件或退出规划模式的工具,因此直接以下文文本形式交付完整复核意见。）

# 组织架构缺口报告独立复核意见(2026-10-29)

## 一、总体判断与信心边界

主报告整体可信,措辞克制,没有发现"把语义差异包装成漏洞""把规划未实现包装成新发现缺陷"的系统性误判。我对报告引用的关键代码位置逐一核验(snapshot/chart 的 overHc 计算、TENANT 权限限制、角色模型字段、组织变更审批、通用审批对转岗/离职的阻断、免费兼岗默认值),均与源码行为一致,没有发现报告"张大其词"之处。信心边界:我没有运行代码、没有发请求做 HTTP 复现,因此报告中"待专项验证"类结论(真实复现 overHc 场景、容量规模、真机行为)我同样无法转为"已验证",只能确认静态推导链条是否成立。

## 二、需要纠正的结论

逐条核查后,**没有发现严重误判**。只有两处表述可以进一步收紧,严重性均为轻微:

1. **P0-01(overHc 双轨)**:核验后(`organization-temporal-policy.ts:45` 的 `overHc = actualCount - approvedHc` 为人数口径;`org-chart-policy.ts:64/106` 的 `overHc = occupiedHc - approvedHc` 为占编 HC 口径),这确实是两套故意设计不同的指标,不是 bug。报告自己也写了"问题是同名指标未清楚表达,不是已经证明 HC 写入约束失效",这个限定是对的。提醒:下游不应误读为"系统存在双重记账风险",严重性应定位在命名/契约层面,而非数据一致性层面。
2. **P0-02(组织域 TENANT 限制)**:报告已写明"当前非 TENANT 被拒绝属于安全边界,不能直接删校验来开放",限定到位。只是要提醒读者不要因为列了 P0 就误以为这是安全漏洞——它是产品边界决策,不是事故。

两份笔记(code_audit、quality_audit)比报告更细且处处自我纠偏(例如明确写"不能用删除代替禁用""不能把所有列为 P1 的企业能力塞入 MVP"),质量较高,报告对笔记的提炼没有走样。

## 三、得到支持的核心结论(逐项核验结果)

- **overHc 双轨语义**:已用源码验证(见上),snapshot 按实际任职人数计,chart 按占编 HC 计。写入时的容量守卫(`position-ledger-policy.ts` 的 `capacityViolation`)按 HC/FTE 单位逐时间片校验,与展示层指标是两套独立逻辑,**没有证据表明 HC/FTE 容量守卫本身存在漏洞**,报告的限定准确。
- **TENANT 限制与 ORG_SUBTREE 覆盖**:已用源码验证。`permission.guard.ts` 的 `tenantOnlyActions` 硬编码要求 `organization.read/create/update/changes.approve` 等必须 TENANT 授予;`org-chart.service.ts:14` 独立再次检查 TENANT。但 `organization-policy.ts` 的 `allowedOrganizationIds` 和 `employee-scope.service.ts` 已实现完整的 ORG_SUBTREE 向上溯祖先/向下展开子树逻辑,只是没被组织图/快照/字典服务复用。代码注释写明"直到范围化版本存在,窄粒度授权不能解锁租户级查询"——这是产品决策留下的 MVP 边界,不是意外越权漏洞,报告的定性(产品缺口而非安全事故)是对的。
- **角色启停**:已用源码验证。Role 模型没有 status/active/enabled 字段,RoleController 只有 GET/POST/PUT/DELETE,RoleService.remove 只做"有引用即阻断删除",没有禁用/启用/到期/影响预览的旁路实现。结论成立,笔记主动声明"需产品团队核对是否存在未并入本目录的其他版本",这一免责很负责任。
- **角色审批/岗位角色映射/任职带权**:已用源码验证(`workflow.service.ts` 的 `resolveAssignees`、`organization-temporal.service.ts` 的双人审核与版本冲突检测)。组织变更的 DRAFT→PENDING→PUBLISHED 流程确实有"不可自审"、乐观锁版本冲突检测(`_baseVersionId`/`_baseCapacityId`)、同事务发布与事件记录,报告的认可准确。
- **组织/人事异动接通审批执行的缺口**:已用源码验证。`workflow.service.ts:168-170` 对 `EMPLOYEE_TRANSFER`/`EMPLOYEE_SEPARATION` 的 `decide()` 直接抛出 `BadRequestException('Coordinated employee-change execution is not yet migrated...')`,这是**显式、硬编码的执行阻断**,不是推断,缺口真实且触发条件明确:任何人提交此类通用审批后,批准动作都不会落地执行。
- **免费兼岗场景的可构造性**:已用源码验证(`employment.service.ts:76-77`:`hcUnits = input.hcUnits ?? (kind==='PRIMARY' ? 1 : 0)`)。SECONDARY 任职默认 0 HC 但仍占 FTE,报告给出的"1HC/1FTE岗位、A主岗1HC/0.5FTE、B兼岗0HC/0.5FTE"场景在数据模型层面可构造,报告也诚实标注"待真实复现",没有谎称已经跑通。
- **Outbox/事件对账建议的必要性判断**:报告与笔记明确说"本地单库事务继续保留,不必为此拆微服务",只建议在现有 OrganizationEvent 基础上补投递状态/幂等消费/重试,这是面向可靠性而非炫技式架构升级,克制、合理。
- **字典历史/knownAt 适用范围**:已用源码验证(`organization-snapshot.service.ts:79` 返回 `knownAtScope:'ORGANIZATION_DEFINITIONS_ONLY'`),系统自己在接口返回里标注了 knownAt 只覆盖组织定义,报告的结论是对代码自证的复述,没有夸大。

## 四、优先级调整与过度设计判断

- **01(指标字典)维持 P0**,跨端误读 CPO 决策的直接风险,优先级恰当。
- **02(组织域 TENANT→ORG_SUBTREE)维持 P0,但工作量应被重新预期**。`organization-policy.ts` 已有核心算法,主要工作是把 chart/snapshot/catalog 服务从硬编码 TENANT 检查改为复用现有 `allowedOrganizationIds`,并补上下文祖先脱敏投影,这是一次中等改造,不应匹配"重新设计授权体系"级别的资源。
- **03(角色启停)建议维持 P0 且排在 02 之前**,因为这是此前已明确提出的需求,当前是完全空白(不是"部分"而是"零"),比 02 更缺可复用代码。
- **04(异动接通审批执行)建议提升到与 03 同级甚至更前**,`workflow.service.ts` 的硬编码阻断意味着"审批通过了但什么都没发生",这是对业务可信度最直接的打击,且 `employment.service.ts` 已有原子调岗逻辑可复用,改造成本可控,性价比高。
- **07(未知值/零值)与 11(字典历史治理)建议合并为同一批次交付**,两者本质都是"历史/未知状态的统一表达",拆成两个 P1 条目增加认知负担,应共用同一套 known/unknown 设计。
- **19/20(可观测、备份恢复、规模与真机)应继续作为"生产化前门槛"单列,不与 01-04 混在同一批次施工**,报告已把它们放在第四阶段但特别强调"须在实际对外试运行前满足",这个处理是对的。
- **14(胜任力库)、15(CPO 场景)建议明确列入暂缓清单**,当前试点(单国家/地区、组织/岗位/任职/审批为重点)不需要抢在可信闭环之前做能力建模,过早投入属于"堆功能代替产品判断"的风险。
- **17(租户配置发布/多租户运营)继续维持 P2 下压**,单租户部署场景下不应提前做配置平台。

## 五、新遗漏与最小验证清单

### 有价值的增量遗漏
1. **组织变更审批通知对象目前是"全部拥有 `organization.changes.approve` 的 TENANT 管理员"**(`organization-temporal.service.ts:121`),人数增长后会出现审批人过多、责任不清。报告 04 的方案中未提到审批人路由收敛,建议补充。
2. **`Role.update` 已有"岗位已映射角色不能升级为 TENANT/安全管理权限"的最小特权保护**(`role.service.ts:61-62`),这是值得在"已实现基础"中正面列出的治理细节,报告正文未单独点出,建议补充,减少"角色权限管理完全空白"的误读。
3. **最后一个可用管理员保护**(`role.service.ts:101-105`)已存在,两份笔记提及但报告正文未单列,应补进"已实现基础",避免复核者误以为 03 是从零建设。

### 最小验证清单(按优先级)
1. 构造报告给出的主兼岗免费兼岗场景,分别调用 snapshot 与 chart 接口对比 overHc/staffingStatus 实际输出,验证语义分歧是否如推导。
2. 用非 TENANT 但有 ORG_SUBTREE `organization.read` 的测试账号请求组织图/快照接口,确认当前确实被拒绝。
3. 走一次组织变更 submit→approve 全流程,检查 OrganizationEvent 产生后受影响的待办/通知是否实际送达。
4. 对 `EMPLOYEE_TRANSFER`/`EMPLOYEE_SEPARATION` 调用 `decide()`,确认确实抛出阻断异常。
5. 检查角色删除遇到引用时的报错行为,确认没有隐藏的"强制解除关联后删除"旁路。

## 六、独立推荐的下一批最多五项任务

1. **接通组织/异动通用审批执行**(对应报告 04):解除对 EMPLOYEE_TRANSFER/EMPLOYEE_SEPARATION 的硬编码阻断,复用现有原子调岗逻辑,做到审批通过即执行、冲突显式失败。
2. **统一指标字典与跨端对账**(对应 01):先定义口径文档与契约命名,再同步改造 Web/iOS 展示。
3. **打开组织域 ORG_SUBTREE 查询**(对应 02):复用已有 `organization-policy.ts` 算法改造 chart/snapshot/catalog 的权限检查与投影,补祖先脱敏。
4. **角色启停与影响预览**(对应 03):新增状态字段与启用/禁用 API,禁用前列引用影响,保留最后管理员保护。
5. **未知值/零值与字典历史统一语义**(合并 07+11):定义 known/unknown 约定并应用到 snapshot 的 `approvedHc ?? 0`,同时给字典补版本化或事实冻结。

### 暂缓清单
- 胜任力库与岗位匹配(14)、CPO 场景沙盒与预算版本(15):依赖 13 尚未完成,过早投入属于堆功能。
- 租户配置发布/多租户运营平台(17):单租户试点阶段不需要。
- 多视图/时区语言(18)、法人与行政组织分离(09)、矩阵投入分配(12):均为"已规划未实现",试点阶段可暂不启动。
- 大图性能与 iOS 真机专项(20)、备份恢复演练(19):作为对外试运行前门槛单独排期,不与治理类任务抢资源。
