# C7 Claude Code 后端静态审查

已完成只读审查，结论已写入 `/Users/dongxuma/.claude/plans/read-only-review-users-dongxuma-hr-saas-lively-swing.md`。

## 结论摘要

逐项核对了规格中列出的安全关键点，**未发现具体缺陷**（无 file:line 级别漏洞需上报）：

1. **同权限多来源限定**：`accounts.service.ts:22` 同时要求 TENANT 来源的 `rbac.users.assign_roles` + `employees.update` 的员工范围过滤，两者缺一不可。
2. **sessionVersion 与 accessVersion 分离**：角色编辑（`role.service.ts`）只递增 `accessVersion`；账号操作只递增 `sessionVersion`，两套机制互不干扰。
3. **受限 token 隔离**：`jwt-auth.guard.ts:46-47` 在守卫层（先于 `AuthenticatedOnly` 短路）集中拦截，仅 `POST /auth/password` 标注了 `PASSWORD_CHANGE_ALLOWED`，受限 token 无法碰 `/me` 等业务接口。
4. **跨租户绑定**：`migration.sql` 用复合唯一索引+复合外键 `(tenantId,userId)` 从 DB 层杜绝跨租户绑定。
5. **并发绑定 CAS**：`link()` 对账号 sessionVersion 和 Employee.userId 做两次 CAS，失败即整体回滚（Serializable 事务）。
6. **随机密码不落日志**：`provision`/`resetPassword` 的审计记录只含 employeeId/sessionVersion/reason，不含明文密码。
7. **工号不可变**：全仓库确认 `employeeNo` 仅创建时写入一次，无任何 update 语句触碰。
8. **自助资料投影**：`selfProfile()` 返回字段与规格白名单完全一致。
9. **乐观并发**：Employee.profileVersion / Candidate.version / Offer.version 均为"读取比对 + updateMany 二次 CAS"模式。
10. **Offer 身份冻结**：候选人身份变更在 Offer 处于 SENT/ACCEPTED 或有 sentAt/acceptedAt 时被拒绝。
11. **到岗黑名单复查**：`confirmArrival()` 在同一事务内、所有写操作之前执行黑名单检查，命中即整体回滚。
12. **废弃兼容路由**：`PATCH /offers/:offerId/status` 标注 deprecated，expectedVersion 可选，但底层 `updateMany` 仍以事务内读到的实际 version 做 CAS，不构成竞态漏洞；响应统一走白名单投影，无 Prisma 原始对象泄露。

**审查局限**：全部基于静态阅读，未执行代码/测试/HTTP 请求；`.local/people-accounts-review-request.md` 按排除规则未读取；`EmployeeChangeExecutionService`/`PositionLedgerService` 内部实现未逐行复核，仅通过调用契约间接验证。建议后续用单元/集成测试对条目 5、9、11 的并发场景做实际验证以获得更高把握。

本记录为独立静态审查，不代替本项目真实HTTP、数据库约束、浏览器和完整构建验收。审查后关于错误当前密码的状态码及普通改密入口以最终验收源代码为准。
