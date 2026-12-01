# 考勤与请假实施约定

沿用已授权MVP，Web与iOS均自助打卡、申请请假/补卡，主管沿用审批中心；HR可按当前授权员工范围查询。只记录事实与审批结果，不计算迟到、工时、假期余额或薪酬。

## 数据

- Tenant 增加 businessTimeZone（IANA，默认UTC）和 attendanceSettingsVersion。管理员明确配置试点业务时区，不能默认为开发机所在时区。
- AttendancePunch 增加可空 workDate/businessTimeZone/recordedAt；迁移旧记录不捏造这些事实。新自助source=SELF_SERVICE，新批准补卡source=CORRECTION，后者occurredAt为请求时间、recordedAt为批准时间。新记录同员工/业务日/类型唯一；幂等键仍员工内唯一。
- AttendanceCorrection 旧approverUserId改可空，WorkflowTask才是审批人真源；新增businessTimeZone快照，增加WITHDRAWN状态。
- LeaveRequest 增加可空leaveTypeNameSnapshot，新申请固定假别名称；旧记录兼容当前名称。
- 请求关联员工、假别、工作流、旧审批人改租户复合FK；WorkflowInstance增加tenant/id唯一。请假endAt>startAt数据库约束。

## 服务规则

- 写入事务内重查本人 ACTIVE/PENDING_EXIT，拒绝待入职、停职、离职、取消人员；不接受员工ID、租户、状态、审批人或客户端打卡时间覆盖。
- 打卡必填type/idempotencyKey。同key同type返回首次记录，同key异type409。当前业务日已有该类型打卡则409，支持日内上/下班各一次；多班次不在本期范围。
- 补卡必须与当前租户时区下workDate一致，requestedAt不晚于服务器当前时间；保存该时区快照。审批最终批准时，在同事务生成显式CORRECTION来源的打卡，不改原始记录；如已有相同日类型打卡，则整笔审批409回滚。终审仍须验证员工可办理。
- 请假必须启用本租户假别，时间合法带偏移且结束晚于开始。申请与工作流同事务，无流程/无审批人时零残留。
- 请假和补卡仅本人PENDING可撤回。Serializable中认领业务和实例PENDING，取消实例/跳过未决任务/记录WITHDRAWN/通知/审计；与审批竞争只能一个成功。
- 每次任务详情查询与决策均重新检查对应业务权限；终态更新须同时匹配workflowId，避免关联错配。

## 入口与契约

- `/attendance/settings` GET供认证账号读取时区，PUT仅总部organization.update，payload含expectedVersion/timeZone。版本冲突409。
- `/leave-types` GET供已授权考勤/请假账号读取有效类型；POST/PATCH仅总部organization.update维护code/name/active。
- `/attendance/punches` GET、`/leave-requests` GET、`/attendance/corrections` GET：page/pageSize、mine（员工自助true）、employeeId（可选，仅在原有数据范围内筛选）；返回items/total/page/pageSize/linked/timeZone。考勤记录查询另含from/to公司日期，缺省近30天，单次最多366天。
- 三类POST沿用原OpenAPI路径；打卡输入移除occurredAt。请假/补卡增加`/{id}/withdraw`。所有响应白名单，列表只附员工工号姓名，不附联系方式。
- Web新增“考勤与假期”页面：本人记录与申请、获权员工查询、总部基础配置；Expo首页打卡按钮和考勤/请假/补卡进入真实界面。输入失败保留、重试和局部刷新。

## 验证顺序

1. schema增量迁移与真实PG约束测试；旧记录不被伪造日期/时区。
2. 时间助手（时区、DST、日期边界）及自助资格/幂等/审批终态/撤回竞争单测红绿。
3. 真实HTTP隔离租户：跨租户FK拒绝、无模板零残留、多节点末级生效、重复打卡/补卡竞争、撤回与审批竞争、消息本人可见。
4. 双端类型、Web交互和生产/Hermes构建，独立只读审查及完整回归后部署。

## 审查后锁定

- 实时幂等键仅接受UUIDv4并归一小写；补卡派生固定`correction:<requestId>`保留命名空间。两种来源共享业务日/类型唯一约束。旧记录workDate为null兼容，读取仍按occurredAt范围，不补造旧快照。
- mine缺省false保持管理范围查询；员工UI显式true。mine=true且employeeId不是本人返回400。linked仅表示当前账号绑定情况，不影响未绑定HR的mine=false合法查询。
- from/to包含首尾公司日期，查询转换为半开UTC区间；366天为包含首尾的天数。页面查询时区与每条记录的快照时区分别展示。
- 补卡终审只用保存的businessTimeZone/workDate；旧申请缺失时区时返回409要求重建，不能自动伪造。单日唯一冲突应回滚任务/业务/派生记录整笔事务。
- 假别维护code稳定，新增version用于PATCH expectedVersion防覆盖。假别读取允许leave.read、leave.create、attendance.read、attendance.correct或总部organization.update任一；控制器不把这些写成RequirePermissions的AND关系。
- 终审及幂等重试仍须事务内复核自助资格。流程PENDING/currentStep CAS必须在中间节点也执行，撤回与中间审批同样只能一个认领成功。

## 实测并发修正

真实HTTP复现Prisma UnknownRequestError内SQLSTATE40P01：撤回原先先业务后实例，批准先实例后业务，产生反向锁序。撤回已改为先工作流实例与任务，再业务CAS；失败仍同事务回滚，测试保留唯一成功者断言。固定指定审批人不单独授予范围外业务权限，必须重新读取同businessPermission的有效角色/岗位来源并验证组织范围。
