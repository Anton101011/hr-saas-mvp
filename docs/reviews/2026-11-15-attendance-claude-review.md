无法使用 Write 工具保存计划文件（本次会话未提供该工具），因此直接将完整只读审查结论作为正文呈现。

# 考勤/请假模块只读代码审查报告

**说明**：本次审查为纯只读静态阅读（Read/Grep/Glob），未读取 `.env`/`.local`/凭据/备份/`node_modules`，未执行任何命令或测试脚本（包括 `scripts/check-attendance-leave.cjs`，该脚本需本地 Postgres 且设置 `ALLOW_LOCAL_HTTP_TESTS=yes` 才能跑，本次未运行）。下文凡引用测试文件内容，均为**测试源码层面的覆盖说明**，不代表已执行并通过。

审查范围：`docs/superpowers/plans/2026-11-15-attendance-leave.md`；`apps/api/src/attendance/*`；`apps/api/src/workflows/workflow.service.ts` 相关改动；`packages/database/prisma/schema.prisma` 及迁移 `20261115010000_attendance_leave`；`apps/web/components/Attendance.tsx`、`apps/web/app/attendance/page.tsx`；`apps/mobile/components/AttendanceScreen.tsx`、`apps/mobile/app/index.tsx`；`apps/api/test/attendance-*.test.mjs`、`packages/database/test/attendance-constraints.test.mjs`、`scripts/check-attendance-leave.cjs`（均为源码阅读，未执行）；`packages/contracts/openapi.yaml`。

## 总体结论
实现与计划文档（含文末"审查后锁定"条目）逐项对照基本一致，覆盖同权限数据范围隔离、自助资格复核、服务器权威打卡时间、UUIDv4 幂等与派生键命名空间、历史空值兼容、事务化审批/撤回竞争、原始打卡不可变、CORRECTION 双时间戳语义、无薪酬逻辑等要求。Postgres 层（CHECK 约束+触发器+复合唯一索引/外键）与应用层（Serializable 事务+CAS+全局异常过滤器）形成双重防线。**未发现高/严重级别缺陷**，仅有若干低严重度观察项。

## 逐项核验

**1. 同权限数据范围隔离**：`employee-scope.service.ts:12-49` 按角色 `dataScope` 构造 `EmployeeWhereInput`，`attendance.service.ts:91-99` 的 `listContext` 将其与 `tenantId`/可选 `employeeId` 以 AND 组合；三类列表接口均显式带 `tenantId` 过滤。`hq()`（`attendance.service.ts:40-42`）额外要求 `dataScope==='TENANT'`，防止 `ORG_SUBTREE` 范围角色越权改时区/假别。未发现越权路径。

**2. 自助资格复核**：`selfEmployee()`（`attendance.service.ts:51-56`）在每次写操作事务内复核 `status IN (ACTIVE,PENDING_EXIT)`，覆盖全部写路径；终审时 `attendance-effects.ts:10,19-20` 再次复核员工状态。

**3. 服务器权威打卡时间**：`PunchInput`（`attendance.dto.ts:29-32`）不含 `occurredAt`，`attendance.service.ts:135-139` 用服务器 `new Date()`；契约层同步，客户端无法覆盖打卡时间。

**4. UUID 幂等与碰撞竞态**：key 归一小写（`attendance.service.ts:130`），`@@unique([tenantId, employeeId, idempotencyKey])` 唯一；并发同 key 时一方 P2002/P2034 失败，`punch()` 捕获后重试一次返回先提交记录（`attendance.service.ts:142-145`）；补卡派生键 `correction:<requestId>`（`attendance-effects.ts:36`）与原生 UUID 格式天然隔离命名空间。

**5. 历史空值与时区兼容**：`attendance_punch_snapshot_complete` CHECK（`migration.sql:72-75`）保证三字段同空或同全，且 `recordedAt>=occurredAt`；读取时旧记录按 `?? null` 展示，不伪造快照；旧记录冲突检查回退到 `occurredAt` UTC 区间判断（`attendance.service.ts:138,167`）。

