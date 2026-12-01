# PT-BR 与中文本地化实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 HR SaaS 的全部 Web/移动端界面默认以巴西葡萄牙语显示，并允许每位用户切换简体中文；本地化系统通知、日期/数字格式和常见服务端错误。

**Architecture:** 建立无 UI 依赖的共享本地化包，导出 `pt-BR`/`zh-CN` 词典、参数插值和格式化函数；API 为 User 保存可空界面语言偏好（空值表示租户默认 `pt-BR`）；Web 与 Expo 分别提供语言上下文及选择器。用户自由输入的业务内容保持原文，不做机器翻译。

**Tech Stack:** TypeScript、Prisma/PostgreSQL、Next.js App Router、React Native/Expo、Node 内置测试、`Intl`。

---

## 文件职责

- 创建 `packages/i18n/package.json`、`packages/i18n/tsconfig.json`、`packages/i18n/src/index.ts`、`packages/i18n/src/catalogs.ts`：共享语言类型、文案词典、插值和日期/数字格式化。
- 修改 `packages/database/prisma/schema.prisma`，新增 nullable `User.uiLocale`；新增增量迁移。
- 修改 `apps/api/src/auth/current-user.controller.ts`、新增 `user-preferences.controller.ts`/`user-preferences.service.ts` 并注册到 `auth.module.ts`：返回偏好并提供仅本人可用的偏好更新接口。
- 创建 `apps/api/src/auth/user-preferences.dto.ts`、`apps/api/src/auth/user-preferences.service.ts`、`apps/api/test/user-preferences.test.mjs`。
- 修改 `packages/contracts/src/index.ts`、`packages/contracts/openapi.yaml`：共享 locale 类型与 API 契约。
- 修改 Web 的 `apps/web/components/layout/AppProviders.tsx`、`WorkspaceSession.tsx`、`AdminLayout.tsx`、`WorkspaceLogin.tsx`、`apps/web/app/layout.tsx`，创建 `apps/web/components/i18n/LocaleProvider.tsx` 和测试。
- 修改 Expo 的 `apps/mobile/app/_layout.tsx`、`apps/mobile/src/session.tsx`、首页与账户入口，创建 `apps/mobile/src/i18n.tsx` 和测试。
- 将 Web 全部业务组件与移动端 `apps/mobile/components/` 中的用户界面文案迁入共享词典；用户填写的业务字段值、用户创建的名称/说明和导入文件字段名不翻译。
- 修改通知创建入口与 `apps/api/src/notifications/notifications.service.ts`：系统通知按收件人语言生成标题/固定正文；旧通知正文不回写；移除通知中的自由文本原因和敏感业务详情。
- 创建 `apps/web/test/i18n-source-coverage.test.mjs` 和 `apps/web/test/mobile-i18n-source-coverage.test.mjs`，扫描 Web/Expo 生产 UI 源码中未包裹的硬编码中文/葡语文案（仓库没有单独的移动端测试脚手架）。

## Task 1：共享词典与格式化核心

**Files:**
- Create: `packages/i18n/package.json`
- Create: `packages/i18n/tsconfig.json`
- Create: `packages/i18n/src/catalogs.ts`
- Create: `packages/i18n/src/index.ts`
- Test: `packages/i18n/test/i18n.test.mjs`

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { t, formatDate, formatNumber } from '../dist/index.js';

test('uses the selected catalog and interpolates named values', () => {
  assert.equal(t('pt-BR', 'nav.attendance'), 'Ponto e férias');
  assert.equal(t('zh-CN', 'nav.attendance'), '考勤与假期');
  assert.equal(t('pt-BR', 'leave.employee', { name: 'Ana' }), 'Pessoa: Ana');
});

test('falls back to Brazilian Portuguese for a missing key', () => {
  assert.equal(t('zh-CN', 'missing.key'), 'missing.key');
});

