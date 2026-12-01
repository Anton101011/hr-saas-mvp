请延续之前组织图方案审查，审查已实现代码，只读，不执行命令、不修改文件、不读取凭据。

本项目不在Git中。工作目录 /Users/dongxuma/hr-saas-mvp。请用 Read 读取以下白名单文件（均相对此目录），返回简洁中文审查，重点只报可复现的实现bug，标明文件和行号/严重性；无阻塞也明确说出。约800字。

最新口径已落定并告知用户：在岗=有效主岗 ACTIVE+PENDING_EXIT去重；SUSPENDED仍占后台HC但不计展示在岗。不修改现有HC审批计算。不要把之前待定问题再当实现bug。跨容器提示只读，部门级次由真实完整路径计算，TEAM/OTHER透明，选中D2保持D2。编制模式SUBTREE核定/唯一岗位汇总，不回退、不混加。上下文祖先数字为空；切层级/搜索不改完整范围统计。

白名单：
- docs/superpowers/plans/2026-10-28-org-chart-planning-view.md
- apps/api/src/people/org-chart.service.ts
- apps/api/src/people/org-chart.controller.ts
- apps/api/src/people/people.module.ts
- apps/api/src/platform/org-chart-policy.ts
- apps/api/src/auth/permission.guard.ts
- apps/api/test/org-chart.test.mjs
- apps/web/components/org-routes/OrganizationTree.tsx
- apps/web/components/org-routes/chart-model.ts
- apps/web/components/org-routes/OverviewPage.tsx
- apps/web/test/org-chart-model.test.mjs
- apps/web/test/org-chart-browser.cjs
- packages/contracts/openapi.yaml (仅organization/chart和OrganizationChart模式相关片段)

请具体看权限/同一时点/层级裁剪/空值vs0/异步请求竞态/缩放导出全图四字段。测试通过不等于没bug。无需介绍SAP/金蝶或再提新功能。