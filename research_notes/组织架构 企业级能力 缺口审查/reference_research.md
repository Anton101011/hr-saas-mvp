# 成熟 HR 组织与岗位规划范式研究

研究日期：2026-10-29。使用 agent-reach Exa 路由；沙箱首次 DNS 失败，授权联网后 Exa 成功返回 SAP 官方资料，随后用内置 web 搜索与 open 对官方页面交叉核验。本文是产品参考研究，不替代本项目代码审计，不宣称下列功能在本项目缺失或已实现。

## 组织模型与时间机制应如何划分

### Takeaway
行政树只是组织模型的一个视角；法人、业务单元、部门、岗位及矩阵管理关系需要各自明确职责。历史有效状态与“当时系统记录了什么”应分开解释。

### Cited Findings
- Oracle 支持部门、组织、职位等不同树结构，多树与树版本并存，每棵树同一时点仅一个版本有效；树还用于权限范围、审批人与汇总分析。[Oracle HCM Trees](https://docs.oracle.com/en/cloud/saas/human-resources/fawhr/hcm-trees.html)
- 金蝶云星空官方实施手册区分法人组织与下属业务组织，支持独立法人、多事业部、多业务组织模式。[金蝶多组织实施向导](https://open.kingdee.com/k3cloud/help/BAS_CreateOrg.html)
- SAP 的 Position 是生效日期对象，可关联上级职位，任职者随职位层级确定直线经理；对象支持显示/隐藏、标签、翻译、自定义字段、默认值、可搜索项、权限与工作流配置。[SAP Configuring the Position Object](https://learning.sap.com/courses/sap-successfactors-employee-central-position-management-academy/configuring-the-position-object_bf49ecbc-fe31-4909-ace8-202e8e5e5933)
- Oracle 明确区分更正与新增历史：更正可针对过去、当前、未来记录，其示例更正会覆盖原值而不产生一条新的业务变更历史。[Oracle Examples of Correcting Date-Effective Objects](https://docs.oracle.com/en/cloud/saas/human-resources/faucf/examples-of-correcting-date-effective-objects.html)

### Inferences
- 本系统应定义法人/劳动关系、行政归属、预算责任、项目协作四个维度；员工主岗决定行政归属，项目成员关系不能默认赋予行政权限或重复占编。是否需多棵树，应由试点业务决定，不能为了对标立即复制所有树类型。
- 把“查看某天架构”“查看某天当时已知的架构”“预览未来已批准架构”作为不同查询语义；若已有双时态底座，应补用户可理解的入口、字典历史、冲突提示及验收案例，而非重复造表。
- 更正必须留审计和更正理由。Oracle 的覆盖式更正是其业务历史语义，不能据此删掉自研系统审计，更不能声称官方文档要求采用双时态。
- 短期先配置允许的组织类型挂接规则、组织编码唯一性与撤销引用校验；跨法人共享行政组织属于后续显式规则，不能只靠一个 parentId 自动推导合法。

### Gaps
- 读到的金蝶社区文章《用户指引：组织管理》来自官方域名但署名是社区用户，不足以当作厂商一手产品承诺，故未用其支撑核心结论；正式方案需确认具体产品线与版本，不能混称星空、星瀚、EAS 的能力。
- 未核验中国或试点地的法定组织/个人数据规则；本研究不提供合规结论。

## 职位画像、能力模型与 CPO 规划需要什么闭环

### Takeaway
企业级价值来自“职位要求—能力要求—编制需求—规划方案—审批发布”的关联，而非仅展示组织人数。现状数据和假设方案应隔离。

### Cited Findings
- SAP JPB 将岗位族/子族、角色、技能、胜任力与任职画像关联；模板可配置章节及必填项，角色可以设置期望熟练度，岗位画像支持审批后生效。[SAP Managing Job Architecture with Job Profile Builder](https://learning.sap.com/courses/sap-successfactors-platform-administration/managing-job-architecture-with-job-profile-builder-jpb_ba59a2d8-e04d-41d9-812e-eea5a8387995)
- Workday 的组织设计与场景建模在沙盒内移动组织和职位、调整属性，比较 HC、FTE 和人员成本影响；方案可协作、审批，且不直接改实时 HCM 数据。[Workday Set Up Org Design and Scenario Modeling](https://doc.workday.com/admin-guide/en-us/adaptive-planning/org-design-and-scenario-modeling/steps--set-up-org-design-and-scenario-modeling.html?toc=5)
- Workday 同一文档把创建、编辑、查看和审批模型的安全权限分开，并要求职位数据的行级权限；该能力属于其指定产品配置，不能从文档推断所有 Workday 客户默认具备。[Workday Set Up Org Design and Scenario Modeling](https://doc.workday.com/admin-guide/en-us/adaptive-planning/org-design-and-scenario-modeling/steps--set-up-org-design-and-scenario-modeling.html?toc=5)

### Inferences
- 建议第二阶段先完成 JD 模板/审核发布/固定发布版绑定、任职资格与能力库，再做员工能力评估。目标等级与实际评估分开存，评估包含来源、证据、时间和评估人；岗位要求更新不能自动改写员工能力等级。
- CPO 方案至少包含基线、草案版本、增岗/撤岗/迁移操作、HC/FTE差异、职位职级结构、风险与发布时间；必须能解释“哪些改动导致超编”。
- 规划里的人数预算和金额预算分别建模。金额测算可采用自主管理的成本假设、币种与期间，保持算薪引擎、税务和银行发薪排除在外。
- 建议先交付一个方案、一个明确生效日期、双人审核和完整影响清单，再迭代多人协作/并行场景/复杂跨期预算。此优先级是本研究对项目的建议，不是厂商要求。

### Gaps
- 未检查项目是否已有场景或能力模型表，需代码审计补证。
- 官方资料没有为本项目给出 ROI、开发工期或客户所需 SLO；不能虚构性能、可靠性或商业成效数字。

## 变更联动与可配置能力怎样落地且可验证

### Takeaway
成熟系统把同步策略、批量变更、权限和执行日志作为产品能力显式管理。只做到“提交成功”不能证明员工归属、汇报、权限、预算和待办已经一致。

### Cited Findings
- SAP Position Management 可配置职位到任职者的同步时机；矩阵职位空缺时可选择结束关系或查找更高层任职者；未来日期关系可由定时作业同步。[SAP Configuring Position Management Settings](https://learning.sap.com/courses/sap-successfactors-employee-central-position-management-academy/configuring-position-management-settings_e1975254-41b7-4758-8e4c-19ad99aea088)
- SAP 批量职位维护支持选择记录、同批修改、差异审阅、草稿、协作与日志；可配置哪些字段可搜索和修改，并在导入任职时验证职位状态、多人任职与 FTE 容量。[SAP Maintaining Position Data through Mass Changes](https://learning.sap.com/courses/sap-successfactors-employee-central-position-management-academy/maintaining-existing-position-records_de26d260-ee7b-4914-9ec6-fbff1f67e10a)
- SAP 对象配置暴露字段权限和业务规则，Oracle 树权限则与组织/职位层级关联；可配置性并非只有菜单与按钮。[SAP Configuring the Position Object](https://learning.sap.com/courses/sap-successfactors-employee-central-position-management-academy/configuring-the-position-object_bf49ecbc-fe31-4909-ace8-202e8e5e5933)、[Oracle HCM Trees](https://docs.oracle.com/en/cloud/saas/human-resources/fawhr/hcm-trees.html)

### Inferences
- 组织撤并/岗位迁移前应列受影响的子组织、岗位、在岗/兼岗、未入职Offer、HC预留、审批待办、负责人、授权与成本中心；用户为每类引用选择迁移/关闭/保留/阻断，再统一审批发布。
- 建议增加联动处理清单：事件、受影响对象、状态、重试次数、失败原因和对账结果；可靠实现可采用事务内 Outbox 加幂等消费者。Outbox 是工程建议，本次来源未证明任何厂商内部采用该技术。
- 先维护安全的字段与规则元数据：必填、枚举、可见、可编辑、适用组织、有效期、配置版本。不要开放任意执行脚本，也不必首期开发完整低代码平台。
- 完成标准应包括：不同租户隔离、历史/未来/更正日期、并发预算、撤并影响、审批权回收、失败恢复及数据对账；容量与恢复目标需要实测制定。测试通过不等于零缺陷，需持续监控与恢复演练。

### Gaps
- 本组来源不证明本项目已具备备份恢复、部署自动化、安全评估、无障碍或性能压测；应标“未验证”并查仓库与运行证据，不能直接说完全没有。
- 未研究外部第三方 API 接入。采用上述范式完全可以在本系统自研，不要求接入 SAP、金蝶、钉钉或企业微信服务。
