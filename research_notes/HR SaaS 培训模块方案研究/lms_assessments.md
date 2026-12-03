# LMS 培训模块产品证据笔记

**研究范围与口径：**截至 2026-12-01，查阅 Docebo、LearnUpon、TalentLMS、Moodle Workplace 官方帮助中心/文档。以下“厂商证据”描述文档直接说明的能力；“产品推论”是对 HR SaaS 的设计建议，不代表厂商原文或所有套餐均包含。厂商帮助中心会随产品版本、套餐和功能开关变化；未找到明确证据处列入缺口。

## 1. 课件库、课程组装与分配

### Takeaway
主流 LMS 将“可复用内容/课件”与“面向学员的课程/学习路径”分层：课件以多种格式入库，课程把课件、测验、调查、作业等编排成学习体验；学习路径再组合课程并施加顺序、必修和分配规则。

### Cited Findings
- LearnUpon 的课程内容可包括文本与图片、Office/PDF 文档、视频/音频/字幕、SCORM、xAPI、课堂/网络研讨会、考试、知识检查、调查、作业和清单；其课程由多个模块构成，模块可复用，且内容更新可能影响引用它的课程。[课程内容类型](https://support.learnupon.com/hc/en-us/articles/360004022717-Course-content-types)；[模块与分段](https://support.learnupon.com/hc/en-us/articles/360002830278-Modules-and-segments)
- LearnUpon Library 可复用模块、题池、SCORM/xAPI 包和资源；文档说明已发布课程添加模块需要发布新版本，而编辑已复用内容会影响正在使用它的课程。题池文本编辑也会即时影响引用该题池的考试；增删题目需要课程新版本并重新连接题池。[Library](https://support.learnupon.com/hc/en-us/articles/360018328278-Library-your-portal-s-reusable-modules)；[题池](https://support.learnupon.com/hc/en-us/articles/360004738118-Exams-create-and-edit-a-question-pool)
- TalentLMS 支持文本、网页内容、视频、音频、文档/PPT/PDF、iFrame、测验、调查、作业、ILT、SCORM、xAPI、cmi5 等课程单元，并可组织为章节；文档标出每门课程最多 1,000 个单元。[课程内容](https://help.talentlms.com/hc/en-us/articles/9651361074460-How-to-add-content-to-a-course-in-TalentLMS)
- Docebo 学习计划可以组合在线课程与 ILT 课程；课程可配置必修/可选、顺序/自由进度，计划完成可依据必修课完成情况或由管理员/讲师手动确认。[创建学习计划](https://help.docebo.com/hc/en-us/articles/360020083980-Creating-and-managing-learning-plans-and-certifications)；[完成学习计划](https://help.docebo.com/hc/en-us/articles/39464375406738-Completing-learning-plans)
- Docebo 目录支持学员自助报名、锁定/管理员分配、或管理员审批等策略；目录展示内容类型等信息。学习计划与其中课程的报名/审批行为存在特殊规则，不能假设课程级审核策略自动覆盖计划级报名。[目录自助报名](https://help.docebo.com/hc/en-us/articles/12454488646418-Self-enrolling-in-courses-learning-plans-and-certifications-from-catalogs)
- Moodle Workplace 提供 Programs（学习路径/项目）、Certifications、Dynamic rules（动态规则）和 Report builder；动态规则可自动分配学习/认证并发送消息，报告可按可用数据集构建。[Workplace 文档](https://docs.moodle.org/503/en/Workplace)
- Moodle Workplace 是 Moodle Workplace 产品线；官方文档说明通过 Moodle Certified Partners / 服务提供方获得，而非普通 Moodle LMS 自助开通的同一交付模式。[Workplace 文档](https://docs.moodle.org/503/en/Workplace)

### Inferences
- 建议采用四层模型：**课件资产库 → 课程编辑器 → 学习路径/培养计划 → 发布批次/受众分配**。资产类型至少覆盖文档、图片、音视频、网页/链接、SCORM/xAPI、直播/线下活动、测验、问卷、作业；记录业务分类（如通用能力、领导力、岗位/合规）、标签、版本、语言、可见范围和所有者。
- 已发布课程应引用不可变的内容/题目版本快照；修改素材或题目后由管理员显式创建新版本并选择是否影响进行中的学员。这样能避免 LearnUpon 文档所示“可复用内容编辑影响多个引用课程”的风险。
- 分配规则建议支持组织/部门/岗位/职级/地点/入职日期/标签等受众条件、自助报名、审批、名额上限、候补、截止日期、必修/可选、先修条件、重复周期与管理员指定。此处是产品建议；厂商公开材料没有证明上述所有维度都由每家产品同时支持。

### Gaps
- 厂商文档没有提供足够统一、可比的完整套餐价格或各项能力在各套餐的覆盖矩阵；本笔记不据此推断价格或默认可用性。
- 对“员工数据字段如何参与动态分配”“规则冲突优先级”和“组织架构变更后如何重新计算受众”，公开文档证据不足，需后续以实际产品配置/演示验证。

## 2. 线上/线下授课、签到与移动学习

### Takeaway
ILT 不只是一个课程内容类型：成熟做法会拆成课程、开班/场次、具体活动事件、讲师、地点/会议链接、名额和逐场出勤；线上与线下都应有人工补录路径。移动端需按内容类型标注能力差异，不能把“有 App”理解为所有课件都可离线或完整运行。

### Cited Findings
- Docebo ILT 支持多日、多场次/事件、线上、现场或混合形式；学员页面可呈现日程、地点/会议链接和材料。一次报名某场次会包含其关联事件；完成可依据讲师/管理员标记、出勤或测试。[参加 ILT](https://help.docebo.com/hc/en-us/articles/11393414619666-Attending-Instructor-Led-Training-ILT-courses)；[创建和管理 ILT 场次](https://help.docebo.com/hc/en-us/articles/360020124099-Creating-and-managing-ILT-sessions)
- Docebo 出勤按场次事件记录，支持 Present/Absent/Not set、逐事件记录及编辑实际参加时长、批量标记；可按出勤状态决定场次完成。[跟踪 ILT 出勤](https://help.docebo.com/hc/en-us/articles/30807761562258-Tracking-attendance-for-an-ILT-session)
- LearnUpon Live Learning 支持线下地点、多日活动、时区、讲师/主讲师，以及 Zoom/Teams 或会议链接；可用 QR 码让已报名学员签到，并配置有效时间窗，部分配置可用 OTP。官方文档还说明某些第三方手动添加的会议提供方不会自动同步出勤。[创建 Live Learning 场次](https://support.learnupon.com/hc/en-us/articles/4411340805521-Live-Learning-create-and-edit-sessions)
- LearnUpon 支持对场次人工记录线下出勤、线上手动或自动记录；Zoom/Teams 可提供出勤数据，但 Teams 来宾可能不会被标为已出席，且需满足 Teams 账号等条件。[记录场次出勤](https://support.learnupon.com/hc/en-us/articles/4411732367633-Live-Learning-record-attendance-for-sessions)
- LearnUpon 移动 App 支持学员学习课程、完成 SCORM/文档/视频等内容和内置评估/反馈调查，进度与线上门户同步；资源不能下载。官方也列出管理员可在 App 管理用户、发布课程、跟踪进度和查看报告的能力。[LearnUpon 移动 App](https://support.learnupon.com/hc/en-us/articles/21852060450973-Mobile-LearnUpon-s-app-for-iOS-and-Android)
- TalentLMS 移动端支持部分内容离线，例如文本/HTML、PDF、视频、音频、图片及部分 Office 内容；文档指出部分内容类型仅在线可用，xAPI/cmi5 不受其移动 App 支持。[移动端内容支持](https://help.talentlms.com/hc/en-us/articles/9651766450716-Which-content-types-are-supported-by-the-TalentLMS-mobile-app)
- Docebo Go.Learn 帮助文档列出移动端限制，包括部分测试/多媒体能力差异；具体表现取决于内容和测试配置。[Go.Learn 信息与限制](https://help.docebo.com/hc/en-us/articles/360020124279-Go-Learn-app-info-and-limitations)

### Inferences
- 场次数据建议区分 `course`、`session/cohort`、`event`、`instructor`、`venue/meeting` 和 `enrollment`。签到记录应保存每个事件的状态、实际时长、操作人、时间戳和补录原因；允许 QR/签到码与讲师点名并存，缺乏集成时可人工补录。
- 发布前做“移动兼容性检查”：课件格式、离线可用性、交互/测验支持、字幕/附件可用性分别显示；学员下载或离线完成后需明确同步状态。
- 线上会议集成应把“会议平台报告到的出勤”与“HR SaaS 最终确认出勤”分开保存，并保留人工纠错审计记录，因为官方资料显示第三方会议工具存在账号/来宾与手动链接限制。

### Gaps
- 各厂商不同平台/套餐中，自动签到、QR、OTP、会议出勤同步的可用范围会变动；本次官方材料不足以做一张可靠的跨厂商套餐对照表。
- 公开资料未充分覆盖弱网断网签到、重复扫描防护、代签识别和离线回传冲突处理；应作为产品安全与现场流程的专项需求验证。

## 3. 题库、考试、问卷、讲师反馈与数据看板

### Takeaway
学习评估通常包含彼此独立的考试/题库、过程知识检查、课程问卷、作业反馈和课程评价；结果看板要连接课程、学员、场次、尝试次数、分数、出勤和问卷回答，同时注意报告权限与数据匿名性。

### Cited Findings
- Docebo 测试支持单选、多选、扩展文本、填空、句中选择、文本输入、关联/配对、文件上传等题型；题目可放入分类/题库，部分主观题需要讲师人工评分。[测试与试题](https://help.docebo.com/hc/en-us/articles/360020084440-Creating-tests-and-managing-test-questions)
- Docebo 课程调查可作为课程材料，问题可设必答并组织页面/分节；其问卷文档列出线性量表、文本、多选/复选等题型。[课程调查](https://help.docebo.com/hc/en-us/articles/360020128919-Creating-and-managing-course-surveys)；[问卷题型](https://help.docebo.com/hc/en-us/articles/19717896923922-Question-types)
- LearnUpon 考试支持题池复用、题目标签、分值/反馈与多种题型；知识检查可采用考试题型但不影响课程结果。调查可使用可复用问题池，并设为必答或选答；调查与课程评分/评价是不同功能。[题型概览](https://support.learnupon.com/hc/en-us/articles/360004738098-Exams-question-types-overview)；[创建调查](https://support.learnupon.com/hc/en-us/articles/360004739418-Surveys-create-a-survey)；[课程内容类型](https://support.learnupon.com/hc/en-us/articles/360004022717-Course-content-types)
- TalentLMS 测验题型包括选择题、填空、排序、配对、自由文本等，并支持随机题库、GIFT/AIKEN 导入、反馈和标签；调查支持选择题、自由文本、Likert 等。[测验题型](https://help.talentlms.com/hc/en-us/articles/9652288801820-What-are-the-available-test-question-types-in-TalentLMS)；[调查](https://help.talentlms.com/hc/en-us/articles/9652304284956-How-to-work-with-surveys-in-TalentLMS)
- TalentLMS 对 SCORM 提供完成、尝试、分数、学习时长、交互等专门报告；xAPI/cmi5 报告依赖收到的 statements 与课件配置。[xAPI/cmi5 完成与报告](https://help.talentlms.com/hc/en-us/articles/29993214574108-Completion-and-reporting-issues-with-xAPI-Cmi5-and-how-to-resolve-them-in-TalentLMS)
- LearnUpon 报告可覆盖学习路径和 Live Learning，并按组、时间、场次、出勤等筛选；部分报告并非所有经理角色都可查看。[高级报告类型与筛选](https://support.learnupon.com/hc/en-us/articles/13657510482973-Reports-advanced-report-types-and-filters-reference)
- LearnUpon 作业允许学员提交文本或文件，由讲师审阅、反馈或退回；文档列出的单次最多文件数为 5，且课程级截止日期规则适用。[作业](https://support.learnupon.com/hc/en-us/articles/360008056818-Assignments-create-an-assignment-for-a-course)
- Docebo ILT 课程报告可跟踪学员进度、统计、材料和作业；学习计划也可设置必修课程与完成规则。[ILT 课程管理](https://help.docebo.com/hc/en-us/articles/360020079740-Creating-and-managing-ILT-courses)；[完成学习计划](https://help.docebo.com/hc/en-us/articles/39464375406738-Completing-learning-plans)

### Inferences
- 题库建议实现题目版本、题型配置、答案/评分规则、难度/能力标签、随机抽题、题目解析、尝试限制、及格线、限时、人工阅卷与成绩复核；考试、低风险知识检查和培训反馈问卷应是不同对象，以免把“不计成绩”的活动错误算入课程通过率。
- 问卷应支持匿名/实名、必答/选答、单选/多选/量表/文本、课前/课后/定时触发和版本管理。对组织规模较小的切片，默认不展示可识别个人的明细，避免“匿名问卷”通过筛选重新识别。
- 讲师后台备注可分为仅培训团队可见的学员辅导记录、对学员可见的作业反馈、以及合规审计事件；每种备注都应有权限、作者、时间和修改历史。厂商公开材料能证明讲师反馈/作业评语存在，但没有充分证据说明各产品均有专门的“内部讲师备注”对象。
- 看板建议按计划/课程/场次/部门/讲师呈现报名、开始、完成、逾期、通过率、平均分、时长、逐场出勤、问卷回答率与满意度，并支持筛选、导出和明细权限；SCORM/xAPI 数据应显示来源与缺失状态，避免把追踪包未上报误读为学员未学习。

### Gaps
- 各厂商题型名称相近但评分逻辑、随机化层级、题池变更对历史尝试的影响并不完全相同；本次资料不足以构建逐项标准化矩阵。
- 未确认 Docebo、LearnUpon、TalentLMS、Moodle Workplace 都提供独立、私密且可审计的讲师“后台备注”实体；需要供应商演示或产品级验证。
- 不同角色能否查看个人答卷、问卷匿名阈值、报表导出字段和跨租户隔离属于关键权限要求，但公开帮助文档未形成足够完整的统一证据，应在原型和验收中单独验证。
