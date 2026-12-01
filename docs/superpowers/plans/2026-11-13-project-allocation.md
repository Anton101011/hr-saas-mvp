# 项目人员计划投入实施计划

**Goal:** 在现有项目成员期间上记录计划投入FTE，提供管理员指定日期调整及员工双端只读，并在任职变化时保持容量一致。
**Architecture:** VirtualOrgMembership增加plannedFte(nullable Decimal(4,3))、version(default1)、seriesId(nullable UUID)。null为未知，0为明确零。项目关系与行政任职分别维护。调整采用Serializable事务和expectedVersion，生效点分段旧成员期间，旧期间保留原投入，新期间新增成员行，seriesId保留同一成员关系的期间关联。结束一段时同步结束同系列后续排期，独立新成员关系保持单独管理。PROJECT以外的虚拟组织投入保持null。
**Tech Stack:** NestJS、Prisma/PostgreSQL、OpenAPI、React/Ant Design、Expo。

本批使用现有organization.update总部权限管理投入。与成员新增相同，由具备权限的HR直接维护并留审计。矩阵挂载、成本分摊和统一审批发布属后续步骤。本轮不据此勾选主计划12全部完成。

## 口径与接口

- POST /organization/virtual-memberships/{id}/allocation
  body {expectedVersion:integer>=1, effectiveAt?:带时区ISO时间, plannedFte:number(0..1,精度3)|null, reason:string(3..500)}。
  omitted effectiveAt取server now与成员开始时间较晚者，显式时间需>=now且在成员半开期间内。已取消/已结束、非PROJECT、离职员工拒绝。返回新期间成员，plannedFte为number|null。
- 各项目同一员工已配置FTE合计在所有期间边界不得超过当时有效PRIMARY任职FTE。没有有效PRIMARY时正投入拒绝。未知关系可逐一配置，已知合计受约束，完整覆盖前自助汇总明确UNKNOWN。SECONDARY不增加可投入容量。
- 自助响应成员附plannedFte(number|null，可选字段兼容旧构建)。汇总allocation包括primaryFte:number|null、knownProjectFte:number、unknownProjectCount:integer、availableFte:number|null、status:UNKNOWN|AVAILABLE|FULL|OVERALLOCATED。availableFte仅完整覆盖且主岗已知时计算。目录标签范围维持当前。
- 转岗prepare及事务内执行检查新PRIMARY容量，FTE降低导致冲突时整个转岗/审批回滚。任岗新增/到岗日期调整也复用校验。离职事务结束当前成员关系、取消未来成员关系。旧成员数据回填plannedFte=null。

## 执行检查

- [x] 先写期间峰值、未知/零、主兼岗、未来边界红测，再实现纯计算及事务查询校验。
- [x] 增量迁移投入/版本及期间关联三列与合法数值约束，保留现有成员不重叠/租户约束，验证旧记录保持未知。
- [x] 先写调整投入冲突/分段/并发基线测试，再实现投入维护API及审计。
- [x] 将容量校验接入任职和转岗，离职清理当前/未来成员，验证冲突零部分写入。
- [x] 扩展OpenAPI与共享类型，Web字典维护投入表单、当前/历史投入，Web/iOS自助显示汇总和每项投入。
- [x] 真实HTTP隔离租户验证跨项目、未来半开边界、部分工时、并发、过期版本、跨租户、离职收回与HC零变化。
- [x] Claude Code审查、全量回归、生产构建和Hermes通过后更新3000，输出PROJECT_ALLOCATION_DONE。

本项目没有Git元数据，直接按文件边界开发。原生iOS验证继续记录环境限制。每次验证成功按用户要求输出MILESTONE，不提前输出整体ORGANIZATION_MODULE_DONE。

最终验收 2026-11-13T01:54:09-0300，360 API＋109 Web＋12 DB＝481项，八组真实HTTP、十二组浏览器、Web生产构建和iOS类型/Hermes通过。源码指纹 0d678f3259f6482e616b3a6fc03bc2ea4cdf05ac65e20a50d7e9e62d48470813。本地3000更新为 .local/project-allocation-verified，原生iOS仍缺少完整Xcode。
