请仅用 Read 复核两项最小修复，不执行命令、不修改文件、不读取其他文件/凭据。工作目录 /Users/dongxuma/hr-saas-mvp。只需要200-400字结论。

1. 你指出P2已先用新增测试复现11通过1失败，再修复 band===null 在指定maxDepartmentDepth时视为无法展开；保留该未知根及上下文，不下钻，增加“级次未知”提示。无maxDepartmentDepth仍保留所有未知分支。读取 apps/api/src/platform/org-chart-policy.ts 和 apps/api/test/org-chart.test.mjs 末尾新增用例。12测试已通过。
2. 实际浏览器发现清除组织范围偶发只剩空画布：图表effect只依赖tree/direction，而loading使DOM先隐藏后挂载，tree引用不再变时没有重新初始化。现在在 apps/web/components/org-routes/OrganizationTree.tsx 初始化effect 加 loading 守卫与依赖，跟DOM挂载条件同步。读取该文件即可。前一轮测试真实失败，正用同组回归验证此改动；此前的静态审查不代表实际浏览器通过。

不要再读取OpenAPI或其他长文档。P3搜索祖先隐藏数字是用户既定规则，本轮不拆标记。请给出是否闭环，有剩余问题才列文件行号。