# 组织架构跨模块权限与SaaS运行保障审查

本次只读审查当前 Nest/Next/Expo/Prisma 源码；未读账号、环境变量或数据库凭据，未执行写入测试或修改业务代码。日期：2026-10-29。状态含义：确定缺口＝当前实现有直接证据支持能力尚不完整；待验证＝存在边界风险但未运行复现；非本期必需＝影响通用SaaS长期能力，不必全部挤进试点。

## 一 权限和审批是否形成企业级闭环

### Takeaway

已有租户隔离、动作与数据域绑定、任职带权、撤权即时检查、不可自审和动态岗位负责人解析；尚缺部门级组织分权、通用字段策略、完整授权历史及统一异动审批执行。不能将为安全而拒绝小范围授权写成越权漏洞。

### Cited Findings

- **已有**：每次请求从数据库重读角色和当前有效任职；岗位默认权限只允许SELF/ORG_SUBTREE，不能派生安全管理权限。离职、停职人员的登录被拒绝。并非静态JWT永久缓存角色。[JwtAuthGuard](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/jwt-auth.guard.ts:39)、[当前任职与岗位角色](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/jwt-auth.guard.ts:58)、[派生权限限制](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/jwt-auth.guard.ts:83)。
- **已有**：员工查询先筛选拥有同一动作的授权，再应用SELF/SELECTED_ORGS/ORG_SUBTREE/TENANT；没有把角色A动作与角色B范围拼起来。[动作与范围同项绑定](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/employee-scope.service.ts:12)。
- **P1确定缺口，组织分权**：组织 read/create/update、组织变更审批以及招聘等仍只接受TENANT完整授权；组织快照服务也明确要求租户级组织查看。部门HR或业务主管不能只维护自己BU的组织，这是被安全拒绝的能力边界。[PermissionGuard](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/permission.guard.ts:7)、[拒绝非TENANT](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/permission.guard.ts:32)、[快照授权](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:16)。验收：BU-A管理者可查A及下级；B不可查；路径祖先只读脱敏；创建、移动须同时校验源/目标域；计数、搜索、导出与详情同域。依赖：统一授权查询器和路径上下文模型。
- **P1确定缺口，授权历史解释**：岗位角色映射有validFrom/validTo，但RolePermission更新是deleteMany/createMany原地替换，UserRole也是直接替换；Role只有version计数，缺少版本实体及直接授权有效期。审计有before/after，但不能等同可按任意历史时点查询的授权模型。[Role模型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:373)、[岗位角色有效期](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:436)、[RolePermission及UserRole](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:584)、[原地替换权限](/Users/dongxuma/hr-saas-mvp/apps/api/src/roles/role.service.ts:63)、[替换用户角色](/Users/dongxuma/hr-saas-mvp/apps/api/src/roles/role.service.ts:108)。验收：审计员查询某人某时点权限，返回角色版本、来源任职、组织范围和人工覆盖；历史查询不恢复旧权限。
- **P1当前源码未见角色启停闭环**：角色UI有详情/编辑/删除，无业务级禁用按钮；删除对有用户、职位或流程引用的角色直接阻断，提示清权限或移除关联。controller只有GET/PUT/DELETE；DTO没有状态变更。已在src/test及旧server/web补查PlatformEvent/RolePolicy/RoleState/disableImpact等旁路，没有检出实现。不得用过去对话中“做过禁用弹窗”的口头记录当当前版本证据。[角色界面](/Users/dongxuma/hr-saas-mvp/apps/web/components/RoleManagementScreen.tsx:16)、[删除弹窗](/Users/dongxuma/hr-saas-mvp/apps/web/components/RoleManagementScreen.tsx:18)、[API](/Users/dongxuma/hr-saas-mvp/apps/api/src/roles/role.controller.ts:27)、[删除引用保护](/Users/dongxuma/hr-saas-mvp/apps/api/src/roles/role.service.ts:74)、[现有角色测试](/Users/dongxuma/hr-saas-mvp/apps/api/test/canvas-rbac.test.mjs:5)。验收：禁用前列直接用户、岗位派生用户、审批步骤及待办影响，确认时二次校验版本；保留历史定义；最后可用管理员不可禁用。此项需产品团队核对是否存在未并入本目录的其他版本。
- **P1部分实现，字段和个人例外**：目前有固定的employees.read_private，员工详情按本人或该敏感权限隐藏email/phone，审批详情也有专用投影；不是完全没有字段保护。但Permission只有code/module/description，Role绑定permissionCode，未检出通用resource+field策略、MASKED/READ/WRITE配置、个人Grant/Deny例外及规则AST执行引擎。[敏感字段固定保护](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/people.service.ts:148)、[权限模型](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:366)、[角色配置DTO](/Users/dongxuma/hr-saas-mvp/apps/api/src/roles/role.dto.ts:5)。验收：同一字段在列表/详情/搜索/导出/写入均一致；拒绝项优先；个人例外有原因、期限及审计。依赖：先形成字段元数据和允许规则，不能开放任意SQL。
- **P1确定缺口，异动审批执行**：组织变更已有独立DRAFT/PENDING/PUBLISHED双人审核、基线版本冲突检查和同事务发布；通用审批中的转岗/离职却明确拒绝执行，移动端同样显式仅查看。即时调岗服务本身能原子结束旧任职、创建新任职并更新档案，但不等于通用审批已串通。[组织双人审批](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:74)、[版本基线](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:92)、[通用审批阻断](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:168)、[协调调岗](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/employment.service.ts:166)、[iOS只读边界](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/ApprovalScreen.tsx:16)。验收：审批通过后只执行一次；任职、HC、数据范围、待办和历史同一生效点；自审与受益人审批仍禁止；冲突不得留下已批准但未执行状态。依赖：先统一业务执行协议，不能直接解除现有保护。

