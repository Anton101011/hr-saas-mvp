# 核心人事、招聘与本地员工账号

目标：补齐当前真实后端的Web管理入口及员工自助档案，开通可登录本系统的员工账号。工号保持唯一且不修改已有编码，内部关联继续使用UUID。此批不加入算薪逻辑。

## 员工档案

- Web /people：按工号/姓名/状态搜索分页、详情、新增待入职、确认到岗、转岗/离职申请（类型/原因/独立审批）。状态/组织/岗位不走普通资料PATCH。
- Employee新增profileVersion默认1。PATCH /employees/{id}/profile input{expectedVersion,reason,fullName?,email?:string|null,phone?:string|null}，employees.update对应数据范围，逐字段可写权限复核，明确变更才提交；工号、hireDate、userId、状态、组织岗位等不允许混入。
- 创建联系方式能力由独立GET /employees/form-metadata给出，按employees.create的总部来源字段策略；不能从返回值缺失推断权限。详情HIDDEN不展示值/MASKED只读，不能回传掩码或自动补null。已批准生命周期继续由既有工作流与任职时间轴执行。
- GET /me/profile及同白名单JSON下载：AuthenticatedOnly，强制当前用户绑定员工，返回linked/asOf/profile；profile仅id/工号/姓名/email/phone/入职日期/状态/当前组织岗位职级。无绑定明确false。本人查询不依赖扩大employees.read。

## 本地账号与会话

- User增加sessionVersion默认1、mustChangePassword默认false；Employee.account FK改tenant+userId，保留userId唯一，不能跨租户绑定。
- 同时满足rbac.users.assign_roles的TENANT来源与employees.update对应员工范围才可读账号元数据、开通、绑定、重置。创建不自动分配直接角色，任岗派生权限照既有规则生效。
- GET /employees/{id}/account →{linked,account:null|{id,displayName,email,status,sessionVersion,mustChangePassword}}。
- POST /employees/{id}/account {email}，同事务创建并绑定，返回{account,temporaryPassword}；临时密码随机且只在该响应交付，不进审计/通知/日志。
- POST /employees/{id}/account/link {userId,expectedSessionVersion}，同租户有效且未绑定账号，Employee.userId空值CAS并递增既有User.sessionVersion，不能替换/解绑。
- POST /employees/{id}/account/reset-password {expectedSessionVersion,reason}，随机临时密码、sessionVersion++及mustChangePassword=true，不恢复停用状态。
- POST /auth/password {currentPassword,newPassword}，本人校验当前密码，CAS递增sessionVersion并清mustChangePassword，返回{changed:true,reauthenticate:true}，客户端回登录。
- 新登录显式签ver=sessionVersion、purpose=ACCESS|PASSWORD_CHANGE；登录响应passwordChangeRequired。受限token只能访问改密接口，不能因AuthenticatedOnly放行/me或任何业务。Web/Expo在强制改密分支之前不请求/me。
- 兼容旧token仅把“缺失ver”固定解释为1，数据库sessionVersion大于1必拒；null/字符串/非正整数拒绝。purpose缺失仅兼容ACCESS。重置/改密/绑定提交后旧token401；角色编辑仍只推进accessVersion，保留同JWT即时失权403/恢复语义。密码校验快照对应哪个代次就签哪个代次，不能用旧密码取最新ver。

## 招聘

- Web /recruiting：专用已批准HC选项、候选人新增/维护/筛选、Offer创建/发送/接受/拒绝/取消；接受仅待入职，确认到岗才在职。只提供后台明确支持的按钮。
- 新canonical GET /recruiting/hc-options、/recruiting/candidates、/recruiting/offers使用固定投影/分页；招聘权限本身提供必要HC工作字段，不借用hc.read。招聘授权保持同permission TENANT。
- Candidate/Offer新增version默认1。PATCH /recruiting/candidates/{id}和POST /recruiting/offers/{id}/status使用expectedVersion；canonical状态操作严格CAS。旧接口如保留兼容，须明确deprecated且响应白名单，不静默泄露Prisma原始对象。
- 联系方式修改不允许重写已发送/已接受Offer关联的候选人事实；不强制所有候选人必须有contact，未提供标识不能按姓名猜测黑名单。
- 确认到岗也在同事务复查已知联系标识的黑名单，命中不改变人员/任职/预留；与现有容量校验共同生效。

## 验收

字段隐藏/掩码/写源隔离、工号不变、账号并发绑定及跨租户FK、随机密码一次交付且日志不含明文、受限token无业务权限、改密/重置后旧JWT401、原角色变化403恢复回归；招聘/HC/黑名单/入职原子联动；双端页面、真实HTTP与完整构建验证后部署。
