All reviewed sections match the plan's acceptance semantics, with the Offer-accept flow re-checking the blacklist inside the same transaction before writing employee/assignment/reservation rows (atomic rollback on conflict). This completes my review.

---

# 独立只读审查报告

审查范围：学习计划与黑名单两个功能模块（API、Schema/迁移、Web/Expo UI、共享 OpenAPI、验收脚本）。以下区分"阅读到的断言"（脚本中写的 assert，未实际运行）与"代码静态审查结论"。未发现需要阻断上线的严重（Critical/High）问题；记录若干需要确认的点和代码风格瑕疵。

## 1. 权限与数据范围（学习计划 Learning）

- `apps/api/src/learning/learning.service.ts:46,66,74,101` 均通过 `EmployeeScopeService.where(actor, permission)` 取得与具体 permission 绑定的 scope（`apps/api/src/platform/employee-scope.service.ts:12-49`），`learning.read`/`learning.assign` 各自独立取 scope，不会借用无关权限的 TENANT 授权——与计划文档"固定契约"一致。核实无误。
- `/mine` 路由仅要求 `learning.read`（`learning.controller.ts:14-15`），更新要求 `learning.update_self`（`:20-21`），分配/取消要求 `learning.assign`（`:18,22-23`）。四个权限码分别校验，角色需显式配置多项——与计划一致。核实无误。
- `assign()`（`learning.service.ts:71-82`）对目标员工同时做 scope 过滤 + `status in [ACTIVE, PENDING_EXIT]`，防止越权分配给范围外或已离职员工；`eligibleEmployees()` 同样受 `learning.assign` scope 约束，最多 20 条、字段白名单（`:61-70`）。核实无误。

## 2. 版本/状态机一致性（学习计划）

- `updateSelf()`（`learning.service.ts:83-98`）顺序：先校验本人在职资格 → 查记录（含租户+employeeId 过滤，跨人/跨租户返回 404）→ 校验 `expectedVersion`（不符 409）→ 同状态直接返回原记录（不加 version、不改 `completedAt`，满足"无操作完成时间不变"要求）→ 校验转移合法性（只允许 ASSIGNED→IN_PROGRESS→COMPLETED，顺序跳转/终态退回被拒绝）→ `updateMany` 以 `{id, version, status}` 做 CAS，`count===0` 时报并发冲突。逻辑与计划文档"固定契约"逐条吻合，CAS 可防止丢失更新。核实无误。
- `cancel()`（`:99-112`）同样使用 CAS（`version` + `status`），仅允许 `ASSIGNED/IN_PROGRESS` 状态被取消，已完成不可取消；取消权限用 `learning.assign` scope 校验，而不是调用者本人身份——即"取消授权"正确落在分配者侧而非员工自己。核实无误。
- 数据库层 `migration.sql:29-34` 增加 `learning_version_positive`、`learning_duration_positive`、`learning_completion_fact` 三个 CHECK 约束；`learning_completion_fact` 显式豁免 `assignedAt IS NULL` 的历史记录，保证"旧记录未知完成时间不会被强行补全"——与计划"新记录可用 assignedAt 不空执行完整性约束；历史记录未知完成时间不能自动补成迁移时间"一致。核实无误。

## 3. 租户 FK 隔离

- `schema.prisma:925-943`（LearningAssignment）与迁移文件将 `employeeId`、`assignedByUserId` 外键改为 `(tenantId, id)` 复合 FK（`migration.sql:21-24`），`BlacklistEntry.createdById` 同样改为复合 FK（`:27`）。这消除了"跨租户 ID 碰撞"的理论风险（原单列 FK 理论上允许跨租户用户 ID 命中）。核实无误，是本次改动中较重要的安全加固点。

## 4. 黑名单权限与联系方式规范化

- `blacklist.service.ts:14-16` 的 `authorize()` 要求"该权限的授权必须来自 dataScope===TENANT 的那条 grant"，复用 `rolesForPermission`（按权限码过滤后再判断 scope），不会被同角色上其他权限的 TENANT scope 污染——核实无误，对应计划"来源权限不能借无关 TENANT scope"。
- `blacklist-policy.ts:12-17` 的 `normalizePhone` 仅去除空格/括号/短横线，保留可选前导 `+`，不做国家区号猜测；`normalizeEmail` trim+小写；`assertNotBlacklisted` 在双字段为空时直接放行（不猜测身份）。均与计划一致。
- `assertNotBlacklisted` 命中黑名单仅抛出通用 `ConflictException('Contact is unavailable for this action')`，不包含命中记录的联系方式或原因（`blacklist-policy.ts:38`）——满足"不泄露另一条记录隐私"的要求。核实无误。

## 5. 过期判定（公司日历日）

- `blacklistEffective()`（`blacklist-policy.ts:25-27`）与 `assertNotBlacklisted`（`:28-39`）都通过 `businessDate(at, zone)`（`attendance-time.ts:11-20`，用 `Intl.DateTimeFormat` + IANA 时区）取公司当前日历日，再与 `expiresOn`（纯 DATE 列）做字符串日期比较，`gte` 判断保证"到期日当天仍算有效"（闭区间，含到期日当天）——与计划"expiry 日期包含公司业务日末尾"语义一致。核实无误。

