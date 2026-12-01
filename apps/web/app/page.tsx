'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Result } from 'antd';
import { useWorkspaceSession } from '../components/layout/WorkspaceSession';
import { defaultWorkspacePath } from '../components/layout/navigation';
export default function HomePage() {
  const { can } = useWorkspaceSession(), router = useRouter();
  const target = defaultWorkspacePath(can);
  useEffect(() => { if (target) router.replace(target); }, [target, router]);
  return target ? <p role="status">正在打开工作空间…</p> : <Result title="账号尚未分配功能权限" subTitle="请联系系统管理员配置角色或岗位权限。" />;
}
