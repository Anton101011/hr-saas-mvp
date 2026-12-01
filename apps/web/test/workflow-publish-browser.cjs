/* Browser acceptance with intercepted APIs. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const permissions = ['workflows.templates.read', 'workflows.templates.manage'];
    let published;
    await page.route('**/api/v1/**', async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith('/auth/login')) return route.fulfill({ json: { accessToken: 'workflow-fixture' } });
      if (pathname.endsWith('/me')) return route.fulfill({ json: {
        user: { id: 'admin', displayName: 'Admin', uiLocale: 'pt-BR', roleCodes: ['HR'] },
        permissionCodes: permissions,
        grants: [{ dataScope: 'TENANT', permissionCodes: permissions }],
      } });
      if (pathname.endsWith('/workflow-templates') && request.method() === 'PUT') {
        published = request.postDataJSON();
        return route.fulfill({ json: { ...published, id: 'published', version: 1 } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto((process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3000') + '/approval-settings');
    await page.getByLabel('Matrícula ou conta', { exact: true }).fill('workflow-fixture');
    await page.locator('#login-password').fill('fixture-password');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByLabel('Nome do fluxo', { exact: true }).fill('Aprovação de teste');
    await page.getByLabel('Tipo de aprovação da etapa').selectOption('ORG_LEADER');
    await Promise.all([
      page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/workflow-templates')),
      page.getByRole('button', { name: 'Publicar nova versão', exact: true }).click(),
    ]);
    assert.equal(published.name, 'Aprovação de teste');
    assert.equal(published.expectedVersion, 0);
    assert.equal(published.steps.length, 1);
    assert.equal(published.steps[0].approverOrgLeader, true);
    assert.ok(!published.steps[0].approverUserId && !published.steps[0].approverRoleId);
    console.log('PASS: browser publishes a workflow with a dynamic organization leader');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
