Confirmed: `JobStandardsScreen` is reachable via the "岗位标准" tab in `apps/mobile/app/index.tsx`, so this is a real, routed iOS/Android implementation (Expo), not dead code — the previous review's "no iOS code" claim was wrong, as the user noted.

## 复审结论（静态只读阅读，未运行测试，未读取 `.env`/账号/备份）

**缺陷1（JD废止过滤）：已修复，验证通过**

- `organization-catalog.service.ts:81-89` `jdVersions()` 已改为事务内查询，用 `publishedVersionId` 反查同租户 `JDDraft(state='RETIRED')`，返回 `{...version, state: 'RETIRED'|'PUBLISHED'}`，不修改原始版本记录（历史内容保留）。
- `job-standards-policy.ts:22-24` `publishedJDVersions` 改为依据真实返回字段 `state === 'PUBLISHED'` 过滤，不再依赖后端从不提供的虚构 `retiredAt`。
- `JobStandards.tsx:59` 调用处已正确接入：`jdVersions={publishedJDVersions(jdVersions.data ?? [])}` 传给 `ProfileForm`，下拉框不会再出现 RETIRED 来源的版本。
- `organization-catalog.test.mjs:107-116`（新 API 回归测试）校验：RETIRED/PUBLISHED 状态正确区分、原始 `JDVersion` 对象不被篡改（`!('state' in original[0])`）、历史内容（如 legacy JSON）保留不变、租户隔离条件正确传入。
- `job-standards-policy.test.cjs:24-25`（cjs 单测）mock 数据形状已与真实接口契约一致（直接用 `state` 字段，无虚构 `retiredAt`），不再掩盖问题。

未发现遗留问题：历史内容和绑定（`PositionJDAssignment`/`job-profile.service.ts` 的服务端二次校验）均保留未变。

**iOS/Expo 边界纠正：确认属实，且无新缺陷**

- `apps/mobile/app/index.tsx:21` 的"岗位标准"Tab 确实路由到 `JobStandardsScreen`，是真实可达的移动端实现（Expo React Native），上一轮"无 iOS 代码"的结论是错的。
- `JobStandardsScreen.tsx:19` 对旧版 JSON 型 JD 内容的渲染：`typeof content === 'string' ? content : JSON.stringify(content, null, 2)`，作为 `<Text>` 的子节点渲染。React Native 没有 `dangerouslySetInnerHTML`/DOM 注入通道，字符串/JSON 文本在 `<Text>` 中始终是安全的纯文本渲染，与 Web 端 `JobStandards.tsx:60` 同款降级逻辑一致，**未发现渲染安全问题**。

两处核心缺陷（废止过滤失效、iOS 边界误判）均已确认修复/纠正，无新发现的缺陷。
