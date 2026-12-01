# 首批企业组织闭环修复复核原文

# 管理员保护修复复核结果

## 结论：原问题已修复，逻辑正确
`role.service.ts:14-20` 新增的 `requireOtherAdministrator` 统一按"持有 `active:true`+`dataScope:'TENANT'`+`rbac.users.assign_roles` 权限的其他用户/角色"计数，`setState`（line 65-67）、`update`（line 113-116）、`assign`（line 157-161）三处均已改为调用该方法，原 `assign()` 硬编码 `code==='workspace_admin'` 的分支已彻底移除。三处触发条件分别对应：停用角色时丢失该能力、编辑角色使其失去TENANT范围或该权限、直接授权替换时丢失该能力，覆盖面与此前指出的缺口一致。

逐行核对 `assign()`（line 157-161）：`adminRole` 条件先判断用户当前是否持有可用的管理员能力（`currentAdmin`），再判断新角色列表中是否仍含至少一个具备该能力的角色（`tx.role.count(...)`），只有"当前有、新列表无"才触发校验，不会误伤"仍保留其他管理员角色"或"本来就不是管理员"的场景。由于职位派生角色不能携带 `rbac.*` 权限（`update()` line 118 与 `jwt-auth.guard.ts` 一致排除），管理员能力只能来自直接 `userRole`，`requireOtherAdministrator` 用 `userRole` 关系查询是完备的，没有遗漏职位派生路径的可能。

未发现该修复引入新的越权或自锁死角：三处检查都只会"新增拦截"，属于更严格而非更宽松，不构成权限扩大。

测试文件 `administrator-continuity.test.mjs` 通过手写 mock 的 `tx` 精确复现了"置空角色列表""替换为另一管理员角色""编辑丢失权限"三种路径，断言行为与源码逐行核对一致，但这只是我对**测试代码逻辑**与**被测代码逻辑**的静态比对，并不等于我独立运行过它；是否真的25项通过、以及HTTP验收结果，我没有执行验证，仍需以实际运行结果为准。

## workspace-permissions.ts 核对：未扩大菜单权限
新 `hasWorkspacePermission`（line 6-12）对 `rbac.*` 和 `tenantActions`（含 `workflows.templates.*`）仍强制要求 `TENANT` 授权；仅对 `scopedOrganizationActions` 四个动作放行 `ORG_SUBTREE/SELECTED_ORGS` 且 `orgUnitIds` 非空的授权，且要求该 grant 本身携带对应 permissionCode，不会被其他不相关的TENANT授权或空root放大。该逻辑与服务端 `organization-access.service.ts` 的 `requireOrganizationPermission` 判断条件一致。唯一需要注意的是：该助手按permission粒度放行，而服务端 `PermissionGuard` 是按controller方法名白名单（`scopedOrganizationWrites`等）更细粒度放行，二者粒度不对等——可能出现UI按钮可点但对应接口尚未入白名单而被服务端403的情况,这是功能性体验问题，不是越权风险，符合你所说"服务端仍执行细粒度授权"的前提。

## 静态边界
本次结论仍基于源码交叉阅读，未运行测试、未连库、未复核 `.local`/`dist` 等编译产物与源码是否同步；也未核对两个mock测试之外、真实HTTP验收脚本的实现细节。
