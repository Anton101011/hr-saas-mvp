#!/usr/bin/env python3
"""Full local organization acceptance; prints completion only after fresh successful checks."""
import glob
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
NODE = os.environ.get('HR_NODE', '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node')
LOCAL_TOOLS = ROOT / '.local/verification-tools'
API_TOOLS = Path(os.environ.get('HR_ORG_TOOLS', str(LOCAL_TOOLS) if LOCAL_TOOLS.exists() else '/tmp/hr-org-tools'))
WEB_TOOLS = Path(os.environ.get('HR_WEB_TOOLS', str(LOCAL_TOOLS) if LOCAL_TOOLS.exists() else '/tmp/hr-web-tools'))
MOBILE_TOOLS = Path(os.environ.get('HR_MOBILE_TOOLS', str(ROOT / '.local/mobile-verification') if LOCAL_TOOLS.exists() else '/tmp/hr-mobile-tools'))
WEB_BUILD = Path(os.environ.get('HR_ORGANIZATION_WEB_BUILD', str(ROOT / '.local/web-verified') if LOCAL_TOOLS.exists() else '/tmp/hr-organization-production'))
CONTRACT_BUILD = Path(os.environ.get('HR_CONTRACT_BUILD', str(ROOT / '.local/contracts-verification') if LOCAL_TOOLS.exists() else '/tmp/hr-ui-preview/packages/contracts'))
ENV = dict(os.environ, HR_ORG_TOOLS=str(API_TOOLS), HR_WEB_TOOLS=str(WEB_TOOLS), HR_API_BUILD=str(API_TOOLS / 'api-build'), HR_DB_CHECK_ROOT=os.environ.get('HR_DB_CHECK_ROOT', str(ROOT / 'packages/database') if LOCAL_TOOLS.exists() else '/tmp/hr-db-check'), ALLOW_LOCAL_HTTP_TESTS='yes', NEXT_TELEMETRY_DISABLED='1', EXPO_NO_TELEMETRY='1', CI='1')
ENV.setdefault('WRITE_XLSX_MODULE_PATH', str(WEB_TOOLS / 'node_modules/write-excel-file/node'))
ENV.setdefault('PLAYWRIGHT_MODULE_PATH', '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
ENV.setdefault('CHROME_EXECUTABLE_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
LOG = ROOT / '.local/organization-verification.log'
preview = None
preview_log = None


def fingerprint():
    digest = hashlib.sha256()
    for base in ['apps/api/src', 'apps/api/test', 'apps/web/components', 'apps/web/app', 'apps/web/test', 'apps/mobile/app', 'apps/mobile/components', 'apps/mobile/src', 'packages/database/src', 'packages/database/prisma', 'packages/database/test', 'packages/contracts/src', 'packages/contracts/scripts', 'web']:
        for file in sorted((ROOT / base).rglob('*')):
            if file.is_file() and file.suffix in ['.ts', '.tsx', '.mjs', '.cjs', '.js', '.sql', '.prisma', '.css']:
                digest.update(str(file.relative_to(ROOT)).encode())
                digest.update(file.read_bytes())
    for rel in ['apps/web/package.json', 'pnpm-lock.yaml', 'packages/contracts/openapi.yaml', 'packages/contracts/package.json', 'scripts/check-organization-module.cjs', 'scripts/check-organization-contract.cjs', 'scripts/check-enterprise-foundation.cjs', 'scripts/check-job-standards-planning.cjs', 'scripts/check-authorization-fields.cjs', 'scripts/check-organization-type-rules.cjs', 'scripts/check-organization-identities.cjs', 'scripts/check-my-virtual-organizations.cjs', 'scripts/check-project-allocation.cjs', 'scripts/check-cost-allocation.cjs', 'scripts/check-notifications.cjs', 'scripts/check-attendance-leave.cjs', 'scripts/check-learning.cjs', 'scripts/check-blacklist.cjs', 'scripts/check-services.cjs', 'scripts/check-audit-query.cjs', 'scripts/check-employee-profile.cjs', 'scripts/check-employee-accounts.cjs', 'scripts/check-recruiting.cjs', 'scripts/check-offer-affiliation-cancellation.cjs', 'scripts/check-backup-restore.cjs', 'scripts/verify-organization-module.py']:
        digest.update((ROOT / rel).read_bytes())
    digest.update((WEB_TOOLS / 'node_modules/next/package.json').read_bytes())
    return digest.hexdigest()


def say(line):
    print(line, flush=True)
    with LOG.open('a') as stream:
        stream.write(line + '\n')


def check(name, command, cwd=ROOT, env=None):
    try:
        result = subprocess.run([str(arg) for arg in command], cwd=cwd, env=env or ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=int(os.environ.get('HR_VERIFICATION_STEP_TIMEOUT', '300')))
    except subprocess.TimeoutExpired as error:
        output = error.stdout or ''
        if isinstance(output, bytes):
            output = output.decode(errors='replace')
        with LOG.open('a') as stream:
            stream.write(output)
        raise RuntimeError(name + ' 验证超时；请检查运行时和子进程') from error
    with LOG.open('a') as stream:
        stream.write(result.stdout)
    # Surface the proof and child milestones without flooding the terminal.
    lines = result.stdout.splitlines()
    for line in lines:
        if line.startswith(('MILESTONE:', 'ℹ tests', 'ℹ pass', 'ℹ fail', 'OpenAPI verified:', 'Exported:', '✓ Compiled')):
            print(line, flush=True)
    if result.returncode:
        print('\n'.join(lines[-45:]), flush=True)
        raise RuntimeError(name + ' 验证失败，详见 .local/organization-verification.log')
    say('MILESTONE: ' + name + ' PASS')


def sync(source, target):
    shutil.copytree(source, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns('node_modules', '.next', 'dist', '*.tsbuildinfo'))


try:
    LOG.parent.mkdir(exist_ok=True)
    LOG.write_text('Organization acceptance started\n')
    start_hash = fingerprint()
    check('组织岗位表与Prisma模型', [NODE, API_TOOLS / 'node_modules/prisma/build/index.js', 'validate', '--schema', ROOT / 'packages/database/prisma/schema.prisma'])
    check('服务端编译', [NODE, API_TOOLS / 'node_modules/typescript/bin/tsc', '-p', API_TOOLS / 'tsconfig.api-build.json'])
    check('组织历史审批编制权限回归', [NODE, '--experimental-strip-types', '--test', *sorted(glob.glob(str(ROOT / 'apps/api/test/*.test.mjs')))])
    check('数据库租户约束与增量迁移', [NODE, '--test', *sorted(glob.glob(str(ROOT / 'packages/database/test/*.test.mjs')))])
    check('OpenAPI接口引用与唯一操作', [NODE, ROOT / 'scripts/check-organization-contract.cjs'])
    check('Web模型与按钮权限', [NODE, '--experimental-strip-types', '--test', *sorted(glob.glob(str(ROOT / 'apps/web/test/*.test.mjs')) + glob.glob(str(ROOT / 'apps/web/test/*.test.cjs')))])
    check('Web类型检查', [NODE, WEB_TOOLS / 'node_modules/typescript/bin/tsc', '-p', WEB_TOOLS / 'tsconfig.check.json'])
    check('iOS类型检查', [NODE, MOBILE_TOOLS / 'node_modules/typescript/bin/tsc', '-p', MOBILE_TOOLS / 'tsconfig.check.json'])
    check('真实组织HC并发与岗位审批闭环', [NODE, ROOT / 'scripts/check-organization-module.cjs'])
    check('角色启停异动审批与范围隔离真实闭环', [NODE, ROOT / 'scripts/check-enterprise-foundation.cjs'])
    check('岗位标准审核与组织规划真实事务闭环', [NODE, ROOT / 'scripts/check-job-standards-planning.cjs'])
    check('字段权限同源解释与防借权真实闭环', [NODE, ROOT / 'scripts/check-authorization-fields.cjs'])
    check('组织类型未来边界与旧架构兼容真实闭环', [NODE, ROOT / 'scripts/check-organization-type-rules.cjs'])
    check('主体双时态与显式归属真实闭环', [NODE, ROOT / 'scripts/check-organization-identities.cjs'])
    check('本人项目隔离有效期与HC零写入真实闭环', [NODE, ROOT / 'scripts/check-my-virtual-organizations.cjs'])
    check('项目投入并发转岗离职真实闭环', [NODE, ROOT / 'scripts/check-project-allocation.cjs'])
    check('成本分配审批历史并发与离职真实闭环', [NODE, ROOT / 'scripts/check-cost-allocation.cjs'])
    check('撤销Offer终止项目成本及旧审批真实闭环', [NODE, ROOT / 'scripts/check-offer-affiliation-cancellation.cjs'])
    check('消息本人隔离分页与幂等已读真实闭环', [NODE, ROOT / 'scripts/check-notifications.cjs'])
    check('考勤请假补卡两级审批撤回并发与隔离真实闭环', [NODE, ROOT / 'scripts/check-attendance-leave.cjs'])
    check('学习分配本人状态版本取消与隔离真实闭环', [NODE, ROOT / 'scripts/check-learning.cjs'])
    check('黑名单联系匹配招聘建档联动与隔离真实闭环', [NODE, ROOT / 'scripts/check-blacklist.cjs'])
    check('员工服务接单会话关闭并发与权限真实闭环', [NODE, ROOT / 'scripts/check-services.cjs'])
    check('审计安全元数据权限过滤与零写入真实闭环', [NODE, ROOT / 'scripts/check-audit-query.cjs'])
    check('本人档案下载字段更新与建档选项真实闭环', [NODE, ROOT / 'scripts/check-employee-profile.cjs'])
    check('账号开通绑定重置改密与会话撤销真实闭环', [NODE, ROOT / 'scripts/check-employee-accounts.cjs'])
    check('招聘候选人Offer版本HC与黑名单真实闭环', [NODE, ROOT / 'scripts/check-recruiting.cjs'])
    for rel in ['apps/web/app', 'apps/web/components', 'web']:
        sync(ROOT / rel, WEB_BUILD / rel)
    for name in ['next.config.ts', 'package.json', 'tsconfig.json', 'next-env.d.ts']:
        if (ROOT / 'apps/web' / name).exists():
            shutil.copy2(ROOT / 'apps/web' / name, WEB_BUILD / 'apps/web' / name)
    link = WEB_BUILD / 'apps/web/node_modules'
    if not link.exists():
        link.symlink_to(WEB_TOOLS / 'node_modules', target_is_directory=True)
    sync(ROOT / 'packages/contracts', CONTRACT_BUILD)
    check('共享契约声明编译', [NODE, WEB_TOOLS / 'node_modules/typescript/bin/tsc', '-p', CONTRACT_BUILD / 'tsconfig.json'])
    check('共享契约生成声明完整复制', [NODE, CONTRACT_BUILD / 'scripts/copy-generated.mjs'])
    assert (CONTRACT_BUILD / 'dist/generated.d.ts').read_bytes() == (ROOT / 'packages/contracts/src/generated.d.ts').read_bytes()
    check('Web生产构建', [NODE, WEB_TOOLS / 'node_modules/next/dist/bin/next', 'build', '--webpack'], WEB_BUILD / 'apps/web')
    for name in ['app', 'components', 'src']:
        sync(ROOT / 'apps/mobile' / name, MOBILE_TOOLS / name)
    check('iOS组织模块Hermes打包', [NODE, MOBILE_TOOLS / 'node_modules/expo/bin/cli', 'export', '--platform', 'ios', '--output-dir', str(MOBILE_TOOLS / 'ios-organization-export')], MOBILE_TOOLS, dict(ENV, NODE_ENV='production'))
    port = int(os.environ.get('HR_ORGANIZATION_TEST_PORT', '3021'))
    browser_env = dict(ENV, ORGANIZATION_UI_URL=f'http://127.0.0.1:{port}', ORGANIZATION_ROUTES_URL=f'http://127.0.0.1:{port}', AUTHORIZATION_UI_URL=f'http://127.0.0.1:{port}')
    preview_log = (ROOT / '.local/organization-preview.log').open('w')
    preview = subprocess.Popen([NODE, str(WEB_TOOLS / 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', str(port)], cwd=WEB_BUILD / 'apps/web', env=ENV, stdout=preview_log, stderr=subprocess.STDOUT)
    ready = False
    for attempt in range(100):
        if preview.poll() is not None:
            raise RuntimeError('生产验证页面启动失败；检查端口是否占用')
        try:
            with urlopen(browser_env['ORGANIZATION_UI_URL'], timeout=1) as response:
                ready = response.status == 200
            if ready:
                break
        except OSError:
            time.sleep(.2)
    if not ready:
        raise RuntimeError('生产验证页面未就绪')
    check('浏览器组织维护审批图形导出与移动布局', [NODE, ROOT / 'apps/web/test/organization-routes-browser.cjs'], env=browser_env)
    check('组织图范围级次口径与导出回归', [NODE, ROOT / 'apps/web/test/org-chart-browser.cjs'], env=browser_env)
    check('组织规划缩放职级预算浏览器回归', [NODE, ROOT / 'apps/web/test/org-planning-browser.cjs'], env=browser_env)
    check('角色启停异动申请与范围浏览器回归', [NODE, ROOT / 'apps/web/test/enterprise-foundation-browser.cjs'], env=browser_env)
    check('岗位标准草稿审核固定版本与证据浏览器回归', [NODE, ROOT / 'apps/web/test/job-standards-browser.cjs'], env=browser_env)
    check('组织规划预演审核发布浏览器回归', [NODE, ROOT / 'apps/web/test/organization-planning-browser.cjs'], env=browser_env)
    check('角色字段权限来源与本人入口浏览器回归', [NODE, ROOT / 'apps/web/test/role-authorization-browser.cjs'], env=browser_env)
    check('组织类型规则诊断与父级选择浏览器回归', [NODE, ROOT / 'apps/web/test/organization-type-browser.cjs'], env=browser_env)
    check('主体归属审批历史与规划浏览器回归', [NODE, ROOT / 'apps/web/test/organization-identities-browser.cjs'], env=browser_env)
    check('本人项目只读双端入口浏览器回归', [NODE, ROOT / 'apps/web/test/my-virtual-organizations-browser.cjs'], env=browser_env)
    check('项目投入配置与双端自助浏览器回归', [NODE, ROOT / 'apps/web/test/project-allocation-browser.cjs'], env=browser_env)
    check('成本分配审批及本人自助浏览器回归', [NODE, ROOT / 'apps/web/test/cost-allocation-browser.cjs'], env=browser_env)
    check('消息筛选分页已读重试与窄屏浏览器回归', [NODE, ROOT / 'apps/web/test/notifications-browser.cjs'], env=browser_env)
    check('打卡请假补卡双端入口与总部配置浏览器回归', [NODE, ROOT / 'apps/web/test/attendance-browser.cjs'], env=browser_env)
    check('学习分配自助完成与范围内取消浏览器回归', [NODE, ROOT / 'apps/web/test/learning-browser.cjs'], env=browser_env)
    check('黑名单总部授权创建撤销与失败恢复浏览器回归', [NODE, ROOT / 'apps/web/test/blacklist-browser.cjs'], env=browser_env)
    check('员工服务会话关闭与草稿保留浏览器回归', [NODE, ROOT / 'apps/web/test/services-browser.cjs'], env=browser_env)
    check('审计筛选安全字段与窄屏只读浏览器回归', [NODE, ROOT / 'apps/web/test/audit-browser.cjs'], env=browser_env)
    check('首次改密受限会话及重新登录浏览器回归', [NODE, ROOT / 'apps/web/test/auth-password-browser.cjs'], env=browser_env)
    check('员工档案账号和个人信息下载浏览器回归', [NODE, ROOT / 'apps/web/test/people-browser.cjs'], env=browser_env)
    check('招聘候选人及Offer生命周期浏览器回归', [NODE, ROOT / 'apps/web/test/recruiting-browser.cjs'], env=browser_env)
    check('真实账号与组织页面联通', [NODE, ROOT / 'apps/web/test/organization-live-browser.cjs'], env=browser_env)
    if fingerprint() != start_hash:
        raise RuntimeError('验证过程中源码发生变化，需重新执行完整验收')
    (ROOT / '.local/organization-verification.json').write_text(json.dumps({'status': 'PASS', 'sourceSha256': start_hash, 'verifiedAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'webBuild': str(WEB_BUILD), 'nextVersion': json.loads((WEB_TOOLS / 'node_modules/next/package.json').read_text())['version'], 'iosExport': str(MOBILE_TOOLS / 'ios-organization-export')}, ensure_ascii=False, indent=2))
    say(os.environ.get('HR_ACCEPTANCE_SENTINEL', 'ORGANIZATION_REGRESSION_DONE'))
except Exception as error:
    say('BLOCKED: ' + str(error))
    sys.exit(1)
finally:
    if preview:
        preview.terminate()
        try:
            preview.wait(timeout=10)
        except subprocess.TimeoutExpired:
            preview.kill()
    if preview_log:
        preview_log.close()
