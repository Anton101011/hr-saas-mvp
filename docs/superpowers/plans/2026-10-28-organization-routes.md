# Web组织路由与Ant Design布局重构

React/Next App Router + Ant Design，ECharts SVG组织树。组织侧栏拆成overview/departments/positions/settings四条真实路由，统一Layout保持登录上下文，看板按按钮展开。Mock适配器独立提供，不写入真实配置。

- [x] 共享会话、Ant Design Layout/Sider/Menu、折叠、路由高亮、面包屑及四个页面。
- [x] 总览四指标、按按钮展开图、树搜索、横纵向、缩放、全屏和SVG/PNG。
- [x] 部门快照日期、Table、Drawer校验及上级树级联、岗位负责人、变更审批。
- [x] 本地Excel解析、预览校验、事务批量创建及快照导出。
- [x] 单元/API/浏览器/构建验证，更新本地预览及交付文档。

验证：导航不重复登录；前进后退高亮；深链可访问；历史迟到响应保护；维护与负责人独立审核原子生效；Excel任一行错误不部分写入；菜单与按钮分别授权；默认不创建图实例。