test('formats dates and numbers with the selected locale', () => {
  const date = new Date('2026-11-29T12:00:00.000Z');
  assert.notEqual(formatDate('pt-BR', date), formatDate('zh-CN', date));
  assert.notEqual(formatNumber('pt-BR', 1234.5), formatNumber('zh-CN', 1234.5));
});
```

- [ ] **Step 2: 确认测试因共享包缺失而失败**

Run: `node --test packages/i18n/test/i18n.test.mjs`

Expected: FAIL，找不到 `packages/i18n/dist/index.js`。

- [ ] **Step 3: 实现最小共享包**

`t(locale, key, values)` 从 locale catalog 查找 key，对 `{name}` 插值；缺失 locale/key 回退 `pt-BR`，若仍缺失则返回 key。`formatDate` 与 `formatNumber` 使用 `Intl`，不得写死 `zh-CN`。

- [ ] **Step 4: 生成共享包并验证**

Run: `pnpm --filter @northstar/i18n build && node --test packages/i18n/test/i18n.test.mjs`

Expected: 三项测试通过。

## Task 2：持久化个人语言偏好

**Files:**
- Modify: `packages/database/prisma/schema.prisma`
- Create: `packages/database/prisma/migrations/20261129010000_user_ui_locale/migration.sql`
- Modify: `apps/api/src/auth/current-user.controller.ts`
- Create: `apps/api/src/auth/user-preferences.controller.ts`
- Modify: `apps/api/src/auth/auth.module.ts`
- Create: `apps/api/src/auth/user-preferences.dto.ts`
- Create: `apps/api/src/auth/user-preferences.service.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify: `packages/contracts/openapi.yaml`
- Test: `apps/api/test/user-preferences.test.mjs`

- [ ] **Step 1: 写失败测试**

验证：`GET /me` 返回 `uiLocale`；`PUT /me/preferences` 只接受 `pt-BR` 或 `zh-CN`；只更新当前 actor 所属租户和用户；租户默认未设置时返回 `null`；非法 locale 返回 400。

- [ ] **Step 2: 确认测试失败**

Run: `HR_API_BUILD=/Users/dongxuma/hr-saas-mvp/apps/api/dist node --test apps/api/test/user-preferences.test.mjs`

Expected: FAIL，偏好接口/字段尚不存在。

- [ ] **Step 3: 新增可空 enum 偏好字段和接口**

Prisma enum 使用 `PT_BR`、`ZH_CN`，API 映射为 `pt-BR`、`zh-CN`。空值代表租户默认；用户只能更新自身偏好。更新使用事务并写入审计摘要，不写入访问令牌或密码字段。

- [ ] **Step 4: 生成 Prisma Client、迁移并验证**

Run: `pnpm --filter @northstar/database exec prisma validate && pnpm --filter @northstar/database db:generate && pnpm --filter @northstar/database build && pnpm --filter @northstar/contracts build && pnpm --filter @northstar/api build`

Expected: schema、共享契约和 API 编译通过。

- [ ] **Step 5: 跑偏好 API 测试**

Run: `HR_API_BUILD=/Users/dongxuma/hr-saas-mvp/apps/api/dist node --test apps/api/test/user-preferences.test.mjs`

Expected: locale 白名单、用户自更新和默认回退通过。

## Task 3：Web 语言上下文和设置入口

**Files:**
- Create: `apps/web/components/i18n/LocaleProvider.tsx`
- Modify: `apps/web/components/layout/AppProviders.tsx`
- Modify: `apps/web/components/layout/WorkspaceSession.tsx`
- Modify: `apps/web/components/layout/AdminLayout.tsx`
- Modify: `apps/web/components/WorkspaceLogin.tsx`
- Modify: `apps/web/app/layout.tsx`
- Test: `apps/web/test/locale-provider.test.cjs`

- [ ] **Step 1: 写失败测试**

验证 provider 初始默认 `pt-BR`，登录后加载服务端偏好，选择语言后先更新界面再持久化；保存失败时显示本地化错误且恢复服务端值。验证 Ant Design locale、Day.js locale 和 `<html lang>` 与当前 locale 同步。

- [ ] **Step 2: 确认测试失败**

Run: `HR_WEB_TOOLS=apps/web node --test apps/web/test/locale-provider.test.cjs`

Expected: FAIL，语言上下文和选择器尚不存在。

- [ ] **Step 3: 实现 locale context 和切换器**

将 `LocaleProvider` 放在 `ConfigProvider` 上层；初始语言为 `pt-BR`。已登录账号读取 `/me` 偏好；用户切换时调用 `/me/preferences`。退出登录后恢复租户默认语言。Web 根 `<html>` 初值为 `pt-BR`，客户端切换后更新 `lang`。

