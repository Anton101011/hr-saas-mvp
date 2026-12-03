# Northstar HR SaaS MVP

项目正按已确认的架构迁移：Next.js Web 管理端 + NestJS REST API + PostgreSQL/Prisma + Expo iOS 员工端。旧 FastAPI/SQLite/原生 Web/SwiftUI 原型暂时保留作功能对照，不代表新架构迁移已完成。

## 统一登录（2026-10-28）

新版Web/App只需工号或本系统账号及密码；移除API地址/租户输入和自动预览数据。Web同源访问本系统后端，租户由服务端配置。详见[统一登录说明](docs/统一登录与内部连接改造说明.md)。现有历史文档中的“连接企业API/示例预览”不再是当前新版入口。

## 审批画布与角色管理（2026-10-28）

Web新增可执行串行审批画布（节点命名/成员或角色/拖拽/撤销重做/版本发布）和角色增删改查、用户授权、菜单/按钮控制。系统角色、引用删除和并发版本均受保护；已通过真实两级审批及旧令牌失权验证。见[交付说明](docs/审批流程画布与角色权限交付说明.md)。

## 本地真实 HC 闭环（2026-10-28）

新版 API 已接本机持久化 PostgreSQL，并通过真实 HTTP、浏览器和移动 ApiClient 验证主管申请→审批→状态/预算更新。Web 新增职位/编制、年度预算配置、流程配置与审批中心。入口和重新启动见[本地真实HC闭环与启动说明](docs/本地真实HC闭环与启动说明.md)，本地账号在私有 `.local/demo-accounts.json`。这不代表全部模块或生产部署已经完成。

## 本轮组织与 HC 更新

已补成本中心、正职/代理负责人、在职人数（在职＋停职＋待离职）、横纵组织图及下载工具，以及 Web/Expo iOS 的预算内 HC 申请。详见[组织工作区与双端 HC 交付说明](docs/组织工作区与双端HC交付说明.md)。新版 Web 初始是明确标注的示例预览，登录企业 API 后使用真实数据。

## 新架构工作区

建议 Node.js 24 LTS、pnpm、本地 PostgreSQL；iOS 模拟器还需 macOS 和 Xcode。Expo 58 不支持 Node 25。

```bash
pnpm install
cp .env.example .env
# 编辑 .env 中的 JWT 密钥和首次租户管理员信息
set -a
. ./.env
set +a
docker compose up -d postgres
pnpm db:generate
pnpm --filter @northstar/database db:migrate
pnpm db:seed
pnpm dev
```

- Web：<http://localhost:3000>
- API：<http://localhost:4000/api/v1/health>
- OpenAPI / Swagger：<http://localhost:4000/docs>
- API 契约：[`packages/contracts/openapi.yaml`](packages/contracts/openapi.yaml)
- Prisma 数据模型：[`packages/database/prisma/schema.prisma`](packages/database/prisma/schema.prisma)
- `pnpm dev` 会启动 Web、API 和 Expo 开发服务器；iOS 模拟器运行需要 macOS + Xcode。

当前迁移阶段：工作区、OpenAPI 契约、Prisma 数据模型、登录与权限底座、工作流底座，以及工作台和组织/员工基础 API 已建立；HC、招聘、完整人事流程、考勤、薪酬和双端业务界面仍在迁移。旧版原型继续保留作功能对照。

首次初始化会根据 `.env` 创建租户、Workspace Admin 角色和管理员账号，并把权限目录分配给该管理员。登录时使用 `BOOTSTRAP_TENANT_SLUG`、`BOOTSTRAP_ADMIN_EMAIL` 和 `BOOTSTRAP_ADMIN_PASSWORD`；部署前请替换示例密钥和密码。

## 企业级组织、职位与权限增量

完整设计见 [`docs/企业级组织职位权限设计.md`](docs/企业级组织职位权限设计.md)，覆盖组织类型与行政/协作线、双时间版本、主副负责人/代理、Job/Position/任岗、四层权限、导出限制和跨模块重算事件。

本次新架构代码增加：

- 职务 Job、职位人数容量、带有效期的主兼岗与职位默认角色，跨租户核心关系使用组合外键；角色功能与数据范围按同一授权记录检查。
- `GET|POST /api/v1/jobs`、`GET|POST /api/v1/employees/{id}/assignments`、`POST /api/v1/employment-assignments/{id}/end`。
- `GET|POST /api/v1/positions/{id}/role-mappings`、`POST /api/v1/position-role-mappings/{id}/end`；模板维护使用独立安全权限。任岗到期/映射结束后下个请求即停止带出权限。
- `GET /api/v1/me/employment`、`GET /api/v1/directory`、`GET /api/v1/workflow-tasks/{id}`；通讯录仅返回工作名片，员工私人联系方式需要单独权限。
- 审批排除申请人/受益人，提交时复核来源任岗与角色；HC、请假、补卡、调薪状态与审批同事务更新。职位关闭前阻断未处理人员/任岗/HC，接受 Offer 校验组织、职位、编制和人数容量。
- Expo iOS 员工端接入正式登录、组织/通讯录、主兼岗、角色来源与审批详情/决策。入口及运行方式见 [`apps/mobile/README.md`](apps/mobile/README.md)。

