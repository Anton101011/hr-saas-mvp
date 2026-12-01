---
title: 人事 SaaS 全量产品架构与分阶段建设蓝图
date: 2026-10-27
tags:
  - HR SaaS
  - 产品架构
  - 全量模块
  - 业务流程
---

# 人事 SaaS 全量产品架构与分阶段建设蓝图

> [!abstract] 范围说明
> 本文把绩效、学习、福利、人才发展、员工服务、健康安全、排班和劳动力规划等相邻业务域纳入**产品总体架构**。它们不因此变成当前可运行 MVP 的功能；按依赖分阶段建设。单国试点、纯自研 HR 业务、不接钉钉/企业微信业务服务、薪酬 MVP 只展示结果等既有约束继续有效。

## 1. 产品定位与架构原则

- **目标用户**：HR/HRBP、招聘人员、直线经理、审批人、员工、薪酬/考勤专员、系统管理员。
- **产品形态**：多租户 SaaS；Web 管理后台 + iOS 员工与主管 App；同一身份、权限、流程和业务 API。
- **架构原则**：共享员工主数据；业务模块按领域边界拆分；流程状态统一；权限与数据范围统一鉴权；所有关键变更可审计。
- **自研边界**：自研组织、员工、招聘、审批、消息、权限及本文模块。iOS 系统推送等基础设施可作为传输渠道，不承载业务数据和流程。
- **地域策略**：一期单国家/地区试点；多国家法规、税务、假期规则作为后续国家包设计，不在当前版本实现。

