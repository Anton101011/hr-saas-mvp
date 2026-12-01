# 管理员保护修复复核

请继续只读复核首批代码，不改文件、不跑命令、不读凭据。

你指出的自定义最后管理员问题已处理：RoleService新增 requireOtherAdministrator 按有效TENANT+rbac.users.assign_roles能力计算；角色停用、编辑丢失管理员能力、用户直接角色替换均调用。原硬编码workspace_admin的判断已移除。新增 apps/api/test/administrator-continuity.test.mjs 复现解绑和编辑丢失两种路径的红测，再修复后，相关角色25项测试通过；真实HTTP脚本新增相同用例（运行中的验收将独立判断）。

请读取 apps/api/src/roles/role.service.ts 和上述新测试，判断是否确实解决你的问题、有无新风险。另已补 organization-capacity.service.ts pending HC每个保守预留1FTE注释及OpenAPI说明；该约定没改业务数值。

浏览器发现 apps/web/components/workspace-permissions.ts 旧TENANT限制会使新scoped组织接口无法从UI进入，已新增明确ORG_SUBTREE/SELECTED_ORGS +组织根 +同项动作的入口许可；rbac和全局流程配置仍TENANT。请一并核对该helper不因无root或不相关TENANT权限扩大菜单权限。服务端仍执行细粒度授权。

约500—900汉字，指出仍需修复的问题或明确确认原问题已修复，说明静态边界。不要将已有单测文字当成独立执行结果。