### Inferences

- 当前适合租户管理员主导的组织维护试点；面向大企业分BU运营时，组织域下放与权限解释优先于继续增加图形特效。
- 角色禁用、个人节点授权、字段配置是安全管理的独立闭环，不能用“角色CRUD完成”概括为四层权限已全部实现。

### Gaps

- 未进行运行攻击测试，不能仅凭静态检查判定存在数据泄漏。
- 需要确认是否有不在当前源码目录的角色启停实现；本报告只能评价已审查版本。

## 二 组织变化与各模块是否能可靠同步

### Takeaway

单库事务和生效期保护已有基础；OrganizationEvent当前是记录，不是完整事件投递系统。负责人待办改派主要在读取待办时刷新，跨模块及时触达、失败重试与对账尚需产品化。

### Cited Findings

- **已有**：流程发布新版本并把实例固定到templateId；审批时重新解析当前有效审批人并原子认领任务，旧负责人不能继续批准。角色或签和不可自审均有检查。[模板版本](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:42)、[实例绑定模板](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:139)、[决策时重验](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:175)。
- **P1部分实现，待办及时改派**：listMyTasks调用refreshOrganizationLeaderTasks；该方法扫描租户全部pending负责人流程、改派并写站内通知和阻断事件。新的负责人若从不打开待办，代码中没有独立组织事件消费者保证生效后立即通知；但旧人决策会重新验证，因此不能说旧人仍能审批。[读时刷新](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:95)、[改派扫描与通知](/Users/dongxuma/hr-saas-mvp/apps/api/src/workflows/workflow.service.ts:348)。验收：任职到期/负责人变化后在约定延迟内改派并通知，不靠人工打开页面；重复消费不重复建任务/消息；无负责人显式阻断、恢复可自动修复。
- **P1确定缺口，Outbox与对账**：OrganizationEvent包含type/resourceId/effectiveAt/payload/createdAt，但没有投递状态、消费者游标、重试、幂等消费或失败队列实体；源码全量关键词查询未发现通用outbox/worker。组织发布事件payload的impacts只是字符串列表，不是消费者已执行结果。当前业务在单库内直接写入，本地事务不需要为了形式强行拆微服务。[事件表](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1348)、[发布事件](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:115)。验收：发布事务提交后宕机仍可恢复投递；同eventId多次投递只产生一次外部/异步副作用；支持失败告警和重放；能比对任职/HC/通讯录投影差异。依赖：先定义事件版本和生效时间语义，再建Outbox。
- **P1需边界复现，指标语义一致性**：组织图岗位approvedHc缺失保留null；组织快照岗位计算却把缺失容量coalesce为0。正常创建职位会同事务建容量，因此常规数据未必遇到；历史缺失/迁移异常时可能出现图上“未核定”而岗位卡“零编制”的口径分歧。[图投影](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:102)、[快照投影](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:46)、[新建保证容量](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/people.service.ts:96)。验收：有/无容量、零容量、缺失历史统一返回known/unknown及原因；UI不得静默把未知变零。
- **P1确定边界，历史数据并非全实体双时态**：knownAt记录时间过滤用于OrgUnitVersion，职位、任职、状态和成本中心等仍分别按有效期或当前字典读取。因此“当时我们知道的完整系统状态”不可泛化为所有实体的双时态还原。[快照读取边界](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:11)。验收：按对象明确支持validTime/recordedTime的范围；需要的变更实体补录入时间版本；回溯页面标注字典当前值与历史值。

