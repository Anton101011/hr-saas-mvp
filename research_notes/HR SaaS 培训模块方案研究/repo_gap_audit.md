# 仓库现状审计：学习计划与培训模块

## 1. 数据模型与 API 基线

**Takeaway**

仓库已有“学习任务分配”与“培训课程/场次/报名/人工考勤/单次课后反馈”两条基础链路；两者彼此独立，尚未形成可组合的学习计划或完整 LMS 数据模型。

**Cited Findings**

- Prisma 的 `LearningAssignment` 保存员工、分配人、标题/说明、截止日期、预计分钟、状态和完成时间；不关联课程或课件。[schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1239)
- `TrainingCourse` 只有标题、说明、草稿/已发布/归档状态；`TrainingSession` 保存起止时间、单一 `location` 字段、容量和状态。[schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1259) [schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1276)
- `TrainingParticipation` 记录员工报名以及 ENROLLED/ATTENDED/ABSENT/CANCELLED 状态；`TrainingFeedback` 是报名记录对应的一条 1–5 分评分和文字意见。[schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1299) [schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1321)
- Nest `TrainingController` 暴露课程创建/状态更新、场次创建/状态更新、场次列表、员工自助报名、参与者列表、人工考勤、课后反馈读写。[training.controller.ts](/Users/dongxuma/hr-saas-mvp/apps/api/src/learning/training.controller.ts:8)
- DTO 仅接受课程标题/说明，场次时间/地点/容量，课程发布或归档，场次完成或取消，考勤出席/缺席，及评分/意见。[training.dto.ts](/Users/dongxuma/hr-saas-mvp/apps/api/src/learning/training.dto.ts:3)
- `packages/contracts/openapi.yaml` 列出了 `/learning-assignments` 与 `/training/*` 现有端点；检索模型与源码未发现 `CourseMaterial`、`QuestionBank`、`Survey`、`EnrollmentRule` 等对应实体/端点。

**Inferences**

- 目前的“学习计划”更接近可追踪状态的手工任务清单，培训模块更接近带报名名单的课程场次管理。
- “地点或会议链接”共用 `location` 文本，表示可录入信息，但不能表达线上/线下模式或会议平台等结构化交付配置。

**Gaps**

- 缺少课件文件/外链、格式类型、能力分类（如通用能力/领导力）、标签、版本、权限与内容库。
- 缺少课程章节/课件编排、学习顺序、课程版本及将课程纳入员工学习计划的关联。
- 缺少线上/线下交付模式、会议链接字段、出勤扫码/签到码等自助核验，以及自动报名、按组织/岗位/员工群规则拉人、候补名单。
- 缺少多题型题库、考试/测验、问卷模板与答卷、培训官私有备注；现有课后反馈不是问卷系统或内部备注。
- 缺少完成率、签到率、问卷分布、成绩等聚合看板；目前只有原始参与和反馈列表。

## 2. Web 与 iOS 现有体验

**Takeaway**

Web 能管理基础课程场次并由 HR 在结束后人工记出席；iOS 面向学员，能浏览场次、自助报名和提交课后评分。两端都没有课件学习、考试、问卷或培训运营看板。

**Cited Findings**

- Web `Training` 表单一次创建课程、立即发布，再创建场次；课程字段只有名称/说明，场次提供时间、自由文本地点/会议链接、名额。页面本身注明“不包含考试或自动能力评分”。[Training.tsx](/Users/dongxuma/hr-saas-mvp/apps/web/components/Training.tsx:21) [Training.tsx](/Users/dongxuma/hr-saas-mvp/apps/web/components/Training.tsx:31)
- Web 可浏览场次、员工报名、HR 结束/取消场次、结束后逐人记出席/缺席，并查看评分和文字反馈明细；没有图表或分布汇总。[Training.tsx](/Users/dongxuma/hr-saas-mvp/apps/web/components/Training.tsx:39)
- Web `Learning` 支持搜索员工、为单人分配标题/说明/截止日期/预计分钟，查看状态并让本人开始或标记完成；它不选择课程或课件。[Learning.tsx](/Users/dongxuma/hr-saas-mvp/apps/web/components/Learning.tsx:44)
- iOS `TrainingScreen` 仅消费场次列表，提供自助报名和已出席学员课后评分/评论。[TrainingScreen.tsx](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/TrainingScreen.tsx:9)
- iOS `LearningScreen` 展示本人任务及状态、截止日期和预计时长，并允许本人开始/完成；没有内容播放或管理界面。[LearningScreen.tsx](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/LearningScreen.tsx:10)
- 现有测试集中在这些基础链路：`apps/api/test/training.test.mjs` 覆盖报名并发/容量、考勤与反馈授权/状态；`apps/web/test/learning-ui.test.cjs` 和 `apps/web/test/learning-browser.cjs` 覆盖学习任务 UI。

**Inferences**

- 现有移动端定位是学员入口，不是培训官运营端；若要求 iOS 覆盖管理，需要新增权限匹配的管理界面或明确让管理在 Web 完成。
- 页面目前把创建与发布合并，尚不支持完整的草稿编辑、内容审阅和发布前配置流程。

**Gaps**

- Web 缺少课件库、课程编辑/编排、线上会议配置、规则化学员导入、签到核验、问卷/考试构建及运营报表。
- iOS 缺少课件预览/学习进度、线上课程入口、签到、答题/问卷填写和管理员/培训官工作流。
- 当前反馈只按场次显示个人记录，不支持问卷题目统计、学员打卡进度、课程完成率或导出/筛选分析。

## 3. 适配目标场景的产品缺口总结

**Takeaway**

实现用户描述的通用培训模块，需要在现有场次/报名/考勤底座上增加内容、课程编排、学习规则、评估和分析层，并让 Web 管理端与 iOS 学员端共享这些流程。

**Cited Findings**

- 课程/场次域当前由 `TrainingCourse`、`TrainingSession`、`TrainingParticipation`、`TrainingFeedback` 四个模型承载，学习任务另由 `LearningAssignment` 承载。[schema.prisma](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma:1239)
- API 当前只提供手工创建/发布课程、创建场次、自助报名、人工考勤和单次反馈等端点；接口清单可见 OpenAPI 的 `/training/*` 路由。[training.controller.ts](/Users/dongxuma/hr-saas-mvp/apps/api/src/learning/training.controller.ts:13) [openapi.yaml](/Users/dongxuma/hr-saas-mvp/packages/contracts/openapi.yaml:5746)

**Inferences**

- 通用化的核心是把“课件内容—课程结构—发布对象—学习/出勤/答题记录—结果看板”串成同一条可追溯链路，并允许培训官按不同场景组合线上与线下活动。
- 现有权限分层（`training.manage`、`training.attendance_manage`、`training.enroll_self`、`training.feedback_self`）可作为后续区分培训官、员工和管理员的起点，但新能力还需定义细粒度权限与数据范围。

**Gaps**

- 当前没有课程/课件/活动与员工学习计划之间的统一关系，也没有员工打卡或按规则分配记录。
- 当前没有问卷和题库的数据模型、答题结果及评分规则；现有 `TrainingFeedback` 只能表达整体评分与自由文本意见。
- 当前没有培训官备注字段/权限边界，也没有面向 HR 的课程运营仪表盘或按组织、课程、时间维度查看的统计接口。
- 仓库检索未发现覆盖上述新增域的专项测试或迁移；需要在设计模型和 API 后补相应 Web、iOS 与服务端验收覆盖。