初始 PostgreSQL 迁移在 `packages/database/prisma/migrations`，包含主岗/映射区间排斥约束，需要 `btree_gist` 扩展。本轮已在隔离的 PostgreSQL WASM 环境执行迁移并验证 9 项约束，尚未部署到实际 PostgreSQL 服务。已经用 `db push` 建表的数据库需先核对并建立 baseline，不能直接把初始迁移作为增量执行。

当前主岗新增必须与员工档案的组织/职位一致；即时调岗通过 `/api/v1/employees/{id}/transfers` 原子办理，未来排程调岗、审批驱动异动和代理解析仍需后续协调流程。完整双时间组织图、审批发布、权限规则配置台和图形导出仍处于设计阶段。当前企业级增量位于新架构工作区，不会出现在 8000 端口的旧版 Web 原型中。

职位体系新增有效期 Job/Position 版本、人数/FTE 编制、默认/个人汇报关系、待入职预占与实际到岗转换，以及已接受 Offer 取消。iOS 支持任岗时点查询、FTE 和汇报线。表结构、接口与边界见 [`docs/职位体系数据模型与落地说明.md`](docs/职位体系数据模型与落地说明.md)。

回归检查（先构建 API）：

```bash
pnpm db:generate
pnpm --filter @northstar/api... build
node --experimental-strip-types --test apps/api/test/authorization-policy.test.mjs
node --test apps/api/test/employment-regression.test.mjs
node --experimental-strip-types --test apps/api/test/position-ledger-policy.test.mjs
node --test apps/api/test/position-ledger-service.test.mjs
pnpm --filter @northstar/database test:constraints
```

## 旧版原型启动

## 本地启动

需要 Python 3.11+。

```bash
cd /Users/dongxuma/hr-saas-mvp
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 -m uvicorn app.main:app --app-dir server --reload --port 8000
```

浏览器访问 <http://127.0.0.1:8000>。数据库首次启动时创建在 `data/hr_saas.sqlite3`，包含可重复使用的演示组织和员工。

## 演示流程

1. 默认身份为 HR：在「HC 与预算」创建申请并提交。
2. 顶部「演示身份」切换到申请里选择的审批人，在 HC 列表中处理申请。
3. 切回 HR，在「招聘与 Offer」为已批准 HC 记录 Offer。
4. 将 Offer 标记为接受，系统会创建待入职员工、本地演示员工账号并预占一个 HC 名额；账号会出现在顶部身份切换器中。
5. 在「员工」页面确认到岗，员工变为在职，HC 预占转换为在职人数。
6. 切换到员工 Jordan Lee，进行上/下班打卡、查看考勤月历、提交请假或补卡申请、更新个人学习计划状态，并查看收件箱与工资单。iOS 默认使用该演示员工身份。
7. HR 下载 Excel 模板，填入演示工号 `1001` 或 `1002`、工资周期和工资项目，预览导入并发布；切换到关联员工查看本人工资单。
8. HR 可在员工名册办理即时转岗或离职，并查看变更前后快照；离职需填写主动/非主动/其他类型和单独的原因；未来生效暂不支持。
9. 切换到 Workspace Admin，可在「用户与权限」管理所有业务模块的角色权限、创建自定义角色并分配用户；HR 可维护黑名单，命中候选人联系方式时不能创建或接受 Offer。
10. 员工可在 iOS 首页打开 HR 服务中心，提交人事/工资/考勤/福利请求并持续回复；HR 在 Web 服务队列回复并更新处理状态，双方通过站内消息获知动态。
11. 主管在 iOS 审批中心处理补卡申请；审批结果通过站内消息通知员工，原始打卡记录保持不变。

演示身份是本地原型身份选择器，不是正式认证。API 通过 `X-Demo-User-ID` 识别演示角色，不得暴露到公网或用于真实员工数据。

## 已有 API