**6. 事务化审批/撤回竞争**：`withdrawLeave`/`withdrawCorrection`（`attendance.service.ts:175-198`）先查行再以 `status=PENDING AND workflowId匹配` 做乐观锁认领，同事务内完成业务态+工作流态+任务态更新；`workflow.service.ts:183-187` 在**每一级**（含中间节点）先对 `WorkflowInstance` 做 `status=PENDING AND currentStep=本步` 的 CAS 认领；`applyAttendanceDecision` 终态更新带 `workflowId` 精确匹配。竞争冲突由 Serializable 写偏斜检测触发，全局 `ApiExceptionFilter`（`api-exception.filter.ts:13`）统一把 P2002/P2003/P2004/P2034 映射为 409，即使部分 service 方法未显式 catch 也不会退化为 500。

**7. 原始打卡不可变 + CORRECTION 双时间戳**：`attendance_punch_immutable_trigger`（`migration.sql:76-85`）阻止任何实质性 `UPDATE`；终审通过时在同事务内新增一条 `source=CORRECTION` 记录（`attendance-effects.ts:34-38`），`occurredAt=申请时间`、`recordedAt=审批时刻`，原始记录不被触碰。

**8. 无薪酬逻辑**：attendance 目录全文件未见工时/迟到/余额/薪酬计算，仅记录事实与审批结果。

**9. 契约/UI 校验与失败恢复**：`openapi.yaml` 描述与实现一致；Web/Mobile 打卡幂等 key 失败后保留于 ref、成功后才清除（`Attendance.tsx:50-53`、`AttendanceScreen.tsx:54-58`），满足失败保留+同 key 重试的要求。

## 低严重度观察项（非功能性缺陷）

1. **终审冲突检查的边界场景**（极低严重度，`attendance-effects.ts:24-30`）：仅用 `occurredAt` 区间（按保存时区换算）比对已有打卡，未直接比对 `workDate` 列。若租户在两次动作间更改过业务时区，理论上该区间判断可能未命中，但 DB 复合唯一键 `(tenantId, employeeId, workDate, type)` 仍会拦截，数据一致性不受影响，只是客户端收到的是全局过滤器的通用 409 文案而非更具体的冲突提示。建议后续可直接按 `workDate` 列比对以统一错误文案，非阻塞问题。

2. **`AttendanceCorrection.approverUserId` 字段事实上已废弃但仍保留**（信息性，`schema.prisma:903-922`）：已改可空且新代码不再写入，审批人真源完全由 `WorkflowTask` 承担，符合计划原文。该列对新记录永远为 `null`，建议后续清理时加注释或计划移除，防止被误读。

3. **Web/Mobile 两端 `attendanceLocalDateTime`/`validReason` 等逻辑重复实现**（维护性观察，`Attendance.tsx:9-20` 与 `AttendanceScreen.tsx:12-24`）：逻辑一致但未抽到共享包，增加未来双端行为漂移风险，不影响当前正确性。

4. **Mobile 首页"上班打卡/下班打卡"按钮实际仅做页面跳转**（`app/index.tsx:30`，`openAttendance()` 未直接提交打卡）：与计划"Expo首页打卡按钮…进入真实界面"表述一致（设计为入口），但按钮文案容易让用户误以为点击即完成打卡，建议产品/UI 文案复核。

## 测试覆盖说明（源码层面，未执行）
`attendance-service.test.mjs`、`attendance-workflow-effects.test.mjs` 以 mock 覆盖权限范围/幂等/CAS/终审回滚/历史空值等场景的**源码断言**；`attendance-constraints.test.mjs` 基于 PGlite 对迁移 SQL 做真实约束测试；`scripts/check-attendance-leave.cjs` 是需要本机 DB/API 且显式开关才能跑的端到端验收脚本。以上均只做了静态阅读，**未实际执行**，若需要将这些断言转化为"已验证通过"，需另行获得授权运行命令。