- [ ] **Step 4: 验证 provider**

Run: `HR_WEB_TOOLS=apps/web node --test apps/web/test/locale-provider.test.cjs`

Expected: 所有状态同步、持久化失败恢复和格式化 locale 检查通过。

## Task 4：Web 全模块文案与本地格式

**Files:**
- Modify: `apps/web/components/` 下所有实际面向用户的组件，包括账户、审批、考勤、证明、招聘、薪酬、员工、组织、服务、培训、绩效、人才、风险、审计、通知和登录界面。
- Create: `apps/web/test/i18n-source-coverage.test.mjs`

- [ ] **Step 1: 写失败覆盖测试**

扫描 `apps/web/app/` 和 `apps/web/components/` 的生产 TSX，报告所有未包在 `t(...)` 中的 CJK UI 文本、固定 `zh-CN` 格式调用和未本地化的 aria/placeholder/empty/error 文案；排除 `packages/i18n` 词典、测试、构建产物和明确标注为用户内容的字段值。

- [ ] **Step 2: 确认扫描能指出现有硬编码内容**

Run: `HR_WEB_TOOLS=apps/web node --test apps/web/test/i18n-source-coverage.test.mjs`

Expected: FAIL，并列出当前页面硬编码中文和 `zh-CN` 日期调用。

- [ ] **Step 3: 分业务域替换 UI 文案和格式化**

按导航组迁移 UI 字符串：通用布局/登录、组织与 HC、人员与招聘、审批/考勤、薪酬/证明、服务/学习/培训、绩效/人才/风险、通知/审计。每个页面的 label、状态名、校验文案、空/加载/错误状态、表格标题、下载提示和无障碍文本都通过共享词典。业务用户输入内容保持原文。

- [ ] **Step 4: 补齐 PT-BR 与中文词条**

Run: `pnpm --filter @northstar/i18n build && HR_WEB_TOOLS=apps/web node --test apps/web/test/i18n-source-coverage.test.mjs`

Expected: 所有迁移页面均通过词条覆盖检查；无硬编码 `zh-CN` 日期格式。

## Task 5：Expo 语言上下文和个人偏好

**Files:**
- Create: `apps/mobile/src/i18n.tsx`
- Modify: `apps/mobile/src/session.tsx`
- Modify: `apps/mobile/app/_layout.tsx`
- Modify: `apps/mobile/app/index.tsx`
- Create: `apps/web/test/mobile-locale-provider.test.cjs`

- [ ] **Step 1: 写失败测试**

验证登录后读取 `UserContext.user.uiLocale`、切换后调用偏好接口、退出后清空账号状态；设备 locale 不覆盖用户已保存偏好。初始 locale 使用租户默认 `pt-BR`。

- [ ] **Step 2: 确认测试失败**

Run: `HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/mobile-locale-provider.test.cjs`

Expected: FAIL，移动端 locale provider 尚不存在。

- [ ] **Step 3: 实现移动端 provider 和首页语言选择**

共享词典通过 `@northstar/i18n`；页面使用 `useLocale()` 获取 `t`/`formatDate`/`formatNumber`。用户选择后持久化至 API，登录界面默认 PT-BR。

- [ ] **Step 4: 验证移动端 provider**

Run: `HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/mobile-locale-provider.test.cjs`

Expected: locale 初始化、偏好更新和 session 清理通过。

## Task 6：移动端全模块文案与本地格式

**Files:**
- Modify: `apps/mobile/components/` 下所有面向员工/管理员的生产界面。
- Create: `apps/web/test/mobile-i18n-source-coverage.test.mjs`

- [ ] **Step 1: 写失败覆盖测试**

扫描 `apps/mobile/app/` 和 `apps/mobile/components/` 生产 TSX 中的硬编码 CJK UI 文案及固定 `zh-CN` 日期/数字格式调用；排除测试、构建输出、用户创建的数据和共享词典。

- [ ] **Step 2: 确认扫描失败**

Run: `HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/mobile-i18n-source-coverage.test.mjs`

Expected: FAIL 并报告现有移动端中文文案与 locale 格式调用。

- [ ] **Step 3: 迁移所有移动端页面**

依次迁移首页、个人资料/授权/任职、考勤/审批、薪酬/证明、员工服务/通知、招聘/组织/HC、学习/培训、绩效/人才/风险。保留员工和管理员输入的姓名、原因、课程标题等原文。

