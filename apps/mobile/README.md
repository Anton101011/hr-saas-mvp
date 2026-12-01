# Northstar HR iOS

Expo / React Native employee app in the `@northstar/mobile` workspace. Implemented screens now call the shared NestJS API: sign-in, organization/work directory, current employment and primary/secondary assignments, current role sources, approval list/detail/decisions. Tokens stay in memory and a 401 returns the user to sign-in.

Use Node.js 24 LTS (or another Node version supported by Expo 58). Dependencies match the official Expo 58.0.19 bundled-native-module list, including Linking/StatusBar 58.

```bash
pnpm install
pnpm --filter @northstar/contracts build
pnpm --filter @northstar/mobile dev
```

Press `i` in Expo CLI to open an installed iOS simulator. Building or running the iOS simulator requires macOS and Xcode.

## API and accounts

- Start the new NestJS API/PostgreSQL using the root README. The legacy server on port 8000 uses a different contract and demo identity, and cannot be used as this app's backend.
- The sign-in form contains account/employee number and password only. Configure this system’s own API via EXPO_PUBLIC_API_URL at build time; the simulator default is http://127.0.0.1:4000/api/v1. For a device, the administrator configures the host address in the build, not an employee form.
- Enter the employee number or locally provisioned account and password. The API selects the tenant from AUTH_TENANT_SLUG or BOOTSTRAP_TENANT_SLUG in server configuration; employees never enter a tenant or server address. There are no hardcoded production credentials.
- A user must be associated with an employee profile to display personal assignments; admin-only accounts get a clear empty state.
- `/directory` needs `directory.read` with an appropriate data scope. The current full organization-tree endpoint requires a tenant-wide `organization.read` grant; other users can view their own organization path. The API fails closed for unscoped legacy handlers.
- Default position roles require effective assignments to ACTIVE/PENDING_EXIT employees. They support SELF/ORG_SUBTREE and exclude security administration roles. Position templates are maintained with `rbac.position_templates.manage`, separately from HR assignment maintenance.
- The app handles task details, opinion entry and confirmation; the server rejects self/beneficiary approvals and expired assignment sources. HC/leave/correction/salary-change decisions update business status in the same transaction. Coordinated transfer/separation execution is still migrating and cannot be approved from the new app.

## Migration boundaries

Attendance punch, leave requests, leave balance and ledger viewing, attendance corrections, learning, and payslip entry points use the new API where implemented. Attendance and leave screens include tenant-scoped record queries, permission-gated actions, localized errors, and offset-aware local time input. Leave balance rules remain administrator-managed ledger entries; the app does not infer Brazilian statutory accrual. Learning and payslip flows still have migration gaps and must not be treated as complete based only on their home-screen entry points. The old SwiftUI prototype retains demo-only functions.

The complete enterprise organization/position/authorization design is in `docs/企业级组织职位权限设计.md`. Historical graph snapshots, leadership/delegation automation and graphical exports are design-stage capabilities.

The employment screen now accepts a local timestamp and queries `/me/employment?asOf=<ISO-with-timezone>`. It displays primary/secondary FTE, HC units and resolved solid/dotted/project reporting lines. Position and Job labels use effective versions; employee identity/status and organization paths use current master data, explicitly labelled. Queries before a definition baseline do not substitute today's title. Historical queries never reactivate old role grants. Immediate transfers are available to HR through the new administration API; approval-driven transfers/separations remain unavailable in the mobile approval flow.

Validation performed for this increment: mobile TypeScript check and Expo iOS JavaScript/Hermes export in an isolated temporary dependency environment. This is not an Xcode native build, simulator UI test, signing or App Store package.

## 组织与 HC 申请增量

组织页显示成本中心、有效正职/代理、直属与含下级人数（在职＋停职＋待离职）。首页或底部 HC 入口支持授权预算查看、保存草稿、提交审批和记录翻页。需同时配置 hc.read / hc.create / hc.submit 及相应组织范围；不允许越编或自行提高核定预算。停职员工保留人数/占编，但账号不可登录。组织图的缩放和下载在 Web 端提供。
