# 组织职位编制的代码事实与企业级功能缺口

## 现有模块真正实现到了哪里

### Takeaway
现有实现已超过单纯组织树演示：有有效期组织/岗位/任职、组织双时态更正、HC/FTE约束、岗位负责人、实虚线关系、JD不可变版本与真实审批。现状更接近“可运行的组织主数据与人事流转底座”，距离可配置、多法人、CPO场景规划产品仍有明显差距。以下为2026-10-29只读静态核查，没有修改业务代码、读取凭据或运行写入测试。

### Cited Findings
- 组织支持集团、公司、BU、事业部、部门、团队、其他；单一行政父节点。有效期版本保存parentOrgUnitId、成本中心、validFrom/validTo，并对组织定义额外保存recordedFrom/recordedTo。— [组织主表](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:267)、[类型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:14)、[双时态版本](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1113)
- Job/Position分离；PositionVersion携带Job、组织、职级、成本中心和多人任职标记；Employee与Position通过带生效期的EmploymentAssignment多对多，支持PRIMARY/SECONDARY、hcUnits、workloadFte。— [Job](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:394)、[任职](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:410)、[岗位版本](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:477)
- 已有组织/岗位HC与FTE有效期编制、预留、审批中需求；岗位容量按HC、FTE、持有人数分别约束，组织约束遍历生效边界，不能简单说“尚无编制管控”。— [岗位容量策略](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/position-ledger-policy.ts:12)、[组织容量](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-capacity.service.ts:10)
- 负责人已绑定岗位，支持PRIMARY、DEPUTY、ACTING与有效期及任职人选择；岗位角色模板也已有有效期，但角色锚点式负责人不是现有模型。— [负责人](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1168)、[岗位角色映射](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:436)、[负责人服务](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.service.ts:125)
- 实线/虚线/项目级岗位关系、任职级覆盖都在底层；Web维护UI仅提供SOLID和DOTTED两项，项目关系尚未形成同等完整入口。— [关系模型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:518)、[任职覆盖](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:537)、[Web表单](/Users/dongxuma/hr-saas-mvp/apps/web/components/organization/OrganizationPosition.tsx:13)
- JD发布创建不可变版本，岗位固定关联版本并防止同一JD版本期重叠；现有JD“版本”不能等同于完整起草审核发布生命周期。— [JD模型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1254)、[发布及关联](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.service.ts:80)
- 组织变更已有独立申请/审核、禁止自审、底层版本冲突检测、审批后有效期发布与事件记录。— [变更事务](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:74)
- 已有虚拟组织与有效期成员，并且明确不改变行政归属；iOS已有组织查询、通讯录、任职和HC申请，不应说“移动端空白”。— [虚拟模型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1295)、[Web成员管理](/Users/dongxuma/hr-saas-mvp/apps/web/components/organization/OrganizationCatalog.tsx:21)、[iOS组织](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:14)、[iOS HC](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/HeadcountScreen.tsx:26)

### 分类与既有路线图对照
- **已实现**：岗位负责人及正/副/代理、岗位角色模板、角色审批人解析；岗位实虚线、有效期任职、HC/FTE约束、基础JD版本、虚拟成员。负责人本身的绑定DTO要求positionId；流程另支持roleId选择器，这两者不要混为“没有角色审批”。— [负责人DTO](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.dto.ts:32)、[角色审批与岗位模板](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:286)、[选择器](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:301)
- **部分实现**：组织树与有限双时态、JD治理、矩阵组织、移动端组织能力、跨模块审批。与路线图的“已有基础”一致，差距需写成闭环增量。— [路线图](/Users/dongxuma/hr-saas-mvp/docs/product/CPO组织规划能力路线图.md:21)
- **已规划未实现**：法人/管理/矩阵分离、可配置类型关系、组织迁移影响预览、岗位画像/JD章节与审核发布、胜任力、CPO场景、季度预算、金额预算、自定义字段、Outbox。— [现有规划](/Users/dongxuma/hr-saas-mvp/docs/product/CPO组织规划能力路线图.md:21)
- **本次新增明确遗漏或未落实验收**：跨读模型人数超额/HC超额命名与对账；组织只读查询的TENANT限定与HRBP子树访问需求；组织变更未接通用画布与移动审批；岗位字典名称/排序的历史治理；项目关系类型底层存在但Web缺入口、职级及预算超额未同步iOS。依据见下表。
- **需验证**：合法零HC兼岗最小场景实际界面、未来改期撤销对历史的完整性、生产量级与真机行为。本次只有静态证据，不能称已运行复现。

