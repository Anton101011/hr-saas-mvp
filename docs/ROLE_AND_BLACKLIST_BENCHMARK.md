# 权限角色与黑名单设计

## 竞品资料提炼

- SAP SuccessFactors 将权限角色、授权人群（access population）、目标人群（target population）和角色分配分开管理；经理权限可限定在直属下属或组织层级范围。[SAP Role-Based Permissions](https://help.sap.com/docs/SAP_SUCCESSFACTORS_PLATFORM/cdd844b5f0744d238284e937deb73f39/role-based-permissions-experience-for-administrators)
- Oracle HCM 的 Data Role 将工作职责与安全配置的数据范围组合起来，例如按法人或人员安全配置限定可访问对象。[Oracle Data Roles](https://docs.oracle.com/en/cloud/saas/human-resources/faqbs/data-roles.html)
- Workday 区分用户型与组织约束型安全组；角色型权限可限制到承担支持职责的组织，并随岗位变动调整。[Workday Configurable Security Framework](https://doc.workday.com/workday-education/en-us/course-manuals/hcm-core-for-administrators/configurable-security-framework.html)
- 金蝶产品手册将角色作为权限载体，覆盖功能、字段和数据权限，并提供权限报表。[金蝶权限管理](https://help.open.kingdee.com/dokuwiki/doku.php?id=%E7%B3%BB%E7%BB%9F%E7%AE%A1%E7%90%86)；[金蝶角色管理](https://help.open.kingdee.com/dokuwiki/doku.php?id=%E8%A7%92%E8%89%B2)
- 用友 YonSuite 手册将菜单、应用、组织和权限管理列为工作台基础能力。[用友 YonSuite 用户手册](https://mkp-res.hc-cdn.com/marketplace/public/appv2/attachment/B0A/B2E/E8E/0000000000B0AB2EE8E.20241129064905.66704302331021936755916842853576.pdf)
- SAP SuccessFactors 的入职前 Rehire Verification 会在创建员工记录前比对候选人与历史员工，并把匹配交由授权 HR/招聘人员复核。[SAP Pre-Onboarding Rehire Verification](https://help.sap.com/docs/successfactors-onboarding/implementing-onboarding/performing-first-rehire-check?source=redirect)

## 本 MVP 的权限模型

权限矩阵覆盖当前全部业务模块：工作台、组织架构、HC/预算、招聘/Offer、核心人事、考勤、假期、薪酬结果、调薪审批、消息、黑名单、审计、用户/角色。

权限按“模块 + 操作”配置；管理员可维护内置角色权限、创建基于员工/审批人/主管/HR 模板的自定义角色，并为用户分配一个角色。服务端对 API 逐请求校验权限。系统保留工作台访问和系统管理员的角色维护能力。

数据范围继续遵循现有业务规则：员工看本人；主管按直属团队/已分配审批；HR/管理员按当前租户管理范围。自定义角色继承所选基础角色的数据范围和业务操作上限。字段级权限和任意组织树规则留待后续扩展。

## 黑名单行为

- 仅 HR/管理员可查看、新增或撤销；记录对象、姓名、手机号/邮箱、原因、到期日、状态和操作审计。
- 至少填写手机号或邮箱；仅做规范化后的精确联系方式匹配，不按姓名自动判定，避免同名误拦截。
- 创建 Offer 和接受 Offer 时都检查有效记录。命中后阻止继续推进；过期记录不拦截。记录撤销后保留审计历史。
- 该模块用于内部招聘资格/再雇佣复核，不等同外部背景调查或合规判定。

## 明确边界

本次补齐的是已有 MVP 模块的统一权限管理与候选人黑名单。培训、绩效、人才盘点、福利、费用、完整 ATS 等大型套件模块不自动纳入首期，以免越过此前确认的 MVP 边界。
