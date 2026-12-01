# Web 组织路由与页面实现

## 四个页面

| 路由 | 页面 | 内容 |
| --- | --- | --- |
| /org/overview | 架构总览 | 四项数据卡片；按钮展开/收起 ECharts 全景图 |
| /org/departments | 部门管理 | 历史日期快照、部门表格、维护抽屉、撤销申请、Excel 导入导出 |
| /org/positions | 岗位与编制 | 原有岗位台账、核定HC/FTE、岗位归属与职级、汇报关系、JD |
| /org/settings | 架构设置 | 全局字典、虚拟组织、职务分类、组织历史/编制与变更审批 |

根路径跳转 /org/overview。所有页面共用 RootLayout → AppProviders → WorkspaceSessionProvider → AdminLayout，登录上下文位于共享布局内，客户端导航与前进后退不会重新登录。硬刷新仍使用既有的重新登录策略，令牌不写入浏览器持久存储。

侧栏使用 Ant Design Layout.Sider 与 Menu 子菜单，选中键直接使用 pathname。支持桌面折叠/展开；窄屏展开使用遮罩层，点击目标后收起，不挤压内容区域。菜单与路由都按当前授权校验；按钮另按 create/update 等动作授权。旧 HC、成本中心、角色与审批页面保留到各自的真实路由。

## 完整源码入口

- apps/web/components/layout/AdminLayout.tsx：统一布局、面包屑、侧栏与响应式。
- apps/web/components/layout/WorkspaceSession.tsx：共享会话、权限刷新、401失效及旧请求隔离。
- apps/web/components/layout/navigation.ts：四个子菜单和其他页面的路由表。
- apps/web/app/org/*/page.tsx：四个 Next App Router 页面。
- apps/web/components/org-routes/OverviewPage.tsx：总览卡片、加载/错误状态与看板按钮。
- apps/web/components/org-routes/OrganizationTree.tsx：ECharts SVG 树、方向、搜索、缩放、全屏及图片下载。
- apps/web/components/org-routes/DepartmentsPage.tsx：日期、表格、工具栏及撤销申请。
- apps/web/components/org-routes/DepartmentDrawer.tsx：表单校验与上级组织树、成本中心、负责人岗位。
- apps/web/components/org-routes/DepartmentImport.tsx：本地 Excel 解析、错误预览、模板与导出。
- apps/web/components/org-routes/department-model.ts：日期、级联、导入检查及负责人差异计算。
- apps/web/components/org-routes/mock-api.ts：独立只读 Mock 适配器及完整 Mock 数据。

Ant Design v5 使用 React19 兼容包，遵循官方说明：https://5x-ant-design.antgroup.com/docs/react/v5-for-19 。Excel 文件在本地解析，正式配置始终提交本系统 API。

## 总览与 Mock

四指标口径：有效组织单元数量、有效主岗的 ACTIVE 在职人数、组织/岗位实际关联的不同成本中心数量、当前有效代理负责人绑定数量。部门明细的直属/含下级人数继续包含 ACTIVE、SUSPENDED、PENDING_EXIT，不含已离职。

正式路由读取 /organization/snapshot 与 /cost-centers；Mock 不自动回退、不导入数据库。演示或组件测试可以注入同一接口形状的适配器：

```tsx
import { OverviewPage } from '../components/org-routes/OverviewPage';
import { createOrganizationMockApi } from '../components/org-routes/mock-api';
const mockApi = createOrganizationMockApi();
export default function Example() {
  return <OverviewPage api={mockApi} can={() => true} />;
}
```

Mock 的主要结构如下，完整字段与多层级数据见 mock-api.ts：

```ts
type Snapshot = {
  asOf: string;
  historyStartsAt: string | null;
  units: Array<{
    id: string; parentId: string | null; code: string; name: string;
    type: string; active: boolean; level: number;
    costCenterId: string | null;
    costCenter: { id: string; code: string; name: string; active: boolean } | null;
    activeCount: number; suspendedCount: number; pendingExitCount: number;
    directCount: number; subtreeCount: number;
    leadership: Array<{
      id: string; kind: 'PRIMARY' | 'ACTING' | 'DEPUTY';
      positionId: string; positionTitle: string; validTo: string | null;
      holders: Array<{ id: string; employeeNo: string; fullName: string }>;
      vacant: boolean;
    }>;
  }>;
  positions: Array<{ id: string; orgUnitId: string; costCenterId: string | null }>;
};
```

示例指标为 4 / 18 / 2 / 1。树搜索只在前端进行，匹配组织名称、成本中心名称或编码，保留命中节点的祖先路径。默认不创建图实例；展开后提供横纵切换、30%～200%缩放、平移、全屏及 Escape 退出。导出使用完整展开树，不把当前视口裁切当作整张架构；SVG 保留中文，PNG 由本地 SVG 栅格化，不调用外部图片服务。

## 部门交互和持久化

日期默认今天：今天查询截至当前时刻，历史日期查询本地当天结束时刻，并转换为带时区 ISO；迟到响应不会覆盖新日期的数据。历史表格不作为维护的默认值，抽屉单独读取当前组织资料。

新增要求编码、名称、类型和原因；上级树禁用本节点及其全部下级；成本中心与负责人使用本系统已配置选项。负责人选择岗位，不直接选择人员。代理必填截止时间。仅修改名称/成本中心时不发送负责人字段，避免无意结束已安排的未来负责人绑定；显式清空负责人字段才表示结束绑定。

- POST /organization/departments：同一事务创建组织、版本、成本中心关联及负责人岗位绑定。
- POST /organization/changes：维护、负责人调整或撤销生成草稿，独立管理员审核后原子生效，不能自审。
- 撤销是停用申请，不物理删除；仍有有效岗位或负责人等依赖时，审核拒绝，不强行破坏下游关系。
- POST /organization/departments/import：整批校验后按父子拓扑顺序创建，任意一行失败整批不写入。

Excel 最多 2MB/200 行，支持中文表头：组织编码、组织名称、上级编码、类型、成本中心编码、生效时间。先在浏览器预览重复编码、未知上级、循环、无效成本中心或日期等错误，确认后只发送一次整批请求。导出使用当前所选快照，保留查询日期。

## 验证入口

- 前端单元测试：apps/web/test/org-navigation.test.mjs、org-overview-model.test.mjs、org-department-model.test.mjs。
- 浏览器：apps/web/test/organization-routes-browser.cjs，覆盖四路由、登录保持、折叠高亮、看板按需显示、导出、历史日期、抽屉、Excel、撤销、授权及390px布局。
- 真数据页面：apps/web/test/organization-live-browser.cjs，只读登录现有本地账号，验证总览及部门页面。
- 后端：apps/api/test/department-management.test.mjs、organization-change.test.mjs。
- 真实事务：scripts/check-organization-module.cjs，在独立租户验证新增、拓扑批量导入、失败零写入及负责人原子审核，结束清理。
- 全量：HR_ORGANIZATION_WEB_BUILD=/tmp/hr-org-routes-build python3 scripts/verify-organization-module.py。

## 本轮结果

124 项服务端测试、25 项前端测试、8 项数据库测试及完整浏览器回归通过。Web 生产构建、iOS 类型与打包回归、真实本地账号四路由联通均通过。终端已输出 ORGANIZATION_MODULE_DONE。当前3000端口运行新版，Mock 不写入正式配置。