### Inferences
- 适合在现有事务与版本底座上分阶段补齐，不需要推倒重写；拥有一个表不等于形成可交付业务闭环。
- SAP或其他厂商特性不是此代码已实现的证据，本笔记不作厂商功能事实判断。

### Gaps
- 本次未通过浏览器逐一手工点击，未复跑已有验收；运行稳定性、性能量级和生产可恢复性不能由静态阅读证明。

## 哪些缺口应优先补齐及如何验收

### Takeaway
最优先的是指标语义统一和业务授权可用性，其次是变更编排/治理。CPO规划、胜任力、JD全生命周期在既有路线图中已提出但尚未实现；不能列成“此前完全没安排”。P0表示在扩大使用范围前优先解决，不等于已发现线上数据泄漏或数据库破坏。

### Cited Findings

| 优先级与状态 | 核实到的缺口与直接证据 | 最小交付与可验证验收 |
|---|---|---|
| **P0 指标一致性风险；静态推导，待真实复现** | 组织图overHc按占编HC−核定HC；snapshot的同名overHc和staffingStatus按实际人数−核定HC。岗位实际人数含主兼岗去重，组织实际人数仅按主岗归属去重。不同指标本可合理不同，但Web CapacityView与iOS用同样“超编”文字，容易将人数超额误读成HC预算超额。— [chart](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:53)、[snapshot](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:37)、[旧metric](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-temporal-policy.ts:42)、[Web](/Users/dongxuma/hr-saas-mvp/apps/web/components/organization/CapacityView.tsx:3)、[iOS](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:52) | 统一字典：组织归属人数、岗位任职人数、占编HC、FTE、预留、待审、可申请、人数超额、占编超额、预算超额分别命名。对同一业务时点与范围，Web/iOS/API可对账；跨层人数不允许简单相加。 |
| **P0 组织数据域产品缺口，非已知越权** | chart、snapshot与catalog服务要求TENANT级organization.read；iOS也明确只给TENANT树，其他人只能看本人任职。已有RBAC组织子树能力不能在组织总览自然复用。— [chart限制](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/org-chart.service.ts:14)、[snapshot限制](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:16)、[catalog限制](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.service.ts:14)、[iOS限制](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:16)、[已有组织域工具](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-policy.ts:23) | 业务负责人/HRBP可看被授权BU/子树；祖先可仅作路径；域外人数、职级、岗位预算不泄漏；根选择、搜索、导出、抽屉均使用同一数据域。未授权用户仍应拒绝，不以移除校验实现。 |
| **P1 组织主数据完整性，部分已规划** | COMPANY只是OrgUnitType；组织树没有法人独立实体、属地/工作地点、法人任职上下文；单父节点不能同时承担行政、法人与成本归属。父链检查覆盖有效期与循环，但不检查公司/BU/部门允许的父子类型。— [OrgUnit](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:267)、[父链校验](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-temporal-policy.ts:7)、[新增验证调用](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/department-management.service.ts:50) | 法人、行政组织、经营单元、工作地点分离；租户配置允许层级和跨公司规则；前后端都阻止无效挂载；历史及未来变更边界均校验。 |
| **P1 变更编排缺口，已有阻断而无迁移闭环** | 组织撤销遇活跃岗位/负责人即阻断；岗位迁移遇现任职和未结HC申请即阻断；岗位撤销要人工结束汇报/JD等。当前OrganizationChange仅单资源payload，无组织方案/批次多资源原子发布模型。— [撤组织阻断](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:154)、[撤并岗位阻断](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/position-definition.service.ts:89)、[单变更](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1325) | 合并/拆分/整部门迁移向导：列人员、岗位、HC、负责人、待办、招聘和权限影响，建立接收映射，预校验、审批、统一生效；任一步失败整批不发布。不能用取消现有阻断代替。 |
| **P1 审批治理不统一，新发现的闭环差距** | 组织变更采用自己的DRAFT/PENDING/PUBLISHED与单reviewer，通知具有审批权的租户管理员；BusinessType无ORGANIZATION_CHANGE，OrganizationChange无workflowId。职位定义/编制进入独立审批，但Job版本直接发布、JD/汇报/字典也直接维护。— [独立审核](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:74)、[通知对象](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:120)、[业务类型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:77)、[Job与Position差别](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/position-ledger.controller.ts:18) | 配置哪些主数据需审批、谁可发布，组织变更接入现有流程画布与移动审批中心，展示变更diff/影响清单；不要求一开始做复杂多级预算审批。 |
| **P1 时间轴完整性，已有绑定历史但字典历史不足** | Grade/Family/Sequence与CostCenter为当前字典，Grade update直接覆写name/rank/sequence；chart明确使用当前字典标签。knownAtScope也明确只覆盖组织定义。岗位/任职/字典尚不是完整双时态系统。— [Grade](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1238)、[覆写字典](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.service.ts:75)、[当前标签声明](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/org-chart.service.ts:30)、[knownAt范围](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:79) | 明确历史查询语义；字典版本或事实快照冻结名称/排序/币种。任职/岗位更正、未来版本改期与撤销、影响预览和权限历史解释分别设计；不能宣传任意时点“全系统当时所知全貌”。 |
| **P1 HC规划能力，已有路线图未实现** | HCBudget是组织+岗位+fiscalYear+plannedCount；PositionCapacity/OrgCapacity有生效期，但尚无方案基线、Scenario、预算版本/冻结、月度投放或差异对比实体。— [年度预算](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:618)、[岗位有效期容量](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:502)、[既有安排](/Users/dongxuma/hr-saas-mvp/docs/product/CPO组织规划能力路线图.md:25) | CPO复制当前组织为草案，调整岗/HC/FTE并演算；A/B方案对比、基线冻结、季度/月度投放；审批后批次生效。草案数据与正式组织完全分离。金额预算作为另一期，不引入算薪。 |
| **P1 JD及能力画像，已规划但尚不完整** | JDVersion只有content、versionNo、publishedAt；publishJD立即创建发布版，没有起草审核/撤版/章节模板/语言、确认签收；schema无Competency/Assessment/JobProfile模型。— [JDVersion](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1265)、[立即发布](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-catalog.service.ts:84)、[既有路线图](/Users/dongxuma/hr-saas-mvp/docs/product/CPO组织规划能力路线图.md:23) | 先JobProfile+JD章节模板+发布审批+固定版绑定，再Competency等级标尺/行为指标/岗位要求；之后才做员工评价证据和差距。不能将空能力表包装成自动胜任度评估。 |
| **P1 矩阵组织及成本分摊，只有基础成员能力** | VirtualOrgMembership只关联员工+memberRole+有效期，无挂载岗位、汇报节点或投入比例；岗位只有一个costCenterId，未见成本分摊百分比实体。实虚线关系另有模型，尚未与项目组织形成闭环。— [虚拟成员](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1308)、[单成本中心](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:477)、[关系](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:518) | 行政归属唯一，项目分配可多条且带期间/FTE/成本比例；项目到期自动结束可查记录；成本分摊按日期验证合计与组织/币种归属，先规划报表，不开发发薪。 |
| **P1 移动端与Web能力未完全同步，UI缺口** | iOS仍读取旧snapshot职位字段，仅JD关联数；Position类型无职级名称、budgetOverHc；页面不展示最近组织图增加的职级和预算超额。组织独立审批也未在移动ApprovalScreen业务类型中。— [iOS类型](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:8)、[iOS显示](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:39)、[移动审批类型](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/ApprovalScreen.tsx:8) | 主管可看授权部门职位职级、HC/FTE风险、JD只读全文与变更差异，完成授权的组织审批；批量导入/完整画布仍留Web，真机专项验证时区和日期选择。 |
| **P2 通用化配置、分类与图谱体验** | 类型是编译期枚举，Family→Category两级、Sequence→Grade独立关联，未见租户自定义字段、层级命名规则、职位子类或分类模板实体。组织总览tree是Org节点；岗位汇报线只在详情列表。— [类型枚举](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:14)、[分类](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1198)、[职级](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1238)、[岗位关系UI](/Users/dongxuma/hr-saas-mvp/apps/web/components/organization/OrganizationPosition.tsx:10)、[组织节点投影](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:90) | 配置字段/必填/可见/生效期、分类层级模板；行政树、职位汇报图、矩阵协作图三种受权限控制的视图；保存个人视图、对比历史、打印分页及大图导出，不把每种组织都强制一套分类。 |

