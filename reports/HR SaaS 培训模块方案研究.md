# 把 HR 培训做成可组合学习平台

对这套 HR SaaS，建议把培训能力从“课程场次＋人工出席”扩展成一条可追溯的学习链：**课件资产库 → 可复用课程版本 → 学习路径与受众规则 → 线上/线下场次 → 学习、出勤与评估记录 → 权限化看板**。Workday、SAP SuccessFactors、Docebo、LearnUpon 和 TalentLMS 的官方资料都体现了内容、课程、学习路径、开班和评估分层的做法；具体套餐和细节则因厂商与租户配置而异。当前仓库已有课程场次、报名、人工考勤、课后反馈和个人学习任务，可作为底座；课件库、课程编排、自动拉人、题库、调查问卷、讲师备注和分析看板仍需要新建。建议先交付可运行的核心学习闭环，再逐步加入复杂内容标准、会议平台同步和高级规则，避免把“适配所有场景”误解成首版一次做完所有功能。

## 主流产品把内容、课程和开班分成不同对象

厂商资料的共同点是**课件不是课程、课程不是场次、课程也不等于学习路径**。SAP SuccessFactors 区分在线/讲师授课学习项目、课程班级、课程表和项目；Workday 则描述独立课程、课程中的课、定期场次和组合课程的项目。Docebo、LearnUpon 和 TalentLMS 也把可复用内容、课程/章节、学习路径、考试或调查分开管理。这个对象边界支持素材复用，也让已完成的学习记录能够指向当时实际学习的内容版本。([SAP SuccessFactors Learning](https://help.sap.com/docs/successfactors-learning), [Workday Learning Components](https://doc.workday.com/workday-education/en-us/course-manuals/learning-for-administrators/workday-learning-components.html), [Docebo Learning Plans](https://help.docebo.com/hc/en-us/articles/360020083980-Creating-and-managing-learning-plans-and-certifications), [LearnUpon Library](https://support.learnupon.com/hc/en-us/articles/360018328278-Library-your-portal-s-reusable-modules))

课程内容覆盖文档、图片、演示文稿、音视频、网页链接、SCORM/xAPI 等包，也可以把直播、线下课堂、知识检查、作业和调查作为课程中的活动。Workday 官方内容指南列出文档、链接、图片、演示、视频和网络研讨会；LearnUpon 和 TalentLMS 帮助中心还列出 SCORM/xAPI、考试、调查和作业等内容类型。它们各自对复用内容的修改和课程版本有不同规则；LearnUpon 说明更改已被课程引用的模块可能影响使用中的课程。因此建议已发布课程固定到**不可变的课程版本**，编辑时产生新版本，并由管理员决定新旧学员如何迁移。([Workday Learning Content Setup](https://doc.workday.com/admin-guide/en-us/human-capital-management/learning/learning-content/jva1595513334036.html), [LearnUpon Course Content Types](https://support.learnupon.com/hc/en-us/articles/360004022717-Course-content-types), [TalentLMS Course Content](https://help.talentlms.com/hc/en-us/articles/9651361074460-How-to-add-content-to-a-course-in-TalentLMS))

分配路径通常包括自助报名、管理员/经理报名、批量活动和基于员工属性的动态规则。SAP Assignment Profiles 可按用户属性分配学习项目；Workday campaigns 可以面向保存的受众分配必修学习，并设置截止日期、提醒和学习顺序；Docebo 的目录可配置自助报名、管理员分配或审批。培训场次则需要课程时间、地点或会议链接、讲师、名额、报名名单和出勤，部分产品可通过 Zoom/Teams 等集成同步线上出勤，也保留人工记录路径。([SAP Assignment Profiles](https://help.sap.com/docs/successfactors-learning/learning-management-settings-configuration-guide-a95c79970d9545b2a8d483f6f27965fa/assignment-profiles), [Workday Learning Campaigns](https://doc.workday.com/admin-guide/en-us/human-capital-management/learning/learning-content/key1633536614518.html), [Docebo Catalog Enrollment](https://help.docebo.com/hc/en-us/articles/12454488646418-Self-enrolling-in-courses-learning-plans-and-certifications-from-catalogs), [LearnUpon Attendance](https://support.learnupon.com/hc/en-us/articles/4411732367633-Live-Learning-record-attendance-for-sessions))

## 仓库已有报名与考勤，缺少完整学习运营链

当前 Prisma 模型 LearningAssignment 只保存员工、标题、说明、截止日、预计时长和状态；它没有课程或课件关联。TrainingCourse 只有标题、说明和状态，TrainingSession 只有时间、自由文本地点/容量，TrainingParticipation 保存报名/出席状态，TrainingFeedback 保存一条 1–5 分反馈和评论。([schema.prisma: LearningAssignment](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma#L1239), [schema.prisma: TrainingCourse](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma#L1259), [schema.prisma: TrainingSession](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma#L1276), [schema.prisma: TrainingParticipation and TrainingFeedback](/Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma#L1299))

Web 目前能创建并发布课程场次、查看报名名单、手工登记出席/缺席及阅读反馈；iOS 能浏览场次、自助报名、查看本人状态并提交课后评分。学习计划界面可给单个员工分配标题、说明、截止日和预计时长，学员可点“开始学习”或“标记完成”，但尚未连接课程内容。现有 Web 页面也明确说明不含考试或自动能力评分。([Web Training](/Users/dongxuma/hr-saas-mvp/apps/web/components/Training.tsx), [Web Learning](/Users/dongxuma/hr-saas-mvp/apps/web/components/Learning.tsx), [iOS TrainingScreen](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/TrainingScreen.tsx), [iOS LearningScreen](/Users/dongxuma/hr-saas-mvp/apps/mobile/components/LearningScreen.tsx))

所以最主要的扩展不是再加一个“培训列表”，而是把现有场次接入课程和学习路径。仓库目前没有课件资产/版本、课程章节、规则报名、问卷与答卷、题库与考试、讲师内部备注、签到码或结果看板模型/API。通用能力、领导力提升、岗位必修和合规课程应作为可维护的分类/标签和学习目标，避免把这些场景写成代码枚举。

## 推荐的数据和两端体验覆盖完整闭环

建议新增六类对象：**课件资产**（文件或外链、类型、分类/标签、语言、所有者、可见范围、版本）、**课程及课程版本**（章节、课件和学习活动顺序）、**学习路径/培养计划**（多门课、先修/顺序/必修规则）、**发布批次与分配规则**（受众、分配原因、截止日、审批/自助选项）、**课程场次与事件**（线上/线下/混合、讲师、地点/会议、每个日期或时段），以及**评估对象**（题库/考试、知识检查、问卷、作业）。已发布课程、题目和素材应有版本快照，后续编辑不应改写历史成绩或完成证明。

首版以**文档与文件预览**作为课件主要体验，支持 PDF、图片和常见 Office 文档上传，在 Web 与 iOS 内预览，并展示文件类型、下载权限与兼容状态。**视频首版仅使用外部链接，不支持视频文件直传、托管或站内流媒体播放**；iOS 学员从课程中打开视频链接。直接托管视频可作为后续可选扩展，再评估对象存储、转码、带宽和离线播放。SCORM/xAPI/cmi5 和离线跟踪也放在后续兼容阶段，首版先把基础文件与链接的学习进度做可靠。

Web 管理端应承载课件库、课程编辑器、版本发布、受众规则、场次与讲师管理、名单/候补、逐场签到、测验问卷配置和运营报表。iOS 学员端应提供我的学习路径、课程目录、文档/视频/链接学习、进度与断点、线上课堂入口、线下扫码签到、考试/问卷/作业填写、通知与学习记录；若培训官需要用手机点名，可另开基于角色权限的轻量讲师签到视图。厂商资料显示移动内容的离线和交互能力按格式不同，TalentLMS 明确列出部分内容仅在线可用，Docebo 也记录移动限制，因此应用应在发布前检查格式兼容性并明确标注离线能力。([TalentLMS Mobile Content Types](https://help.talentlms.com/hc/en-us/articles/9651766450716-Which-content-types-are-supported-by-the-TalentLMS-mobile-app), [Docebo Go.Learn Limitations](https://help.docebo.com/hc/en-us/articles/360020124279-Go-Learn-app-info-and-limitations))

问卷与考试要分别建模。考试/知识检查需要题库、题型、答案、分值、随机抽题、尝试次数和及格线；问卷应支持单选、多选、量表和开放题，并可配置匿名、必填及触发时机。SAP 将满意度、掌握度和课后应用调查分成不同评价类型；Workday 也说明调查用于收集体验反馈，不负责计分或满足评分要求。讲师内部备注应与学员可见的作业评语分开，分别授权和留痕。看板首版建议汇总分配/开始/完成/逾期、场次报名/出席、考试通过与分布、问卷响应与答案分布，并按租户、组织、课程和时间范围过滤；匿名调查要避免通过小样本筛选重新识别个人。([SAP Survey Types](https://help.sap.com/docs/successfactors-learning/learning-evaluations-settings-configuration-guide/survey-types?locale=en-US), [Workday Survey Behavior](https://doc.workday.com/workday-education/en-us/course-manuals/learning-for-administrators/maintain-learning-content-and-course-offerings.html?toc=5), [Docebo Question Types](https://help.docebo.com/hc/en-us/articles/360020084440-Creating-tests-and-managing-test-questions))

## 分期交付比一次覆盖“所有场景”更稳

| 阶段 | Web 管理端 | iOS 学员端 | 后台与验收重点 |
|---|---|---|---|
| 1. 学习闭环 | 文档/文件课件库与预览、分类标签、视频外链、课程/章节编辑、草稿与发布版本、手动/规则批次分配、线上/线下场次、签到名单与基础统计 | 我的计划、课程和文档预览、通过外链观看视频、学习进度、报名、签到、基础反馈 | 租户与组织隔离、课程版本快照、受众规则可解释、出勤留痕、文件预览兼容性、Web/iOS 端到端闭环 |
| 2. 评估运营 | 题库、考试、问卷模板、讲师内部备注、课程/组织看板和导出 | 在线答题、问卷、作业提交、通知提醒 | 考试成绩与调查回答分离、匿名保护、权限化明细/导出、成绩复核 |
| 3. 企业级兼容 | 学习路径/认证周期、SCORM/xAPI/cmi5、Zoom/Teams 同步、审批与动态受众更新 | 离线能力、媒体断点续学、会议信息/同步签到 | 外部追踪状态、重试与回传冲突、集成失败可诊断、容量和审计 |

**阶段 1 是可验收的首个目标**：HR 建一个分类课件库、组合线上/线下课程、发布给特定员工群；员工从 iOS 打开任务、学习、签到或报名；培训官在 Web 看到完成与出席结果。阶段 2 再引入问卷、考试和学员反馈闭环；阶段 3 面向不同客户的培训成熟度加入企业内容标准和会议平台。SAP 与 Workday 文档都显示课程规则、会议出勤和学习活动能有大量细节配置；多租户 HR SaaS 应先保证规则、版本、权限和记录正确，再逐步增加集成范围。厂商公开资料无法证明每项能力在每个套餐都可用，也没有找到统一的匿名阈值、内部讲师备注或完整套餐矩阵；这些需要在产品验收时逐项决定和验证。

## Conclusion

最适合这套项目的定位是**以 HR 组织数据驱动分配、以课程版本和场次承载交付、以 iOS 完成学习、以 Web 管理运营的轻量企业 LMS**。首要设计决策是固定学习记录对应的课程/课件版本，并将受众规则、出勤、考试和问卷分别记录，这些基础会决定后续统计是否可信。首版课件以 Web/iOS 文档预览为主，视频通过外链播放；平台内视频托管与流媒体作为后续可选扩展，不纳入第一阶段验收。
