'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Result } from 'antd';
import { useWorkspaceSession } from '../components/layout/WorkspaceSession';
import { defaultWorkspacePath } from '../components/layout/navigation';
import { useLocale } from '../components/i18n/LocaleProvider';
export default function HomePage() {
  const { can } = useWorkspaceSession(), router = useRouter(), { locale, t } = useLocale();
  const target = defaultWorkspacePath(can);
  useEffect(() => { if (target) router.replace(target); }, [target, router]);
  return target ? <p role="status">{t(locale, 'nav.opening_workspace')}</p> : <Result title={t(locale, 'nav.no_features')} subTitle={t(locale, 'nav.no_features_hint')} />;
}
