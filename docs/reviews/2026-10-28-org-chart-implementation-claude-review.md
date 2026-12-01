# Claude Code 实现只读审查

以下为实际 Claude Code 会话 dadd7241-28af-4593-ad7c-1502efa795f5 的第三轮原文。subtype=success，is_error=false。

已只读审阅白名单中全部实现文件（服务、控制器、策略、守卫、两端测试、Web组件与model、契约片段），未执行命令、未修改文件。结论如下。

## 总体结论
本轮实现与前两轮审查结论高度吻合，六个重点领域（权限、同一时点、层级裁剪、空值vs0、竞态、缩放导出四字段）均有对应代码路径且有单测/浏览器回归覆盖。发现 **1 处可复现的实现缺陷（P2）**，另有 1 处值得记录的非阻塞行为差异（P3），未发现 P0/P1。

## 可复现实现bug

**P2 — 祖先链存在时点缺口（非循环、非正常根）的分支会绕过 `maxDepartmentDepth` 裁剪**
文件：`apps/api/src/platform/org-chart-policy.ts:29` 与 `:62`。
`derive()` 中 `inherited=parent?derive(parent):{treeDepth:0,band:org.parentId?null:0,hasDepartmentOrTeam:false}`——当某组织 `parentId` 有值但该父级在当前 `asOf` 未生效（现实中会发生：父组织版本在此刻存在时点空档，而子组织本身仍生效），该节点及其**全部后代**的 `band` 永久为 `null`。而 `include()` 的裁剪条件 `exceeds=...&&band!==null&&band>options.maxDepartmentDepth`（第62行）要求 `band!==null` 才会裁剪，因此这类"祖先链断裂"的分支在设置"展开到一级部门"等层级裁剪时**完全不受限深度约束**，会无限下钻展示，而同一张图里其他正常分支会在设定层级被截断——这与用户在补充材料中明确要求的"不让TEAM/OTHER的null级次绕过已被截断的部门祖先"在精神上是同一类问题，只是触发条件从 TEAM/OTHER 换成了"父级时点缺口"。
现状：数字字段本身仍正确显示为 `null`/"待确认"（不会误导编制数据），也已有 `warnings` 提示"缺少有效祖先"，所以不是数据错误，而是**层级裁剪功能对这类分支失效**，可能导致画布意外变大。`apps/api/test/org-chart.test.mjs:27-31` 的"missing ancestors"用例只验证了孤立场景（整棵树只有孤儿分支，未设置 `maxDepartmentDepth`），**没有�covera "正常树中嵌入一个时点缺口分支+同时设置 maxDepartmentDepth" 的组合场景**，所以这个回归没有被测试捕获。建议：要么让 `exceeds` 对 `band===null` 也按"未知即视为超限"处理（更保守，只保留该节点本身+祖先路径提示，不展开其后代），要么至少补一条组合测试把当前行为固化为"已知选择"而非遗漏。

## 其余六个重点领域核查（均未发现阻塞问题）

- **权限**：`org-chart.controller.ts:10`→`permission.guard.ts:9-13,33-36`（`organization.read` 在 `tenantOnlyActions` 中，要求同一权限码的 TENANT 角色）+ `org-chart.service.ts:14` 服务层二次校验，与既有 `/organization/snapshot` 同构，未发现权限绕过或借用其它动作角色升权的路径；测试 `org-chart.test.mjs:40-43` 显式验证了"ORG_SUBTREE 角色即便同时持有其他动作的 TENANT 角色也会被拒绝，且零数据访问"。
- **同一时点**：六张表（orgUnitVersion/positionVersion/positionCapacity/orgCapacity/employmentAssignment/employeeStatusPeriod）都在同一个 `$transaction` 内用同一个 `at` 做 `effectiveAt` 过滤（`org-chart.service.ts:28-35`），测试逐表断言了 `validFrom.lte`/`validTo` 边界与事务隔离级别（`org-chart.test.mjs:44-47,78-84`），未见遗漏字段或不同查询用不同时间戳的情况。
- **层级裁剪**（除上述P2外）：容器型（GROUP/COMPANY/BU/事业部）`band` 恒为0不受裁剪影响、选中根高于裁剪上限时仅保留根本身且不重编号、TEAM/OTHER 透明传递父级 band 这几条行为均与伪代码和前序验收用例一致，且有专门测试覆盖（`org-chart-policy` 的"containers reset..."用例）。
- **空值 vs 0**：`metrics()`（`org-chart-policy.ts:49-58`）对"存在但未配置编制"返回 `null`（`values.some(v=>v===undefined)`），对"范围内确实没有岗位/容量记录为0"返回真实 `0`，两者路径分离正确，前后端测试均有专项断言区分"—"与"0 人"。
- **异步请求竞态**：`OrganizationTree.tsx` 的两段 `useEffect`（46-52、53-64）均采用标准 `active` 闭包守卫 + `responseKey===requestKey` 二次过滤丢弃过期响应，浏览器回归测试第99行专门模拟"先触发慢请求，再切换范围"的场景并断言旧数据不会覆盖新视图，逻辑和测试均成立，未发现竞态漏洞。
- **缩放/导出/四字段**：`chartDimensions`（`chart-model.ts:49-52`）按真实节点数动态计算画布尺寸并用于实时容器与导出渲染双处复用，字段固定为"名称+层级标签+核定编制+在岗"四行（`nodeLabel`, `chart-model.ts:33-36`），contextOnly 节点仅两行，均有专项测试断言文本内容及 PNG/SVG 尺寸下限，未发现字段遗漏或导出与屏显不一致。

