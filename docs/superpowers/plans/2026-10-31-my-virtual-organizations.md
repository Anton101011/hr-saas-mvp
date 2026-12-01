# 员工本人虚拟组织入口实施计划

**Goal:** 将现有本地项目/委员会成员关系开放为 Web 与 iOS 本人只读入口，保持行政组织和编制不受影响。
**Architecture:** 复用 VirtualOrg / VirtualOrgMembership，通过认证上下文取得 tenantId、employeeId。GET /me/virtual-organizations 不接受用户或员工参数，单次查询当前有效、未取消且组织启用的成员关系，白名单返回。目录名称仅代表当前资料，明确标记 CURRENT_CATALOG，不宣称历史名称回溯。
**Tech Stack:** NestJS、Prisma、OpenAPI、React/Ant Design Drawer、React Native。

本批为主计划12的前置读取闭环；不把成员关系等同投入FTE，不新增薪资计算、自动权限继承或HC占用。未绑定员工返回 linked=false 与空列表。有效期含起点、不含终点；取消和未开始关系隐藏。数据库不增加演示数据。

## 执行与验证

- [x] API测试先失败：未绑定账号不查数据库；查询同时限定租户/员工、取消标志、起止日期、组织启用；响应不含成员理由或其他员工字段；无组织权限的本人可读。
- [x] 实现独立 MyVirtualOrganizationsService/Controller，在 PeopleModule 注册。只用 GET，不存在写入路径。
- [x] 增加严格 OpenAPI MyVirtualOrganizationsView 和 MyVirtualOrganizationMembership，生成共享类型。
- [x] Web 顶栏“我的项目”抽屉，包含加载、失败重试、未绑定、空列表与成员有效期。iOS首页快捷入口进入同样只读页面，保留原六个底部导航。
- [x] 使用隔离测试租户真实HTTP验证当前/未来/已结束/取消/停用、跨租户与未登录隔离；验证查询前后HC和任职数量不变，并清理测试数据。
- [x] 运行API回归、Web/mobile类型、共享契约检查、浏览器交互和生产构建，再将验收版本部署3000。

无需审批或新迁移：本批没有业务写入；数据库73模型维持不变。原生iOS真机仍需完整Xcode，不用类型检查代替真机验证。项目目录本身未做双时态，本人入口只允许当前查询；任意历史回溯属后续治理。

审查补充：Claude Code静态审查未发现阻塞缺陷；浏览器回归发现新增顶栏入口引发390px溢出，已改图标入口和窄屏换行，并增加320/390px断言。补充真实RemoteStatus渲染的移动端重试接线测试；该单测仍不代替原生真机。CSS加入构建指纹，需以重新全量验收结果为准。

最终验收：2026-11-01T00:13:23+0800，340 API＋105 Web＋11 DB＝456项，七组真实HTTP、十一组浏览器、Web生产构建、iOS类型/Hermes全部通过。MY_VIRTUAL_ORGANIZATIONS_DONE。部署3000后，真实账号本人项目接口/抽屉及部门和组织图再次验证通过。
