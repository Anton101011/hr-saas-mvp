# Unified Local Login Plan

**Goal:** Remove user-facing API/tenant setup and automatic sample preview; offer one account/employee-number login in Web and App.
**Architecture:** Web same-origin /api/v1 proxy to own Nest server; tenant is selected by server configuration. Existing email-based system accounts remain valid; employee number resolves a bound user within that configured tenant. Legacy login fields remain compatible only when tenant matches deployment. No existing database records are erased or new preview fixtures imported.

- [x] Add failing login regressions for server-selected tenant, employee-number lookup, tenant override rejection and missing account.
- [x] Implement account login contract and configured tenant resolution; retain inactive/suspended checks and generic failures.
- [x] Replace Web preview/login panels with a single pre-auth login gate, remove fake data and address/tenant fields, add internal same-origin proxy.
- [x] Simplify mobile login to account/password and build-configured own API address.
- [x] Update contract/tests/docs and verify real employee-number/account login, logout/expiry, module navigation, Web build, API/mobile types and mobile export.

## Verified
52 API regressions and API/Web/mobile TypeScript passed. Web production build and Expo iOS export passed (1,159 modules,2.5MB). Real Chrome confirmed two fields, no pre-auth menu/sample data/API reads, same-origin requests, invalid-password refusal, account and employee-number login, all-menu navigation without repeated panels, logout and390px layout. Permission refresh/expiry and delayed response mocks passed. Independent focused review found no Important/Critical issues. Mobile read-only API verification recorded separately; native device/signing not performed. Existing persisted local records preserved, no sample fixtures imported.

Read-only mobile ApiClient verification passed for both account and employee-number login, current employment and scoped reads. Same-origin HTTP negatives passed for tenant override, duplicate account fields, missing account and unknown employee number. Eight Web state/permission regressions passed. No business fixtures were imported or created for these login checks.