- `GET /api/health`
- `GET /api/bootstrap`、`GET /api/summary`
- `GET|POST /api/org-units`（按公司 → BU/事业部 → 多级部门维护组织树；层级不限，唯一编码，角色可配置组织子树数据范围）
- `GET|POST /api/hc-requests`
- `POST /api/hc-requests/{id}/submit|approve|reject|withdraw|close`
- `GET|POST /api/offers`、`PATCH /api/offers/{id}`
- `GET /api/employees`、`POST /api/employees/{id}/confirm-arrival|transfer|separation`、`GET /api/employees/{id}/changes`
- `GET /api/directory`（通讯录仅返回姓名、部门、岗位和工作地点）
- `GET|POST /api/attendance/punches`
- `GET|POST /api/leave-requests`、`POST /api/leave-requests/{id}/approve|reject|withdraw`
- `GET /api/payroll-template`、`POST /api/payroll-batches/preview|import`、`POST /api/payroll-batches/{id}/publish`
- `GET /api/my/payslips`、`GET /api/my/payslips/{id}`
- `GET|POST /api/salary-changes`、`POST /api/salary-changes/{id}/approve|reject`
- `GET /api/messages`、`POST /api/messages/{id}/read`
- `GET|POST /api/service-requests`、`GET /api/service-requests/{id}`、`POST /api/service-requests/{id}/messages`、`PATCH /api/service-requests/{id}`
- `GET /api/audit-logs`
- `GET /api/roles`、`POST /api/roles`、`PATCH /api/roles/{role}`、`PATCH /api/users/{id}/role`
- `GET|POST /api/blacklist`、`POST /api/blacklist/{id}/revoke`

API schema 可在本地查看：<http://127.0.0.1:8000/docs>。

## 旧版 iOS 源码

查看 [`ios/README.md`](ios/README.md)。可用 Xcode 打开 `ios/NorthstarHR.xcodeproj`。源码默认 API 地址为 `127.0.0.1`；在实体设备或 iOS 模拟器中需改为运行后端的 Mac 局域网地址。

## 技术边界

- 模块边界和主流 SaaS 产品对标见 [`docs/MVP_MODULE_BENCHMARK.md`](docs/MVP_MODULE_BENCHMARK.md)；该基准记录早于学习与培训模块增量，绩效和福利仍属后续方向。
- 学习与培训的课件、版本课程、路径分配、签到、测评、问卷和存储配置见 [`docs/learning-and-training.md`](docs/learning-and-training.md)。
- 全量产品蓝图见 [`docs/HR_SaaS_全量产品架构.md`](docs/HR_SaaS_全量产品架构.md)，定义平台底座、业务模块、ER 关系、端侧分工和分阶段路线图；当前可运行版本仍是第 1 阶段 MVP。

- 当前开发切片使用 FastAPI + SQLite + 原生 HTML/CSS/JavaScript，避免脚手架与安装负担；这不是最终生产选型。完整产品设计仍建议模块化单体，并在生产环境采用 PostgreSQL 和正式认证。
- 数据只保存在本机 SQLite。演示数据库没有生产级租户管理、会话认证、备份或密钥管理。
- 当前包含的打卡与请假只做记录和审批，不算工时、假期余额或工资。
- 转岗与离职由 HR 单级操作，保存前后快照和审计记录；离职类型使用主动/非主动/其他基础枚举，并单独记录原因；仅处理当前或过去生效日期，不支持未来排程。
- 角色权限覆盖当前 MVP 的全部模块，包含内置角色权限矩阵、自定义角色模板、用户角色分配与服务端 API 校验；数据范围沿用当前本人/团队/HR 租户规则，暂不提供字段级和任意组织范围配置。
- 组织主数据采用单一父子树：公司下可建 BU/事业部、一级部门、二级部门、三级及更深部门/小组；岗位、员工、HC 预算挂到组织节点，角色数据范围可按组织子树授权。参考金蝶组织主数据与树形维护方式，多套业务隶属关系首期不做。
- 黑名单只按规范化后的手机号或邮箱精确命中，在创建和接受 Offer 时拦截；记录仅 HR/管理员可访问，支持到期和撤销。
- 员工服务中心提供本人请求列表、公开对话、HR 状态处理与站内通知；不含知识库、附件、内部备注和 SLA 自动化。
- 工资单从 Excel 导入并原样展示工资项目；不会计算、报税、发薪或保留上传的原始 Excel。
- 当前执行环境没有完整 Xcode，SwiftUI 工程尚未编译、签名或打包；生产移动端需将演示身份改为正式认证。
- 不访问钉钉、企业微信、外部字体、图片 CDN 或其他 HR SaaS 服务。

### 组织架构历史与岗位编制模块

组织管理现支持生效时间回溯、岗位负责人、全局职务分类、岗位/JD/成本中心、组织与岗位HC/FTE、独立变更审核及双端查询。旧岗位编辑入口生成审批草稿。查看 [组织架构模块交付与验收](docs/组织架构模块交付与验收.md)。

完整本地验收：`python3 scripts/verify-organization-module.py`；脚本仅在全部验证通过后输出 `ORGANIZATION_MODULE_DONE`。真实数据库验证使用随机独立租户并清理，不导入产品预览数据。

### Web四路由与Ant Design组织工作区

入口：`/org/overview`、`/org/departments`、`/org/positions`、`/org/settings`。共享侧栏与登录布局，总览图按按钮展开；部门维护、历史快照与Excel原子导入均已接入本系统API。完整React源码、Mock结构及验证说明见 [Web组织路由与页面实现](docs/Web组织路由与页面实现.md)。
