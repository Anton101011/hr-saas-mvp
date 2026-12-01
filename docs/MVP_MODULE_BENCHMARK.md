# HR SaaS MVP 模块对标与取舍

调研日期：2026-10-27。依据 SAP SuccessFactors、Oracle Fusion Cloud HCM、Workday HCM、金蝶 AI HR/HR 云等公开官方资料，提炼模块边界与共通产品模式。厂商宣传页面仅用于识别产品域，不作为效果或功能质量证明。

全量模块关系、跨端职责、ER 关系和阶段依赖见 [[HR_SaaS_全量产品架构]]。

## 设计原则

成熟 HCM 套件通常共享员工/组织主数据、角色和流程，再组合核心人事、招聘、工时假勤、薪酬、员工体验、人才和分析。Workday 的 HCM 范围还包括人才、学习、福利、规划与分析；Oracle 将 Core HR、Workforce Management、Talent、Payroll、Employee Experience 放在同一 HCM；金蝶将核心人力、组织发展、工时假勤、人才供应、薪酬福利、人才发展和共享服务拆分为业务域。[Workday HCM](https://www.workday.com/en-us/topics/hr/human-capital-management-software.html) · [Oracle HCM](https://www.oracle.com/human-capital-management/hr/) · [金蝶 AI HR](https://www.kingdee.com/products/hcm.html)

本产品首期按既定单国试点范围，建设当前确认的 MVP 业务域；参考它们的业务边界和流程连接方式，不照搬复杂规则引擎，也不扩入学习、绩效、福利等完整 HCM 套件模块。

## 当前 MVP 各模块对标

| 模块 | 成熟产品常见做法 | 本 MVP 采用 | 暂缓/不做 |
|---|---|---|---|
| 工作台与经理概览 | 按经理/员工角色汇总待办、团队动态和人力信号；Oracle Manager Concierge 将待办、招聘、缺勤、薪酬等团队信息放到统一入口。[Oracle Manager Concierge](https://docs.oracle.com/en/cloud/saas/readiness/hcm/26b/hure-26b/26B-hr-wn-f50070.htm) | 待办、申请状态、HC 和员工基础计数；按角色过滤 | AI 建议、风险预测、复杂分析报表 |
| 组织与职位 | 组织、职位、员工任职记录分层；SAP Position Management 支持无任职者的职位规划、人数控制、职位启停，并把已批准空缺交给招聘流程。[SAP Position Management](https://help.sap.com/docs/sap-successfactors-employee-central/implementing-position-management/creating-new-positions?q=position) | 公司/部门/职位、直属上级；HC 申请独立于在职员工并关联预算与招聘名额 | 多重/矩阵组织、职级体系、跨国组织和复杂组织版本 |
| HC 与预算 | 职位/组织维度规划编制，角色化规划与审批，再将批准的新增职位进入招聘。[SAP Headcount Planning](https://help.sap.com/docs/sap-successfactors-workforce-analytics/using-headcount-planning/basic-concepts) | 部门/职位/周期额度、申请、单级审批、可用/占用/在职计数；审批后才可关联 Offer | 多级预算审批、薪酬成本预测、情景模拟和财务计划联动 |
| 招聘、Offer 与入职 | 招聘需求源自已批准岗位，录用后进入待入职/员工记录；Workday Hire 流程连接任务、审批、安全组及员工数据。[SAP Recruit-to-Hire](https://help.sap.com/docs/successfactors-employee-central/implementing-employee-central-core/recruit-to-hire-business-process) · [Workday Hire Process](https://doc.workday.com/admin-guide/en-us/manage-workday/business-processes/business-processes-guidelines/hire-business-process-guidelines--new-.html?toc=6.9.2) | 候选人最小资料、Offer 状态、接受后待入职档案、到岗确认；Offer 前后检查有效黑名单联系方式 | 招聘门户、渠道同步、ATS 自动筛选、电子签名、背景调查和多轮面试编排 |
| 核心人事 | 员工个人与任职数据分开建模；生命周期事务保留事件、原因和历史。SAP Employee Central 区分员工实体与组织/职位基础实体。[SAP Employee Central Data Model](https://help.sap.com/docs/successfactors-platform/sap-successfactors-api-reference-guide-odata-v2/about-employee-central-odata-apis?locale=en-US&source=redirect) | 入职、转岗、离职的生效日、原因、前后快照；离职类型/原因独立字段；账号停用保留历史 | 多雇佣关系、跨国派遣、复杂预定生效、完整电子档案和合同生命周期 |
| 考勤 | 工时记录与假期通常是 Workforce Management 域，可连接排班和薪资，但权限和移动员工自助分开控制。[Oracle Absence Management](https://docs.oracle.com/en/cloud/saas/readiness/hcm/26a/amg-26a/26A-absence-mgmt-wn-t71534.htm) | iOS 上下班原始打卡事件、服务端时间、本人历史；Web 授权查询 | 排班、换班、工时汇总、迟到早退认定、补卡/外勤/围栏及考勤算薪 |
| 假期 | 员工自助申请、主管审批、结果通知是通用闭环；成熟产品可另加余额、资格、累积和国家规则。[SAP Mobile Time Off](https://help.sap.com/docs/successfactors-employee-central/implementing-time-management-in-sap-successfactors/mobile-time-off-features) | 假别、日期/时段、原因、单级审批、状态与通知 | 假期余额、累积/结转、跨午夜及复杂资格规则；不参与薪资 |
| 薪酬结果与工资单 | 员工可在移动端查看个人 pay statement；管理权限与员工自助区分。[SAP Pay Statements](https://help.sap.com/docs/successfactors-platform/managing-sap-successfactors-user-experience/payroll) | HR Excel 导入、校验、发布；员工只看本人已发布结果 | 薪资计算、税务社保、银行付款、薪酬全套核算 |
| 调薪审批 | 薪酬信息通常是独立敏感权限和审批域；与员工任职主数据及生效日关联。Oracle HCM 将 Compensation 作为独立管理域。[Oracle HCM](https://www.oracle.com/human-capital-management/hr/) | 调前/调后、币种、生效日、原因、单级审批与审计 | 薪级带、奖金计划、预算模拟、绩效联动、自动更新工资单或算薪 |
| 审批中心 | 流程定义“步骤、责任人、顺序”，移动端处理待办；SAP 明确支持通过移动设备访问工作流。[Workday Hire BP](https://doc.workday.com/admin-guide/en-us/manage-workday/business-processes/business-processes-guidelines/hire-business-process-guidelines--new-.html?toc=6.9.2) · [SAP Workflow Access](https://help.sap.com/docs/SAP_SUCCESSFACTORS_EMPLOYEE_CENTRAL/7a4a65f1ace44f5ba6e969f7e952674a/9034c8cbc6f244ec9b36c36c71fe0ac6.html?locale=en-US&q=workflows) | HC、请假、调薪等统一待办；当前节点决定可审批人；留意见和操作历史 | 任意流程编排器、多级/条件分支审批、代理审批 |
| 用户与权限 | 常见模式把角色功能权限、可访问人群/组织数据范围分开配置；管理员、HR、主管、员工角色权限不同。[SAP Common Roles](https://help.sap.com/docs/successfactors-employee-central/implementing-employee-central-core/4ffaa9ee25fe4b4096053f507afa0313.html) · [Oracle Data Roles](https://docs.oracle.com/en/cloud/saas/human-resources/faqbs/data-roles.html) | 所有现有模块共用 RBAC 权限矩阵、本人/团队/HR 数据范围；工资、黑名单单独授权；后端校验 | 字段级权限、任意组织树规则、跨法人复杂策略和权限分析器 |
| 消息与员工自助 | 员工手机端聚焦个人假勤、工资单、审批和通知；推送与业务记录权限相互独立。[SAP Mobile Time Off](https://help.sap.com/docs/successfactors-employee-central/implementing-time-management-in-sap-successfactors/mobile-time-off-features) · [SAP Pay Statements](https://help.sap.com/docs/successfactors-platform/managing-sap-successfactors-user-experience/payroll) | Web 配置/批量维护；iOS 打卡、请假、工资单、通讯录、轻审批、服务请求和收件箱；消息点击后重新鉴权 | 社交协作、知识库、AI 助手和多渠道营销触达 |
| 审计与运营报表 | 主数据和流程状态构成统一数据来源；部分产品提供安全/控制监控及综合分析。[Oracle HCM](https://www.oracle.com/human-capital-management/hr/) | 记录关键人事、审批、角色授权、工资批次和黑名单操作；仅做 HC/员工/打卡基础汇总 | 全量审计分析、内控风险模型、自助 BI、预测分析 |

## 完整套件模块的路线图边界

成熟产品还常见绩效、目标、学习、继任、人才发展、福利、健康安全、共享服务、排班和高级 workforce planning。[Workday HCM Scope](https://www.workday.com/en-us/topics/hr/human-capital-management-software.html) · [Oracle HCM Solution Areas](https://www.oracle.com/in/a/ocom/docs/oracle-cloud-hcm-and-superior-employee-experience.pdf) · [金蝶 AI HR 产品域](https://www.kingdee.com/products/hcm.html)。这些纳入全量架构并按阶段建设；当前阶段 1 MVP 与后续阶段的界限见 [[HR_SaaS_全量产品架构]]。

## 从竞品做法收敛出的产品规则

1. 以员工、组织/职位、审批状态和权限作为模块间共享主数据，业务域不复制员工主档。
2. 任何招聘名额都需回到已批准 HC；Offer 接受与待入职/到岗状态保持可追溯关联。
3. 员工自助端展示本人可见数据，管理端按业务职责和数据范围授权；隐藏菜单不能替代服务端校验。
4. MVP 可以采用成熟产品的流程闭环，但不引入它们的国家规则、规则引擎、复杂编排或完整套件能力。
5. 所有消息仅告知有待办/结果；工资金额和敏感身份数据不得出现在推送预览中。