### Inferences
- “人数”和“占编单位”应允许同时存在，不能为了页面一致直接把它们混成一个数。现有守卫在按HC/FTE管控，不可凭显示口径差异断言数据库超编写入漏洞。
- 不能把所有列为P1的企业能力塞入MVP；P1表示目标产品关键路径，可按依赖拆批实现。
- 岗位为负责人锚点已解决多数人员替换场景；如要支持角色锚点，需另设Anchor类型与多人角色解析策略，不能将roleId硬塞positionId。此为可选通用化增量，不是现有岗位方案失效。

### Gaps
- 尚未运行包含多人零HC兼岗的真实HTTP/UI复现场景；指标问题结论是代码可推导的语义不一致风险。
- 本次没有检查所有RBAC角色历史和审计完整性实现，另由安全与运行质量研究覆盖。

## 最小复现与推荐验收顺序

### Takeaway
在添加更多高级菜单前，先建立跨端统一指标字典、组织域授权与变更审批入口，再扩展JD画像和CPO场景。已有独立测试不少，最缺的是同一组边界业务数据跨接口、跨页面的对账验收。

### Cited Findings
- 免费兼岗来自实际服务默认值：SECONDARY默认hcUnits=0，但仍有FTE；容量守卫分别处理holders、hc、fte。— [任职写入](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/employment.service.ts:70)、[容量检查](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/position-ledger-policy.ts:28)
- 可合法构造：P核定1HC/1FTE并允许多人，A在P主岗为1HC/0.5FTE，B在P兼岗为0HC/0.5FTE（B另有主岗，确保个人总FTE不超）。两人ACTIVE时，snapshot岗位actualCount=2、occupancyHc=1、overHc=1且标“超编”；chart对应岗位overHc=0、onPostCount=1。人数2、主岗人数1、占编1均可合理，含糊的同名超编会导致判断不一致。— [snapshot人数](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:39)、[snapshot超编](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-temporal-policy.ts:42)、[chart占编超额](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:99)
- 组织层级人数使用historicalOrganizationRows仅PRIMARY并按employeeId去重，再沿单父链每层计一次；因此上述P岗位任职人数2不能直接当作P所属部门的2个归属人数，B可能主岗在别处。— [历史人数](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-temporal-policy.ts:26)、[层级汇总](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-policy.ts:3)
- 现有测试验证了零HC兼岗容量、图中去重与HC单位、组织历史主岗去重；但staffingMetrics测试只用actualCount与occupancyHc相同的3/3、3/3例子，未见上述跨读模型对账。— [容量测试](/Users/dongxuma/hr-saas-mvp/apps/api/test/position-ledger-policy.test.mjs:10)、[图测试](/Users/dongxuma/hr-saas-mvp/apps/api/test/org-chart.test.mjs:67)、[snapshot policy测试](/Users/dongxuma/hr-saas-mvp/apps/api/test/organization-temporal-policy.test.mjs:14)
- snapshot岗位对缺失编制用approvedHc??0，而chart使用null；正常写入守卫要求编制覆盖，故缺失更可能是迁移/修复边界，不能未经复现声称正常界面一定出现。— [snapshot fallback](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:46)、[chart fallback](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:102)、[覆盖守卫](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/position-ledger-policy.ts:27)

### Inferences
- 第一批验收数据必须包含：主兼岗同人、免费兼岗、收费兼岗、停职、待离职、未核定、明确0、部分时间FTE、跨组织主兼岗、未来调岗、待入职预留、accepted Offer消耗申请。
- 第二批做法人/组织域与整批变更；第三批JD/画像/胜任力；第四批CPO场景和成本模拟。每批都验收“谁可看、哪个时点、什么口径、如何审批、失败如何恢复”。

### Gaps
- 本笔记只作缺口分析，不含生产性能/真机行为承诺，不把以前186项通过结果推断成新发现的边界场景已经通过。
