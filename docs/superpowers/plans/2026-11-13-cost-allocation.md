# 员工成本分配审批实施计划

**Goal:** 将员工按有效期分配到一个或多个财务成本中心，整组比例100%，经过独立审批发布并保留历史，提供Web与员工自助。
**Architecture:** 复用OrganizationChange新增COST_ALLOCATION类型。EmployeeCostAllocationProfile记录租户员工唯一时间轴revision，EmployeeCostAllocation存一个完整分配期间，EmployeeCostAllocationLine存整数基点和发布时的成本中心名称/编码。10000基点等于100%。所有发布和人事联动使用Serializable事务。
**Tech Stack:** NestJS、Prisma/PostgreSQL、OpenAPI、React/Ant Design、Expo。

## 数据与一致性

1. Profile含id/tenantId/employeeId/revision，租户员工唯一。Allocation含id/tenantId/profileId/employeeId/versionNo/changeId/validFrom/validTo/cancelledAt/reason/recordedAt，非取消期间同员工不重叠。Line含id/tenantId/allocationId/costCenterId/basisPoints/codeSnapshot/nameSnapshot，整组中心唯一，每条1..10000基点。
2. SQL延迟约束触发器保证每个存续Allocation提交时合计10000，禁止空组。明细内容发布后不可变。Header删除级联明细，隔离测试先删header再跑通用DMMF清理。
3. 未配置明确UNCONFIGURED，不推导默认比例。新配置只允许当前/未来，发布时切分覆盖该日期的期间，保留前半历史和已有后续排期。日期完全相同的未来配置取消旧组并新增，保留旧明细。成本中心编码名称取发布时快照，已发布组的标签不随字典改名。
4. 草稿提交捕获Profile的revision基线，批准再次比对并验证当时员工/成本中心可用。另人审批、状态版本、通知/审计/组织事件沿用现有组织变更。成本中心停用需检查当前/未来引用。离职结束当前组、取消未来组、推进Profile revision。

## 接口契约

- 通用POST /organization/changes，kind=COST_ALLOCATION，resourceId=employeeId，payload={items:[{costCenterId,basisPoints}]}，其他reason/effectiveAt/expectedVersion沿用现有契约。items最多20条，合计10000。
- GET /organization/employees/{id}/cost-allocations?asOf，总部organization.read。返回{employeeId,timelineVersion,asOf,state,metadataScope,allocation,history}。
- GET /me/cost-allocations，登录员工本人当前配置，返回{linked,asOf,state,metadataScope,allocation}。不返回原因、其他员工、审批人或历史列表。
- metadataScope=CONFIGURATION_SNAPSHOT，state=CONFIGURED|UNCONFIGURED。allocation/history条目含{id,versionNo,validFrom,validTo,cancelledAt,items:[{costCenterId,code,name,basisPoints}]}。

## 执行检查

- [x] 建模、增量迁移、租户FK/期间约束/延迟100%约束与不可变明细验证。
- [x] 先红测再实现纯载荷校验、发布/基线/离职清理及本人白名单。
- [x] 接入组织变更的保存、提交、独立审批和原子发布，处理成本中心停用并发及离职联动。
- [x] Web架构设置新增成本分配页，支持员工查询、完整比例草稿、提交审核、历史和时点查询。员工Web/iOS自助入口只读。
- [x] 真实HTTP覆盖并发、失效版本、零部分写入、未来/历史切分、中心改名快照、停用约束、离职回收、跨租户和本人隔离。
- [x] 独立审查、全量测试/HTTP/浏览器、备份恢复、Web构建与Hermes通过后部署3000，输出COST_ALLOCATION_DONE。

COST_ALLOCATION只维护归属比例。项目投入与成本比例由不同配置表达。项目矩阵挂载继续按独立阶段落实。原生iOS验证需要完整Xcode环境，当前记录类型和Hermes验证结果。