## 非阻塞记录（P3，建议知悉不必现在处理）
`chart-model.ts:31` 的 `searchChartNodes` 把"rootId 之上的上下文祖先"和"搜索未命中但作为路径保留的祖先"复用同一个 `contextOnly` 布尔值；后者在后端实际是有真实编制/在岗数字的（只是没匹配搜索词），前端据此隐藏了这些本来有效的数字。不是数据错误，只是两种语义被合并成一个标记，未来如需在搜索场景下展示这些真实数字，需要拆分字段，目前不影响正确性。

## 修复处置

- P2：补回归先复现失败，再把受限级次下的未知根保留但停止下钻，新增只读说明。12项专项服务端测试通过。不限层级仍完整展示。
- P3：搜索祖先仅作路径而隐藏数字是本轮既定需求，保留该行为。
- 浏览器额外发现清除范围后画布空白：加载状态控制DOM挂载，图表初始化effect同步依赖loading，同组回归已通过。

## 第四轮修复复核原文

## 复核结论：两项修复均已闭环

**1. P2（时点缺口分支绕过层级裁剪）—— 已修复，逻辑正确。**
`org-chart-policy.ts:62` 改为 `exceeds=...&&(band===null||band>options.maxDepartmentDepth)`，`band===null` 时与超限同等对待：第63行 `if(exceeds&&!selectedRoot) return` 使非选中根的未知级次子树不再下钻；第65行区分提示文案"级次未知"；未设置 `maxDepartmentDepth` 时 `exceeds` 恒为 `false`（`options.maxDepartmentDepth!==undefined` 短路），未知分支仍完整保留，与原有"missing ancestors"用例（27-31行）不冲突。新增测试 `org-chart.test.mjs:85-93` 构造"正常公司+时点缺口孤儿分支"混合树，断言限深后 `orphan` 保留但其子孙 `child/team` 被裁掉、提示文案命中"级次未知"、且不限深时仍为5个节点、两种情况下 `summary` 一致（计数不受裁剪影响）。修复与测试完全对应此前指出的缺口，无遗留问题。

**2. 清空范围后偶发空画布 —— 修复方式合理，但静态读码无法确认竞态已消除，需以浏览器回归为准。**
`OrganizationTree.tsx:70` 初始化 effect 增加 `loading` 守卫（`if (loading || !chartRef.current || !tree) return`），并将 `loading` 加入依赖数组（第87行 `[tree, direction, loading]`），使图表初始化与 `{loading ? <Skeleton/> : tree ? <div ref={chartRef}>...` 的 DOM 挂载条件（第157行）保持同步：`loading` 从 `true→false` 翻转时会重新触发该 effect，避免"`tree` 引用未变但 DOM 节点已重新挂载、旧 effect 实例操作的是已卸载节点"的时序问题。这一改动在静态阅读层面自洽，是针对"effect 依赖与条件渲染不同步"的恰当最小修复。但该类竞态本质上依赖真实渲染时序，仅凭 Read 无法证明问题已消失，只能确认改动方向正确、未引入新回归迹象（cleanup 逻辑、依赖数组其余部分未变）。确认是否真正解决仍需依赖你提到的同组浏览器回归实测结果。

两项修复均未发现新的遗留问题；第二项的最终确认权在实际浏览器回归，而非本次静态复核。

## 实测补充

修复后，包含清除范围、迟到请求、历史时点、四字段SVG和PNG源校验的同组浏览器专项回归已通过。随后完整验收也通过全部功能检查；因补保留原有成本中心搜索而触发源码指纹保护，最终冻结版本完整验收已通过，已输出 ORGANIZATION_MODULE_DONE。成本中心仅作为检索元数据，不进入图节点文字或导出。
