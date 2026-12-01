# Next.js 安全补丁

完整验收在生产构建阶段由Next安全检查中止。安装版本16.4.3，官方npm安全评估affected=true，targetVersion=16.4.6。

已用pnpm只更新Web的Next.js至16.4.6并固定版本，禁用安装脚本；锁文件同步，仅3个依赖包替换。升级前锁文件及Web manifest保存在.local（不提交凭证）。验收工具改为同一实际安装版本。源码指纹现在覆盖Web manifest、pnpm锁文件与Next运行时版本，验收记录包含nextVersion，防止仅代码相同但验收依赖不同。

来源：[Next.js 2026年11月安全公告](https://nextjs.org/blog/november-2026-security-release)、[npm安全公告API](https://registry.npmjs.org/-/npm/v1/security/advisories/bulk)。官网公告的最低修复版本为16.4.5，本次按当前官方评估采用16.4.6。升级后继续全量回归，不以重新执行命令来忽略安全检查。