### Inferences

- 最先补“组织调整影响预览—审核—发布—生效—对账”链路，给HR一个能理解的结果：哪些职位、人员、HC、待办与权限会改变，哪些被阻断。
- 生效期读模型可在查询时自动正确，不必为所有字段设置定时写回；确需通知、消息和异步投影的任务应有worker与恢复机制。

### Gaps

- 没有在本次只读研究中复现宕机/重放/并发重路由；以上为代码中缺少可靠交付闭环的判断，不宣称当前单库事务存在丢写。
- HC与薪酬只应做编制/预算与结果展示；无需为了补联动引入算薪引擎。

## 三 通用SaaS与iOS是否具备规模化运营证据

### Takeaway

已有验证覆盖当前业务规模，尚不能推断企业级负载、灾难恢复或移动端真机质量。租户配置、多语言时区、运行监控和恢复演练应单独作为交付门槛。

### Cited Findings

- **P1确定缺口，配置平台和多租户入口**：Tenant当前核心属性只有slug/name/createdAt与关系；组织、岗位字段在DTO与代码白名单中固定，未检出自定义字段/表单/视图/约束规则的元数据模型。loginLocal从AUTH_TENANT_SLUG/BOOTSTRAP_TENANT_SLUG确定单租户部署入口；这保留隔离，却不等于SaaS租户开通、停用、子域路由、配额、配置发布和回退已完成。[Tenant](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:180)、[固定组织字段](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/organization-temporal.service.ts:37)、[固定登录租户](/Users/dongxuma/hr-saas-mvp/apps/api/src/auth/auth.service.ts:10)。验收：租户配置变更版本化、可验证和回退；业务租户不可影响其他租户；跨租户用户同工号可正确路由。单国家试点不必首期建立完整国际集团配置。
- **P2确定缺口，统一语言与时区**：Web固定zhCN/dayjs zh-cn，移动端组织日期明确采用UTC零点，显示用设备toLocaleString；尚未有Tenant.timeZone/locale的统一口径。[Web语言](/Users/dongxuma/hr-saas-mvp/apps/web/components/layout/AppProviders.tsx:4)、[移动端组织日期](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:33)。验收：租户时区定义业务日，客户端本地展示不改变生效时点；跨午夜/夏令时/日期导入输出一致。不是要求立即开发各国薪资规则。
- **P1生产化前补，健康检查与可观测**：health只固定返回ok，不检查数据库或依赖；已有x-request-id和安全错误响应，但异常过滤器无logger记录原始错误或关联审计id。仓库未找到标准metrics/tracing/告警配置。[health](/Users/dongxuma/hr-saas-mvp/apps/api/src/app.module.ts:14)、[请求ID](/Users/dongxuma/hr-saas-mvp/apps/api/src/main.ts:25)、[异常过滤器](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/api-exception.filter.ts:8)。验收：liveness/readiness区分；DB不可用时readiness失败；按tenant/requestId/changeSet追踪发布和异步执行；日志脱敏；审批阻断、事件堆积、异常率有告警。
- **P1生产化前需专项验证，备份恢复**：现有local-postgres.py是开发集群启停，不是备份/恢复；compose只有开发Postgres服务和持久卷，源码scripts未检出pg_dump/restore或自动恢复演练。不能仅凭仓库缺文件断定实际部署平台没有备份。[开发数据库脚本](/Users/dongxuma/hr-saas-mvp/scripts/local-postgres.py:1)、[Compose](/Users/dongxuma/hr-saas-mvp/compose.yaml:1)。验收：定义RPO/RTO和保留策略，在空环境实际恢复组织版本、授权、审批、JD和审计，并校验一致性；保留演练记录。
- **P1需专项验证，规模与导出**：当前组织图按每个节点重新求后代，再扫描岗位/任职/预留等；快照一次读取租户有效数据。51组织/108岗位的通过记录不能证明万级组织可用。批量导入当前明确200行上限，属于可接受试点边界，不能说导入无限制。[组织图多次聚合](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:40)、[逐节点调用](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/org-chart-policy.ts:90)、[全量快照](/Users/dongxuma/hr-saas-mvp/apps/api/src/platform/organization-snapshot.service.ts:13)、[导入200行限制](/Users/dongxuma/hr-saas-mvp/apps/api/src/people/department-management.dto.ts:24)、[当前数据规模验收](/Users/dongxuma/hr-saas-mvp/docs/reviews/2026-10-29-org-planning-verification.md:18)。验收：先约定目标组织/岗位/员工规模，再压测P95延迟、内存、数据库查询量；大图按需加载/聚合预计算、异步导出和作业进度；不能以无限Canvas作为扩展方案。
- **P1/P2部分实现，iOS正式交付**：移动端有组织/通讯录、成本中心、负责人、岗位、编制、实虚线关系和JD关联数查询；岗位卡尚未展示本轮Web职级与budgetOverHc，异动审批显式只读。session仅内存，代码注释明确持久登录需Keychain与可撤销refresh token；本轮验收只有类型检查与Hermes导出，不是原生真机/前后台恢复/推送/离线重试验收。[移动组织卡](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/OrganizationScreen.tsx:38)、[内存会话](/Users/dongxuma/hr-saas-mvp/apps/mobile/src/session.tsx:10)、[移动API超时](/Users/dongxuma/hr-saas-mvp/apps/mobile/src/api.ts:13)、[验证范围声明](/Users/dongxuma/hr-saas-mvp/docs/reviews/2026-10-29-org-planning-verification.md:32)。验收：同一账号同一时点Web/iOS指标一致；真机登录/过期/撤权/弱网/重复提交/后台返回；Keychain储存可撤销凭证；消息只显示通知允许内容。无需在iOS复制重型组织配置画布。
- **已有证据，不能夸大**：最近143项API、35项Web、8项数据库测试及四组浏览器验证已过，这支持当前范围交付，不等于无bug、经过安全认证或具备全球SaaS可靠性。[验收记录](/Users/dongxuma/hr-saas-mvp/docs/reviews/2026-10-29-org-planning-verification.md:13)。

### Inferences

- 建议发布顺序：先补分权/角色启停影响预览/组织异动执行与权限历史；再补事件对账、生产运行保障和真机；随后做租户元数据与国际化。没有发现足以支持“当前必须停机”的确定严重漏洞，因此本报告不虚构P0事故。
- “完善”的可验收定义：每项变更可解释、可预览、可审核、可追溯、失败可恢复；单纯增加菜单和卡片无法替代这些能力。

### Gaps

- 未运行压测、故障注入、恢复演练、真机测试或渗透测试；具体容量、SLO与恢复目标尚不能给出实测承诺。
- 没有读取外部运维平台或云账号；仓库外监控/备份是否存在需后续核实。
