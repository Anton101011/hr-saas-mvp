# 员工服务与审计查询

范围：员工向共享HR服务队列提交问题，HR接单/回复/更新进度，员工回复并确认关闭；审计仅展示安全操作元数据。不建设SLA、外部客服、邮件或附件平台。

## 数据

ServiceRequest增加version默认1及tenant/id唯一；requester/assignee改User租户复合FK。ServiceRequestMessage的request/sender改租户复合FK，保留不可编辑消息事实。AuditLog.actor改租户复合FK，审计不提供修改/删除接口。

## 工单契约

- GET /service-requests?page&pageSize&scope=mine|queue&status，mine默认，需services.read_self；queue需同permission services.manage的TENANT来源。未关联员工也可以提交自己的服务问题。
- GET /service-requests/{id}，申请人且有read_self，或总部manage；未知/越权404。返回固定字段{id,requestNo,category,subject,status,version,createdAt,updatedAt,requester:{id,displayName},assignee:null|{id,displayName}}。
- POST /service-requests，services.create_self，input{category PEOPLE|PAYROLL|ATTENDANCE|BENEFITS|OTHER,subject1..200,body1..4000}，服务器生成唯一requestNo。主单、首条消息、审计和申请人确认通知同Serializable事务。
- GET /service-requests/{id}/messages?page&pageSize，权限与主单相同，返回items/page/pageSize/total，按createdAt/id倒序，UI将单页按时间顺序呈现。每条{id,body,createdAt,sender:{id,displayName}}，不返回邮箱/电话/IP。
- POST /service-requests/{id}/messages，input{expectedVersion,body}，申请人read_self或总部manage可回帖。CLOSED不能回帖；主单version CAS保证与关闭竞争唯一成功。申请人回复WAITING_EMPLOYEE/RESOLVED时转IN_PROGRESS；员工内容只按文本展示。
- POST /service-requests/{id}/claim，input{expectedVersion}，总部manage，OPEN且未分配时接单给操作者，状态IN_PROGRESS。
- POST /service-requests/{id}/status，input{expectedVersion,status}。总部manage：IN_PROGRESS→WAITING_EMPLOYEE|RESOLVED、WAITING_EMPLOYEE→IN_PROGRESS|RESOLVED、RESOLVED→IN_PROGRESS|CLOSED。申请人read_self仅RESOLVED→CLOSED。终态不可回退。每次变化CAS、审计、通知同事务。
- 队列为总部共享管理范围，指派用于协作说明，不构成额外授权。通知申请人确认/接单/工作人员回复/状态；申请人回复后通知已接单工作人员。无分配时显示队列待接单，不向任意员工广播内容。通知仅固定通用提示，不带问题正文。

## 审计契约

GET /audit-logs?page&pageSize&actorUserId&resourceType&resourceId&action&from&to，audit.read同grant TENANT，所有查询tenantId限定。from/to为明确偏移的ISO时间，若同时提供须from<to。分页最大100。

返回items/page/pageSize/total，item{id,actor:{id,displayName},action,resourceType,resourceId,createdAt}。不透出原始summary、ipAddress或员工敏感快照；业务详情由对应模块自行授权。只读，不把审计查询本身递归写审计。

## 双端与验收

Web /services提供本人/共享队列、创建、会话、接单与状态操作；iOS提供本人提交、消息与关闭确认，移除占位式员工服务入口。Web /audit仅总部获权账号可见，支持上述过滤和分页。

验证租户FK、角色权限来源隔离、申请人/第三人隔离、消息纯文本、版本/关闭竞争唯一成功、关闭后拒绝追加、通知不泄正文、审计响应不含敏感summary，最后完整回归/独立审查/双端构建通过后部署。