- [ ] **Step 4: 验证覆盖率**

Run: `pnpm --filter @northstar/i18n build && HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/mobile-i18n-source-coverage.test.mjs`

Expected: 扫描通过，无生产 UI 硬编码中文或固定简体中文日期格式。

## Task 7：通知与统一错误展示

**Files:**
- Modify: `apps/api/src/notifications/notifications.service.ts`
- Modify: 所有直接创建 `Notification` 的服务：`apps/api/src/workflows/workflow.service.ts`、`attendance`、`payroll`、`people`、`people-risk`、`services`、`learning`。
- Modify: `apps/web/components/workspace-api.ts`
- Modify: `apps/mobile/src/api.ts`
- Test: `apps/api/test/notification-locale.test.mjs`
- Test: `apps/web/test/localized-api-errors.test.cjs`
- Test: `apps/web/test/mobile-localized-api-errors.test.cjs`

- [ ] **Step 1: 写失败通知测试**

验证 pt-BR 和 zh-CN 收件人得到本地化的系统通知标题/固定正文；用户输入内容不会自动翻译或插入敏感通知；历史通知正文保持原值。

- [ ] **Step 2: 确认通知测试失败**

Run: `HR_API_BUILD=/Users/dongxuma/hr-saas-mvp/apps/api/dist node --test apps/api/test/notification-locale.test.mjs`

Expected: FAIL，现有通知没有语言模板选择。

- [ ] **Step 3: 中央化安全通知模板**

用事件类型、业务类型和有限白名单参数构造通知；创建时读取收件人 locale 后生成标题/正文快照。删除以自由文本原因、员工举报内容或其他敏感细节作为通知正文的写法。既有通知行不迁移、不更新。

- [ ] **Step 4: 写失败客户端错误测试并实现映射**

对 `401`、`403`、`404`、`409`、`422`、`5xx` 及字段校验错误返回稳定的用户可读翻译；保留 request ID 以便排查，不向员工直接展示服务端英文异常或 SQL/Prisma 细节。

Run: `HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/localized-api-errors.test.cjs apps/web/test/mobile-localized-api-errors.test.cjs`

Expected: 两端测试显示 locale 对应的错误文案，诊断 ID 仍可见。

## Task 8：全量验证与构建

- [ ] **Step 1: 跑共享包/API/Web/移动端定向测试**

Run: `pnpm --filter @northstar/i18n build && HR_API_BUILD=/Users/dongxuma/hr-saas-mvp/apps/api/dist node --test apps/api/test/user-preferences.test.mjs apps/api/test/notification-locale.test.mjs && HR_WEB_TOOLS=/Users/dongxuma/hr-saas-mvp/apps/web node --test apps/web/test/*.test.mjs apps/web/test/*.test.cjs`

Expected: 所有定位测试通过，覆盖扫描无漏项。

- [ ] **Step 2: 构建 Web 与 API**

Run: `pnpm --filter @northstar/contracts build && pnpm --filter @northstar/api build && pnpm --filter @northstar/web lint && pnpm --filter @northstar/web build`

Expected: TypeScript、Next.js 生产构建通过。

- [ ] **Step 3: 导出 iOS bundle 并检查 locale 资源**

Run: `pnpm --filter @northstar/mobile lint && pnpm --filter @northstar/mobile exec expo export --platform ios`

Expected: iOS Hermes bundle 导出通过；`pt-BR`/`zh-CN` 文案均打包。

- [ ] **Step 4: 全量 API 回归**

Run: `HR_API_BUILD=/Users/dongxuma/hr-saas-mvp/apps/api/dist node --test apps/api/test/*.test.mjs`

Expected: 全部 API 测试通过；通知隐私、租户隔离和授权行为无回归。

## 设计自检

- 无新文件上传依赖；附件必填仍等待安全文件服务计划。
- 语言偏好只影响 UI，不改写员工录入内容、工资快照、证明快照或旧通知。
- 不持久化身份令牌；语言偏好为用户自身可编辑数据并服从当前租户隔离。
- 错误翻译不暴露底层异常；unknown locale/key 走 PT-BR/键名回退。
- 项目当前没有 `.git` 元数据；步骤不包含 commit，变更将保留在现有工作区并用完整测试/构建记录验收。
