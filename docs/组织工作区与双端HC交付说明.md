# 组织工作区与双端 HC

后续更新（2026-10-28）：已启用独立原生 PostgreSQL 和新版 API，通过真实 HTTP、浏览器及移动客户端闭环验收；参见[本地真实HC闭环与启动说明](本地真实HC闭环与启动说明.md)。下文数据库未部署的描述是2026-10-27交付时状态。

## 已实现

| 模块 | 当前能力 |
|---|---|
| 成本中心 | 编码、名称、启停；组织关联/解除；被有效组织引用时禁止停用；租户外键隔离 |
| 负责人 | 正职 PRIMARY / 代理 ACTING、有效起止、原因、结束/取消、历史记录；代理必须到期；同组织同类型禁止有效期重叠 |
| 人数 | 直属人数、含下级人数；只统计 ACTIVE / SUSPENDED / PENDING_EXIT；员工主档去重；兼岗不重复累计；不含待入职、已离职、已取消 |
| Web 组织图 | 横/纵切换、子树选择、搜索（名称/编码/成本中心/负责人）、节点折叠、拖动、缩放、重置、全屏/Escape退出、SVG/PNG 下载 |
| Web 管理 | API 登录、退出清理、组织明细、新建组织、成本中心维护、负责人指定/历史结束 |
| HC | Web / Expo iOS 查看授权预算，保存草稿，提交审批，查看申请状态；App 翻页；Web 展示最近20条 |
| 权限联动 | 每个 HC action 独立取组织范围；SELF 只读取本人申请；组织范围外不可申请；只有全租户 HC 管理权限能修改核定预算 |
| 编制联动 | 草稿/提交检查年度预算与有效职位容量；提交串行化，待审批/批准请求计预留；缩编不能破坏已提交预留；Offer/到岗继续沿用统一 HC/FTE 账本 |
| 停职联动 | 继续计人数、占编；新登录和已有访问令牌均被拒绝；不能成为审批候选人 |
| 审计 | 成本中心/组织归属/负责人/HC写操作记录审计，版本事实保留 |

## 入口与环境

- `http://127.0.0.1:8000/`：原 SQLite 演示已恢复，包含新组织图、人数及成本中心/负责人兼容维护。沿用演示身份；旧版负责人元数据是兼容预览，不等同于新版完整日期账本。
- `http://127.0.0.1:3000/`：本轮构建的新版 Next 工作区。初始明确展示示例数据；展开顶部连接区域，配置 `/api/v1` 服务地址并登录后才会读写真实 API。未连接时禁用业务写入。
- `apps/mobile`：Expo iOS；首页“HC 编制与预算内申请”或底部 HC 入口。组织页显示有效负责人、成本中心、直属/含下级人数。图形导出工具位于 Web，App 保持轻量列表。

新 PostgreSQL 迁移：`20261027130000_organization_workspace`。本次已在隔离 PostgreSQL WASM 验证三份迁移，未应用到业务 PostgreSQL。原演示 SQLite 添加了兼容元数据表与员工租户唯一索引，更新前备份位于 `data/backups/before-organization-workspace-20261027.sqlite3`。

## 验证与重现

本轮通过：42项API回归、2项图布局测试、3份SQL迁移约束检查、Prisma/API/Web/iOS类型校验、Next生产构建及iOS Hermes导出（1,158模块，2.5MB）。

- 浏览器脚本：`apps/web/test/prototype-browser.cjs` 与 `workspace-browser.cjs`，需要 Playwright；可通过 `PLAYWRIGHT_MODULE_PATH` 指定安装位置，`CHROME_EXECUTABLE_PATH` 指定本机 Chrome。新版表单测试显式模拟 API 响应。
- API 回归：`HR_API_BUILD=<编译后的API目录> node --experimental-strip-types --test apps/api/test/*.test.mjs`。
- 图布局：`node --test apps/web/test/organization-chart.test.mjs`。
- 迁移约束：`pnpm --filter @northstar/database test:constraints`，或设置 `HR_DB_CHECK_ROOT` 使用隔离 PGlite 安装。
- 原型接口：`PYTHONPATH=. python3 server/test/organization_workspace_check.py`，使用临时数据库，覆盖保存、显示、有效期、越权与外键完整性。
- Web：先构建共享契约，再 `pnpm --filter @northstar/web build`；本轮临时依赖使用 `/tmp/hr-web-tools`，预览构建位于 `/tmp/hr-ui-preview`。
- iOS：`pnpm --filter @northstar/mobile lint`、`pnpm --filter @northstar/mobile build`。本轮使用 `/tmp/hr-mobile-tools` 独立依赖通过 Hermes 导出；没有原生设备安装或签名验证。
- 浏览器：已用 Chrome 无头模式检查真实旧预览的方向切换、缩放、全屏/Escape、子树、SVG/PNG 下载、维护表单与390px布局。新版登录/HC表单使用明确测试响应验证请求契约和退出清理（包括延迟响应），不等于真实数据库端到端验收。

## 设计边界

“申请预算”本轮为核定 HC 预算内申请人数，不引入金额预算、多级预算编制或越编特批。负责人/代理展示本身不自动授予角色、继承敏感字段权限或改派存量审批；这些仍由 RBAC、有效任岗和审批模板控制。人数是当前组织主档口径，不是历史组织人数报表。

导出的是当前可见、过滤/折叠后的组织图；SVG可矢量缩放，PNG超过2000万像素时要求先选局部组织或改用SVG。不存在未实现格式的假按钮。当前为行政树，不把虚线汇报混为行政上下级。

本次补齐成本中心主数据、负责人时间轴、人数与HC联动；没有将薪资引擎、复杂考勤或其他无关模块加入MVP。

## 视觉参考

- [shadcn/ui 后台示例](https://github.com/shadcn-ui/ui)：侧栏、操作与数据展示层次。
- [Next.js SaaS Starter](https://github.com/nextjs/saas-starter)：工作区布局参考，未接入其 Stripe 等外部服务。
- [OrgChart](https://github.com/dabeng/OrgChart)：方向、折叠、缩放、导出交互参考；本项目使用自己的无依赖 SVG 查看器，没有引入 jQuery。
- 本地采用 brainstorming、writing-plans、agent-reach、ui-ux-pro-max 和回归验证流程；GitHub CLI 未登录，公开仓库通过网页检索核对。
