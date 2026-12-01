# 组织规划一期 Claude Code 静态复审

已只读阅读全部白名单文件，未执行命令、未读凭据。结论：**本轮改动在静态代码层面未发现可复现的实现 bug**，六个重点关注项均有对应证据支持；下方按关注点给出依据，末尾说明静态复核的局限。

**预留/审批中是否双计**：`org-chart-policy.ts:61-65` 中 `reservedHc`（来自 `PositionReservation` 表）与 `pendingHc`（来自 `organizationPendingHc` 对 HC_REQUEST_STATE/OFFER_STATE 事件去重后的剩余量）各自独立求和后相加进 `budgetOverHc`；`organization-pending-hc.ts` 是从 `organization-snapshot.service.ts` 抽出的同一份既有函数（`organization-snapshot.service.ts:3,36` 直接复用），未改变口径。`org-chart.test.mjs:105-111` 的"accepted offers consume pending requests without double counting reservations"用例验证了 accepted offer 会正确减少 `pendingHc`，但未在同一用例里验证"accepted offer 同时在 `reservedHc` 侧增加对应记录"这一移交动作，不过该移交逻辑属于既有 `PositionReservation`/Offer 流程，非本轮新增代码，不计入本轮问题。

**指标 null 与 0**：`overHc`/`budgetOverHc` 在 `approvedHc===null` 时显式置 `null`（`org-chart-policy.ts:64-65`），未配置与配置为 0 分离；前端 `PositionScreen` 抽屉表格对 `value==null` 渲染"—"、仅 `>0` 时渲染红色 Tag（`OrganizationTree.tsx:179`），未发现 0 被误判为缺失或反之。

**职级与组织层级区分**：`gradeLabel`/`hierarchyLabel` 走两条独立数据源（`grade.rank` 仅用于职级排序，`band` 仅用于部门级次），UI 文案显式声明"职级不代表部门级次"（`OrganizationTree.tsx:167,173`），未见混用。

**日期/租户边界**：本轮新增的 `reservations`、`events` 查询与既有 6 张表一样显式 `tenantId: actor.tenantId` 且复用同一 `effectiveAt(at)`（`org-chart.service.ts:28-38`），`org-chart.test.mjs:44-48,112-120` 对此有专项断言，未发现越权或时点不一致。

**前端 zoom/effect**：`chartZoomStyles`（`chart-model.ts:44-48`）在初始化、滚轮 `treeroam`、+/− 按钮三条路径（`OrganizationTree.tsx:90,92-96,110-112`）都同步调用，且 `onRoam` 回调中的 `setOption` 只改 `label`/`leaves` 样式、不含 `zoom` 字段，不会递归触发 `treeroam`，未发现循环更新风险；主 effect 依赖 `[tree, direction, loading]` 不含 `zoom`，缩放不会导致整图重建。

**抽屉范围数据越界**：`detailPositions`（`OrganizationTree.tsx:72-78`）用 `fullResponse.nodes`（未裁剪的完整树）计算 `detailRootId` 的真实全量后代，但过滤对象是 `current.positions`——其在后端始终按未经 `maxDepartmentDepth` 裁剪的 `scope` 计算（`org-chart-policy.ts:47,98`），即展示折叠不影响统计完整性；`detailRootId` 只能来自当前已加载范围内的 `rootId` 或非 `contextOnly` 节点（双击守卫 `OrganizationTree.tsx:89`），未发现跨租户或跨越未授权范围的数据泄漏路径。

**局限说明**：以上结论基于代码逻辑与单测断言的静态核对，缩放是否真的消除画布重叠、6行文字在各分辨率/浏览器字体渲染下是否实际不重叠，仍需 `org-planning-browser.cjs`（已覆盖 30/50/100/200% 缩放几何校验与节点文字包围盒不重叠断言）实际跑通后才能确认，静态通过不代表该浏览器回归已通过，这一点与你的前提一致，本轮复核不替代其结果。

补充：复审后删除了节点双击和单独 detailRootId 状态；抽屉直接使用当前查询返回的 positions，范围由服务端同一时点投影限定。浏览器验证结果另行记录。
