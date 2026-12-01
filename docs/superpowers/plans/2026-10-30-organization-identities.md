# 第四批B：独立法人、经营单元与组织归属

目标：补齐09的独立维度，维持原行政树、HC/任职和授权规则。行政COMPANY/BU不自动变成法人/经营主体，组织法人归属不等同劳动合同雇主或薪酬归属。

模型：OrganizationIdentity(kind=LEGAL_ENTITY/OPERATING_UNIT)存不可变编码/身份与版本计数；OrganizationIdentityVersion存名称、启停、validFrom/validTo及recordedFrom/recordedTo，按现有组织双时态方式保留知识历史。OrgUnit及OrgUnitVersion追加可空legalEntityId/operatingUnitId，版本中显式绑定；NULL表示未配置，不从行政名称或父链推断。

审批：初始主体建档为总部organization.create，后续名称/启停用新增ORG_IDENTITY组织变更类型，复用起草/提交/独立审核、expectedVersion、基线和发布事件。组织归属通过现有ORG变更或ORG_UPDATE规划操作发布，不新增另一套审批表。主体历史追加生效，不能覆盖已有预约版本；旧行关闭recordedTo并克隆旧有效段，新定义产生新版本。停用主体前必须解除仍有效或已预约的活跃组织引用。

校验：同租户、身份kind匹配、有效主体版本连续覆盖活跃组织整个绑定期间；重新启用组织也检查归属。总部权限配置主体或变更归属，窄域仍可维护不变的组织元信息。缺失主体历史不当作已配置，祖先仅路径投影需隐藏新归属字段。已批准未来不能提前影响当前快照，knownAt查询不得使用后来才发布的定义。

前端：架构设置新增法人/经营单元页，展示主体有效版本、发布记录和变更申请；部门抽屉由总部配置两项显式归属（仅真正变化时提交），窄域只看授权组织快照的归属。规划ORG操作支持两个已有主体ID，预演/差异/基线包含关联身份版本，不能漏掉停用或版本冲突。iOS组织只读详情同步归属，不扩建遗留Swift原型。

最小API：GET/POST /organization/identities，GET /organization/identities/:id/versions；变更沿用/organization/changes，kind=ORG_IDENTITY或ORG，发布沿用现有端点。HQ同一grant TENANT+对应action；主体列表支持kind、asOf、knownAt。响应shape由后端落地后同步契约。

验证：先红测，数据库同租户与kind、有效段/知识段不重叠；非法归属/主体停用零写入；两个审核人、基线冲突、未来及knownAt回溯、姓名维护不清空归属、scoped旧字段维护和祖先脱敏；规划关联身份变更冲突；Web/iOS和完整既有回归，Claude Code只读审查、备份恢复后部署。

分工：根负责schema/迁移/模块/契约和最终验收；身份后端负责Identity服务与Temporal/Snapshot；创建与规划后端负责两个创建入口/Plan及其DTO；前端负责治理页/部门/规划/iOS只读。不得重建数据库、引入外部企业API、薪资引擎或自动推断法律雇主。
