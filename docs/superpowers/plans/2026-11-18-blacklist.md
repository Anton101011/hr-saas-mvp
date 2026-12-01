# 黑名单本地管理及招聘联动

用途：有权限的HR维护明确联系标识和原因，招聘/建档按同租户联系信息匹配，不按姓名推断或自动评价候选人。

- BlacklistEntry增加version默认1；createdBy改租户复合FK。记录含fullName/phone/email/subjectType(CANDIDATE|FORMER_EMPLOYEE|OTHER)/reason/status/expiry/createdAt/revokedAt/version。创建必须至少一个有效联系标识，邮箱trim小写、电话去除常见格式符并保持可选前导+。不猜国家区号，不用姓名自动拦截。
- GET /blacklist?page&pageSize&status&search：blacklist.read对应TENANT grant，分页及搜索仅同租户，字段白名单。POST：blacklist.manage对应TENANT grant，明确理由，创建与审计同Serializable事务。POST /blacklist/{id}/revoke输入expectedVersion，ACTIVE→REVOKED，保留原始原因与创建记录；无删除/修改事实接口。失效版本或已撤销409。
- expiry日期包含公司业务日末尾，使用Tenant.businessTimeZone解释；过期记录保留但不拦截。UI区分ACTIVE记录状态与当前已过期的有效性。
- 提取共享规范化与检查助手；候选人创建、Offer发送/接受、手工员工建档都在既有事务内复核。联系字段全部为空则不猜测身份；仅返回通用命中冲突，不泄露另一条记录的联系信息或原因。撤销/过期后正常继续。
- Web /blacklist：总部授权下列表、搜索、创建、撤销确认和状态/到期展示。不在员工App展示敏感名单；App相关业务由同一后端检查。
- 验证：来源权限不能借无关TENANT scope、同租户/跨租户隔离、正常化、到期边界、版本并发、招聘/建档原子阻断和撤销恢复；真实HTTP、Web交互和完整回归后部署。
