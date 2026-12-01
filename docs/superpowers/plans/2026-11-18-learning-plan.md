# 学习计划闭环

目标：将现有LearningAssignment表和员工端迁移提示变成HR分配→员工开始→完成的真实流程，包含范围权限、版本和通知，不建设课程内容平台/考试/证书。

1. 数据：增加version默认1、assignedAt可空（旧记录未知，新分配服务器写入）。LearningStatus增加CANCELLED，用于未完成的误分配回收；完成记录不得撤销。employee/assignedBy关系改租户复合FK。时长为可空正整数，dueDate为无时区日历日期，不计算工时薪资。
2. 查询：GET /learning-assignments按learning.read对应EmployeeScope分页，status/employeeId可选；GET /learning-assignments/mine仅当前绑定员工，返回linked明确未绑定。统一返回items/page/pageSize/total，记录含id/title/summary/dueDate/estimatedMinutes/status/completedAt/assignedAt/version/employee{id,employeeNo,fullName}。
3. 分配：GET /learning-assignments/eligible-employees供learning.assign按相同权限范围搜索工号姓名，最多20条；POST /learning-assignments输入employeeId/title/summary?/dueDate?/estimatedMinutes?，目标必须当前有效员工。Serializable事务创建计划、审计并通知已关联账号；没有账号可保存计划，员工后续绑定后可读。
4. 自助：PATCH /learning-assignments/{id}输入expectedVersion/status(IN_PROGRESS或COMPLETED)。当前本人ACTIVE/PENDING_EXIT，ASSIGNED→IN_PROGRESS→COMPLETED，只允许顺序状态转换，同一状态不改首次完成时间；版本冲突409，别人/跨租户404。完成后通知分配人。
5. 取消：POST /learning-assignments/{id}/cancel输入expectedVersion，learning.assign同scope，未完成任务→CANCELLED，审计/通知同事务。已完成不可取消。无删除接口。
6. UI：Web /learning支持授权范围列表、工号姓名查找、分配、取消及本人开始/完成；Expo首页学习计划入口显示本人列表/状态/进度按钮。表单失败保留、局部刷新、只显示获权操作。
7. 验证：先红绿测状态/版本/范围/白名单；SQL租户与状态约束；真实HTTP跨账号/跨租户、并发更新唯一成功、通知和取消；浏览器与双端类型/构建通过后独立验收部署。

依赖：考勤批次完整验收后才改动正在冻结的源代码。所有配置数据归本系统；不导入预览样本。

## 固定契约

- /mine需learning.read；更新需learning.update_self。仅有更新权限不会自动获得列表权限，角色配置应明确两项。未绑定/mine返回linked=false、空items；已绑定返回true。
- eligible-employees?search=关键词，空白返回[]，最长100字符，返回最多20条{id,employeeNo,fullName}，按工号/id排序，受learning.assign本身的数据范围约束。
- title去除首尾空白后1..200字符，summary可省略/null或最多2000字符，dueDate可省略/null或严格YYYY-MM-DD，estimatedMinutes可省略/null或1..100000整数。新记录assignedAt服务器时间，旧null保持未知。
- 所有列表分页page=1/pageSize=20，pageSize最多100；管理列表可按status/employeeId过滤。响应字段必填，summary/dueDate/estimatedMinutes/completedAt/assignedAt可null。employee仅id/工号/姓名，不含联系方式。
- PATCH先检查本人及资格，再expectedVersion。版本过期409；版本匹配且目标状态已相同返回原记录，不增加version、不更改首次完成时间。新转移CAS增加version，完成时写completedAt；取消也CAS增加version并保留历史。不允许ASSIGNED直接跳COMPLETED、COMPLETED/CANCELLED退回或完成后取消。
- 新记录可用assignedAt不空来执行状态/完成时间完整性约束；历史记录的未知完成时间不能自动补成迁移时间。
