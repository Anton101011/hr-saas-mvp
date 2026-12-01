# 本地真实 HC 闭环（2026-10-28）

后续已交付审批画布、角色CRUD和用户授权，并应用第4份迁移；参见[审批流程画布与角色权限交付说明](审批流程画布与角色权限交付说明.md)。以下“单步配置/账号管理”的描述为最初交付状态。

## 本轮新增

- Web 职位与编制：Job 职务、Position 职位、组织关联、初始 HC/FTE 与多人任职；发布立即/未来编制版本。
- Web 年度人数预算：管理员配置，限制在有效职位容量内；低于实际占用和预留则整笔事务回滚。
- Web 审批配置：查看当前 HC 模板，查询有效工作账号，发布单步流程；原审批实例保留其模板版本。
- Web 审批中心：本人待办/已处理/已跳过任务、最小业务详情、审批意见、批准/驳回。人员异动联动仍保留只读边界。
- 工作账号查询：`GET /users`，需要全租户 `rbac.users.assign_roles`；搜索分页，仅返回 id/displayName/email，排除停职、离职、取消账号。
- 修复真实联调发现的两处缺陷：登录/HC提交明确返回契约规定的200；首次年度预算创建不再用空 UUID 查询预留，改为在同一串行化事务内 upsert → 校验 → 审计，失败回滚。

## 当前运行入口

| 入口 | 状态 |
|---|---|
| http://127.0.0.1:3000/ | 最新 Next Web，展开连接企业 API 后登录 |
| http://127.0.0.1:4000/api/v1/health | 已连接本地持久化 PostgreSQL 的 Nest API |
| http://127.0.0.1:4000/docs | 规范接口契约 |
| 127.0.0.1:55432 | 独立 PostgreSQL16，限本机监听，SCRAM密码认证 |
| http://127.0.0.1:8000/ | 原 SQLite 演示保留，与新版数据独立 |

测试账号保存在私有文件 `.local/demo-accounts.json`：包含租户、API地址、管理员、研发主管、HC审批人。随机密码不写入文档或前端资源，不会在种子重跑时重置。登录信息和数据库配置保存在 `.env`，均不提交版本库。

推荐体验顺序：管理员登录 → 职位与编制新建职务和职位 → HC与预算展开“配置核定年度预算” → 审批配置选择具有HC审批权限的账号 → 主管另开浏览器会话登录发起申请 → 审批人在审批中心批准/驳回 → 主管刷新状态和剩余名额。

## 已验证

- 原生 PostgreSQL16 实际执行三份 Prisma 迁移，创建独立本地租户及明确的开发夹具。不是仅在WASM或模拟响应中测试。
- 真实HTTP：登录、账号投影/分页参数、角色与组织隔离、跨租户组织及账号不可见、流程发布、申请提交、批准、驳回释放名额、超编拒绝、自审批失败回滚、重复审批拒绝、两个并发提交仅允许一个占用、缩减预算失败回滚。
- 真实Chrome浏览器：三账号登录，通过页面创建Job/Position、配置年度预算/流程、主管提交、审批人批准、状态和名额刷新；390px布局；没有页面脚本错误。截图见 `docs/screenshots/live-approval-detail.png`、`live-approved-hc.png`。
- 移动端：直接编译并运行 `apps/mobile/src/api.ts` 的真实 ApiClient，验证登录、本人任职、授权预算、HC提交、审批详情/批准和预算刷新；没有模拟响应。此项不等于iOS原生设备UI验收。
- 44项API策略/服务回归、2项图布局测试、API/Web/iOS TypeScript校验、Next生产构建通过。接口契约65路径/91操作，覆盖65个标注的控制器操作。

开发验证记录使用 HTTP-/WEB- 编码等明确测试对象，可能留有草稿、批准单及一个并发获准的待办。它们不是实际客户数据。独立隔离探针租户用于验证读取隔离，不向本地主租户显示。

## 标准重新启动

要求 Node24、pnpm、PostgreSQL16。依赖按根目录 README 安装；先构建共享数据库包及契约包，再启动 API/Web。首次准备使用：

```bash
python3 scripts/local-postgres.py start
pnpm db:generate
pnpm --filter @northstar/database exec prisma migrate deploy
pnpm db:seed
pnpm --filter @northstar/database build
pnpm --filter @northstar/contracts build
pnpm --filter @northstar/api dev
# 另一终端
pnpm --filter @northstar/web dev
```

`local-postgres.py` 不覆盖已有 `.env`，不重置现有集群；工具不在PATH可设置 `POSTGRES_BIN`。本轮数据库目录为 `data/postgres-dev`，启动日志 `.local/postgres.log`。停止数据库：`python3 scripts/local-postgres.py stop`。

本轮API编译产物为 `.local/runtime/apps/api/dist`，链接当前验证依赖；Web构建位于 `/tmp/hr-ui-preview/apps/web`。这些是当前会话的运行环境，常规安装后使用上面的workspace命令，无须依赖临时目录。

显式本地夹具脚本为 `scripts/seed-local-demo.ts`；需要编译执行并载入 `.env`，且必须 `ALLOW_LOCAL_DEMO_SEED=yes`，只允许 `127.0.0.1:55432`。不能用作生产种子。原始管理员种子仍为 `packages/database/prisma/seed.ts`。

真实回归：`ALLOW_LOCAL_HTTP_TESTS=yes node scripts/check-local-hc.mjs`。该检查写测试对象，只能对开发库运行。浏览器脚本为 `apps/web/test/live-hc-browser.cjs`，需Playwright及Chrome；通过 `PLAYWRIGHT_MODULE_PATH`、`CHROME_EXECUTABLE_PATH` 指定本机安装。移动客户端检查为 `scripts/check-local-mobile.cjs`，需将移动api.ts编译到 `.local/runtime/mobile-api.js` 或用 `MOBILE_API_BUILD` 指定其产物。

## 仍有边界

这里只完成组织/职位/编制/HC/审批这条本地闭环。新架构招聘Offer等原有接口继续保留；考勤、薪酬、服务中心等仍按此前迁移状态处理。本轮未新增算薪引擎、任意流程设计器、自动代理授权、生产发布、Xcode设备运行或iOS签名安装包。账号管理UI目前只有工作账号选择，不能冒充已实现完整开户/离职账号生命周期。