## 6. 候选人/Offer/手工建档的事务内复核

- `people.service.ts:223`（手工建档）、`headcount.service.ts:137`（候选人创建）、`:171`（创建 Offer）、`:198`（Offer 状态改为 SENT）、`:208`（Offer 状态改为 ACCEPTED）均在各自 `$transaction(..., { isolationLevel: Serializable })` 内部调用 `assertNotBlacklisted`，命中即抛错回滚整个事务，不会出现"部分写入"。覆盖了计划要求的四个关口（候选人建档、Offer 发送、Offer 接受、手工员工建档）。核实无误。
- 唯一需要注意的点（非缺陷，仅记录）：Offer ACCEPTED 分支里 `assertNotBlacklisted` 调用（`headcount.service.ts:208`）发生在 `ledger.assertAvailable`（HC 容量预占，`:206`）**之后**。由于整体仍在同一个 Serializable 事务中，命中黑名单会导致事务回滚、HC 占用也会撤销，不构成实际的数据一致性问题，但如果未来有人把 `assertNotBlacklisted` 挪到事务外（例如做异步校验优化）会破坏原子性，建议后续维护时注意顺序依赖是隐式的。

## 7. 通知隐私

- `learning.service.ts:36-40` 的 `notify()` 发送前二次校验收件人 `User.status==='ACTIVE'`，并且其关联 Employee（若存在）状态不是 `SUSPENDED/SEPARATED/CANCELLED`，防止给已离职/禁用账号发送通知，也避免把学习计划状态变化暴露给失效账号。通知正文为固定通用文案，未包含员工姓名/标题等可能敏感信息。核实无误。

## 8. UI 失败恢复与权限收敛

- `Learning.tsx:27-33`、`Blacklist.tsx:12`：失败时仅设置 `error`，不清空表单（`form?.reset()`/`form.reset()` 只在 `await` 成功之后才调用），符合"失败保留输入"的要求。
- `Blacklist.tsx:8,14`：组件两个权限（`canRead`/`canManage`）均来自 `apps/web/app/blacklist/page.tsx:6-7` 中对 `context.grants` 的 TENANT scope 二次校验（而非单纯 permissionCodes 字符串匹配），与后端 `authorize()` 的语义一致，防止"有该 permission 但 scope 非 TENANT"的账号误显示管理 UI。
- `Learning.tsx` 的"取消分配"按钮（`:83`）只在 `!mine && selected?.id === item.employee.id` 时出现，`selected` 来自 `canAssign ? eligible.data?.find(...) : undefined`（`:26`），因此没有 `learning.assign` 权限的用户不会看到该按钮；"开始/完成"按钮（`:82`）用 `canUpdate && item.employee.id === employeeId` 限制为操作者本人。UI 层按钮可见性与后端授权结论一致，服务端仍是最终把关。

## 9. 发现的瑕疵（低严重度，非阻断）

- **`apps/web/components/blacklist-form.ts:13`**：
  ```ts
  return phone?{...details,phone,email}:{...details,phone:null,email:email!};
  ```
  两个分支在当前校验逻辑下（第 9 行已保证 `phone`/`email` 至少一个非空）实际等价于 `{...details, phone, email}`，三目分支是冗余代码，`email!` 的非空断言依赖隐式前置校验，可读性差、容易在后续修改前置校验时引入隐藏 bug。建议简化为单一返回值，不建议保留当前写法。严重度：低（代码可维护性问题，非功能性缺陷）。

## 10. 验收脚本（仅阅读断言内容，未执行）

- `scripts/check-learning.cjs`、`scripts/check-blacklist.cjs` 均要求显式 `ALLOW_LOCAL_HTTP_TESTS=yes` 且强制 loopback 地址（127.0.0.1:55432 数据库、127.0.0.1:4000 API），日志做了 secret/token/连接串脱敏（`safe()` 函数），清理阶段按 DMMF 反向拓扑删除租户相关行并验证清理完成——脚本本身设计谨慎。
- 脚本断言覆盖了本次审查关注的点：跨租户/跨员工 404、无权限 403、并发 CAS 仅一笔成功（`check-learning.cjs:130-133`、`check-blacklist.cjs:104-109`）、无账号分配不发通知/后续绑定可读（`:149-150`）、仅有 update_self 权限不获取列表权限（`:151`）、失效分配人不收通知（`:152-153`）、黑名单"借用无关 TENANT scope"被拒（`check-blacklist.cjs:77,82`）、Offer 发送/接受/手工建档被阻断时零写入（`:121-123,136,139,143`）、到期日当天仍生效（`:129`）。**这些均为脚本中的断言内容，我没有实际执行脚本，无法确认真实运行结果，仅能确认断言设计覆盖了对应场景。**

## 结论

静态审查未发现权限绕过、租户隔离失效、版本/状态机竞态、通知隐私泄露、联系方式误判或事务原子性破坏等具体缺陷。改动与两份计划文档（`2026-11-18-learning-plan.md`、`2026-11-18-blacklist.md`）描述的契约逐条对应良好。唯一记录的问题是 `blacklist-form.ts:13` 的冗余/脆弱代码（低严重度，建议简化）。验收脚本断言覆盖面合理，但未实际运行，建议在部署前真实执行以确认行为与断言一致。