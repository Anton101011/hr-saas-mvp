# 组织架构图分析与Claude Code审查结果

本轮仅分析、整理材料并调用本机Claude Code做两轮只读审查；没有修改SaaS业务代码。

## 推荐方向

1. 采用参考图的分支布局，不把其岗位/职级误当行政部门。
2. 节点只显示组织名称、业务层级、核定编制、在岗；去掉负责人、直属人数、下级人数。
3. 公司/BU/部门作为范围根，一级/二级/三级部门作为展开粒度；公司与BU顺序服从真实树。
4. treeDepth、departmentDepth、viewDepth分开；选二级部门作画布根也不把它改名为一级部门。
5. 核定编制与岗位汇总来源显式，未配置为—而非0；不从在岗差额直接推断可招聘名额。
6. 统计/展开/搜索/导出沿用同一时间快照；保留按按钮展开、横纵、缩放和全屏。

## Claude Code实际审查结果

- CLI版本：2.1.228；模式：safe-mode、plan，仅允许Read工具。
- 会话ID：dadd7241-28af-4593-ad7c-1502efa795f5。
- 两轮均返回success/is_error=false，没有工具权限拒绝。
- 认可组织/岗位区分与整体方向；业务级次、新在岗聚合、岗位编制汇总需要新增逻辑，不能仅改标签。
- 二轮读取守卫后确认：现有组织快照要求同项organization.read的TENANT授权，窄角色403；首轮权限证据缺口已闭环，不是已发现越权漏洞。
- GROUP/OTHER、非标准容器及截断规则已补规格。结构提示选择只读展示，不落库。

## 仍需在开发前定稿

“在岗”是否排除停职：建议显示ACTIVE和有效主岗的PENDING_EXIT，SUSPENDED仍计后台占编，但这不是已确认的新业务规则。负责人和人数关系只从图中隐藏，不删除后台功能。

## 材料

- 分析稿：docs/reviews/2026-10-28-org-chart-analysis.md
- 审查后补充：docs/reviews/2026-10-28-org-chart-clarifications.md
- Claude两轮原文：docs/reviews/2026-10-28-org-chart-claude-review.md
- 参考图：docs/reviews/2026-10-28-org-chart-reference.png

后续可在Claude Code中运行 `claude --resume dadd7241-28af-4593-ad7c-1502efa795f5` 查看/继续该审查会话。