成熟 HCM 套件将 Core HR 与招聘、假勤、薪酬、员工体验、人才管理、规划和分析连接，但也将这些业务作为不同领域组合。本文以该领域划分搭建全量蓝图，并用 [[MVP_MODULE_BENCHMARK]] 记录来源和取舍。[Workday HCM](https://www.workday.com/en-us/topics/hr/human-capital-management-software.html) · [Oracle HCM](https://www.oracle.com/human-capital-management/hr/) · [SAP SuccessFactors 2026](https://www.sap.com/documents/2026/04/36eef978-487f-0010-bca6-c68f7e60039b.html) · [金蝶 AI HR](https://www.kingdee.com/products/hcm.html)

## 2. 全量模块地图

| 领域 | 模块 | 核心对象/职责 | 主要角色 | 端侧重心 |
|---|---|---|---|---|
| 平台底座 | 租户、公司与组织 | 租户隔离、公司/法人、部门树、职位、汇报关系、地点 | 管理员、组织管理员、员工 | Web 配置；iOS 通讯录/组织图 |
| 平台底座 | 用户、角色与数据权限 | 账号生命周期、RBAC、模块/动作权限、本人/团队/组织范围、敏感数据授权 | 系统管理员、HR 安全管理员 | Web 授权；iOS 执行同一权限 |
| 平台底座 | 流程、审批与任务 | 流程定义、步骤、审批人、状态、意见、撤回/转交规则、待办 | 流程管理员、申请人、审批人 | Web 配置/查历史；iOS 快速处理 |
| 平台底座 | 消息与员工服务入口 | 站内消息、待办提醒、通知偏好、业务深链、已读状态 | 全员 | Web 消息管理；iOS 收件箱/推送 |
| 平台底座 | 审计、报表与配置 | 操作追溯、数据导入导出、基础指标、枚举/表单配置 | 管理员、HR、审计员 | Web 报表/维护；iOS 我的操作记录 |
| 人力规划 | 职位与 HC 编制预算 | 组织计划、岗位名额、预算周期、占用与在职人数 | 经理、HRBP、财务审批人 | Web 规划/分析；iOS 申请/审批 |
| 人才获取 | 招聘与候选人 | 招聘需求、候选人、面试轮次、渠道来源、招聘阶段、候选人沟通 | 招聘人员、经理、候选人 | Web 招聘运营；移动端面试反馈/审批 |
| 人才获取 | Offer 与入职 | Offer 版本、签署状态、入职任务、材料清单、待入职档案、返聘校验 | 招聘人员、HR、经理、新员工 | Web 批量办理；iOS 新员工任务/提醒 |
| 核心人事 | 员工档案与任职 | 个人、任职、岗位、合同基础索引、员工状态、历史版本 | HR、员工、经理 | Web 主数据维护；iOS 本人信息自助 |
| 核心人事 | 人事变更与离职 | 入职/转岗/调动/晋升/离职、类型、原因、生效日、交接/停用 | HR、经理、员工 | Web 复杂变更；iOS 申请/审批/清单 |
| 核心人事 | 黑名单与返聘资格 | 联系方式匹配、内部原因、有效期、复核、解除及审计 | HR/招聘授权人员 | Web 限权维护；iOS 不显示敏感详情 |
| 劳动力管理 | 考勤与工时 | 打卡、工时表、班次、工作日历、异常处理 | 员工、主管、考勤专员 | iOS 打卡/个人记录；Web 规则/异常批量处理 |
| 劳动力管理 | 排班与人员覆盖 | 班次模板、排班、换班请求、缺勤覆盖、发布计划 | 排班专员、主管、员工 | Web 排班；iOS 查班/申请换班 |
| 劳动力管理 | 假期与缺勤 | 假别、申请、余额/额度、资格、证明、审批、团队日历 | 员工、主管、HR | iOS 申请/查余额；Web 政策/团队日历 |
| 薪酬 | 工资结果与工资单 | 导入批次、薪资期间、项目明细、发布/撤回、员工本人查看 | 薪酬专员、员工 | Web 导入发布；iOS 查本人结果 |
| 薪酬 | 调薪与薪酬规划 | 调薪申请、薪酬范围、预算、审批、有效日期 | HR、经理、薪酬专员 | Web 薪酬计划；iOS 轻量审批 |
| 薪酬 | 薪资计算与发薪 | 税务/扣款/薪资引擎、支付文件、对账、法定申报 | 薪酬/财务 | **当前不纳入**；未来须单独立项和国家合规设计 |
| 人才发展 | 目标与绩效 | 目标周期、目标对齐、反馈、绩效评估、校准、结果记录 | 员工、经理、HR | Web 配置/校准；iOS 目标更新/反馈 |
| 人才发展 | 学习与发展 | 课程、学习路径、报名、完成记录、技能/资格 | 员工、经理、学习管理员 | Web 课程管理；iOS 学习与提醒 |
| 人才发展 | 人才盘点、继任与职业发展 | 技能、人才评估、关键岗位继任、发展计划、内部机会 | HRBP、高管、经理、员工 | Web 盘点/规划；iOS 个人发展任务 |
| 员工体验 | 福利与员工权益 | 福利计划、资格、登记窗口、员工选择、供应商/计划记录 | 福利管理员、员工 | Web 规则/批次；iOS 查看/登记 |
| 员工体验 | 员工服务中心 | HR 咨询、知识文章、服务请求、分类/分派、SLA、答复 | 员工、HR 服务专员 | Web 服务队列；iOS 提问/追踪 |
| 员工体验 | 健康、安全与事件 | 工作场所事件、报告、跟进任务、隐私隔离 | 员工、安全专员、HR | Web 受限案件管理；iOS 事件上报 |
| 分析洞察 | 人力分析与规划 | HC、流失、缺勤、技能与预算指标；筛选、导出、趋势 | HR、经理、管理层 | Web 分析；iOS 精简团队摘要 |

## 3. 全员生命周期主流程

```mermaid
flowchart LR
  A[组织与职位计划] --> B[HC/预算申请]
  B --> C{审批}
  C -->|通过| D[招聘需求/职位名额]
  D --> E[候选人与面试]
  E --> F[黑名单/返聘复核]
  F --> G[Offer]
  G --> H[入职任务与待入职档案]
  H --> I[在职员工主档]
  I --> J[考勤/排班/请假]
  I --> K[目标/绩效/学习/发展]
  I --> L[工资结果/调薪/福利]
  I --> M[员工服务与消息]
  J --> N[离职/交接/账号停用]
  K --> N
  L --> N
  M --> N
  N --> O[历史档案、返聘资格、审计留存]
```

全流程共用员工 ID、任职 ID、组织/职位 ID、业务关联 ID；申请/审批/操作事件统一留痕。员工在不同任职状态下的门户权限按状态自动切换，离职后停用登录权限，但依法和按企业保留策略保留必要历史记录。

## 4. 核心领域模型与模块关系

```mermaid
erDiagram
  TENANT ||--o{ COMPANY : owns
  COMPANY ||--o{ ORG_UNIT : contains
  ORG_UNIT ||--o{ POSITION : defines
  POSITION ||--o{ EMPLOYMENT : fills
  PERSON ||--o{ EMPLOYMENT : has
  PERSON ||--o| USER : may_login
  USER ||--o{ SERVICE_REQUEST : submits
  SERVICE_REQUEST ||--o{ SERVICE_REQUEST_MESSAGE : contains
  USER ||--o{ SERVICE_REQUEST_MESSAGE : writes
  EMPLOYMENT ||--o{ HR_TRANSACTION : changes
  EMPLOYMENT ||--o{ TIME_EVENT : records
  EMPLOYMENT ||--o{ LEAVE_REQUEST : requests
  EMPLOYMENT ||--o{ GOAL_REVIEW : develops
  EMPLOYMENT ||--o{ LEARNING_RECORD : learns
  EMPLOYMENT ||--o{ BENEFIT_ENROLLMENT : selects
  HC_PLAN ||--o{ HC_REQUEST : authorizes
  HC_REQUEST ||--o{ JOB_REQUISITION : opens
  JOB_REQUISITION ||--o{ APPLICATION : receives
  APPLICATION ||--o| OFFER : results_in
  OFFER ||--o| EMPLOYMENT : creates
  PERSON ||--o{ BLACKLIST_ENTRY : may_match
  EMPLOYMENT ||--o{ PAYSLIP : views
  EMPLOYMENT ||--o{ COMPENSATION_CHANGE : requests
  USER ||--o{ WORKFLOW_TASK : assigned
  USER ||--o{ INBOX_MESSAGE : receives
  USER ||--o{ AUDIT_EVENT : performs
  ROLE ||--o{ ROLE_PERMISSION : grants
  USER }o--o{ ROLE : assigned
```

关键实体归属租户并带创建/更新时间和状态；业务数据不直接复制身份/组织属性快照之外所需的主数据。历史任职/审批事件保留不可覆盖的前后状态快照。工资、健康安全案件、黑名单、绩效评估和个人身份信息使用独立敏感访问策略。

## 5. 权限、流程和消息底座

### 权限

- **功能授权**：模块 + 动作（查看、创建、编辑、审批、导入、发布、导出、配置）。新增模块时必须登记权限目录与数据范围测试用例。
- **数据范围**：租户 → 公司 → 组织子树 → 团队/审批对象 → 本人；每个模块声明允许的数据范围，不能仅靠前端菜单隐藏。
- **敏感字段/案件**：薪酬、健康安全、黑名单、绩效校准等分别配置敏感权限和审计；默认不进入通讯录、普通报表和推送内容。
- **身份**：管理员、HR/HRBP、招聘、主管、审批人、各职能专员、员工；按需组合角色，单一用户可以承担多个角色，但危险权限应支持职责分离。

### 流程

流程实例统一有业务对象、申请人、当前节点、审批人快照、状态、意见、时间和幂等键。MVP 单级审批；后续支持多级与条件分支，但流程设计器独立于业务模块，并校验无环、无审批人、越权和配置发布版本。

### 消息

事件由领域事务写入 Outbox，再由投递任务产生站内信及 iOS 通知。典型事件包括 HC 待批、候选人阶段变化、Offer 到期、入职任务、假期结果、班次变化、绩效周期、学习指派、工资单发布、服务请求回复和离职交接。消息只放摘要，深链落到后端重新鉴权。

## 6. Web 与 iOS 分工

| Web 管理端 | iOS 员工/主管端 |
|---|---|
| 组织、岗位、政策、职位计划、预算、表单和流程配置 | 员工个人资料、组织通讯录、工资单和福利信息自助 |
| 候选人批量管理、面试安排、Offer、入职任务检查 | 待办审批、消息、轻量候选人反馈和入职待办 |
| 考勤/排班配置、异常处理、团队日历和批次操作 | 打卡、班表、请假、换班申请、团队请假概览 |
| 绩效周期、课程目录、人才盘点、薪酬规划、服务队列 | 目标更新、绩效反馈、课程学习、服务请求、个人发展任务 |
| 审计、权限、报表、导入导出、数据修复工具 | 只做本人/团队允许的轻操作，不提供全局配置/批量导出 |

## 7. 分阶段建设与依赖

| 阶段 | 模块范围 | 前置条件/完成标准 |
|---|---|---|
| 0：平台底座 | 多租户身份、组织/职位、RBAC/数据范围、状态机、消息、审计、导入导出 | 权限后端化、租户隔离、关键状态可审计 |
| 1：当前 MVP | HC/预算、候选人/Offer/入职、核心员工/转岗/离职/黑名单、打卡/请假、工资单导入展示、调薪审批、iOS 自助 | 完成一名员工从 HC 到工资单查看的端到端闭环 |
| 2：HR 运营增强 | 排班和团队覆盖、基础工时表、假期余额政策、离职清单、员工服务中心、证明/常见请求 | 以配置版本管理政策；运营队列、超时和权限明确 |
| 3：人才与员工体验 | 目标/绩效、反馈、学习目录/报名/记录、职业发展与继任、福利登记 | 员工/岗位主数据、绩效周期、内容/学习权限、敏感数据策略已稳定 |
| 4：规划与洞察 | 职位级 workforce planning、调薪/薪酬规划、HC 与技能/成本分析、审计控制面板 | 数据定义、指标口径、有效期模型、汇总权限和隐私治理成熟 |
| 单独立项 | 薪资引擎/税务/发薪、多国家规则、复杂排班算法、第三方系统连接 | 需要明确国家法规、运营责任、合规审查和可靠性预算；不会因总架构提及而自动进入 MVP |

阶段 2 的第一条已实现切片是员工服务中心基础闭环：员工创建/追踪请求、HR 回复/更新状态、双方站内通知；知识库、附件、SLA 和自动分派仍未实现。

各阶段是产品路线图，不承诺发布日期。阶段 2 以后先补各模块规格、数据/权限矩阵和独立验收标准，再进入开发。

## 8. 产品边界与非目标

- 纯自研 HR 业务数据和工作流；不调用钉钉或企业微信的考勤、审批、通讯录、消息 API/SDK。
- 当前单国试点；不提前实现全球化法规包、跨国法人隔离、汇率/税务引擎。
- 工资结果展示不等于薪资计算或付款；Excel 来源作为已计算结果数据。
- 黑名单只作授权 HR 的内部复核信号，使用联系方式匹配并可申诉/撤销；不做自动化背景调查或违法歧视性决策。
- 绩效、健康案件、薪酬、学习记录等属于不同敏感级别；不能共享普通员工通讯录权限。

## 9. 竞品依据

- [Workday HCM 产品范围](https://www.workday.com/en-us/products/human-capital-management.html) 与 [HCM 领域说明](https://www.workday.com/en-us/topics/hr/human-capital-management-software.html)
- [Oracle HCM 人力资源基础与员工体验](https://www.oracle.com/human-capital-management/hr/) 与 [全球 HR 模块](https://docs.oracle.com/en/cloud/saas/human-resources/faigh/overview-of-global-human-resources.html)
- [SAP SuccessFactors 1H 2026 模块目录](https://www.sap.com/documents/2026/04/36eef978-487f-0010-bca6-c68f7e60039b.html) 与 [Recruit-to-Hire](https://help.sap.com/docs/successfactors-employee-central/implementing-employee-central-core/recruit-to-hire-business-process)
- [金蝶 AI HR 模块范围](https://www.kingdee.com/products/hcm.html) 与 [用友 YonSuite 用户手册](https://mkp-res.hc-cdn.com/marketplace/public/appv2/attachment/B0A/B2E/E8E/0000000000B0AB2EE8E.20241129064905.66704302331021936755916842853576.pdf)
