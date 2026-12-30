'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Col, Row, Skeleton, Space, Statistic, Typography } from 'antd';
import type { Snapshot } from '../organization/types';
import type { WorkspaceApi } from '../workspace-api';
import { overviewMetrics } from './overview-model';
import Link from 'next/link';
import { useLocale } from '../i18n/LocaleProvider';
export function OverviewPage({ api, can, structure }: { api: WorkspaceApi; can: (permission: string) => boolean; structure?: (refresh: () => void) => ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const { locale, t } = useLocale(), l = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [revision, setRevision] = useState(0);
  const allowed = can('organization.read');
  useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    let active = true; setLoading(true); setError('');
    api<Snapshot>('/organization/snapshot')
      .then(data => { if (active) setSnapshot(data); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : l('组织数据加载失败', 'Não foi possível carregar a organização')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, allowed, revision]);
  if (!allowed) return <Alert type="warning" message={l('暂无组织总览查看权限', 'Sem permissão para ver a visão geral da organização')} />;
  const metrics = snapshot ? overviewMetrics(snapshot) : null;
  return <Space direction="vertical" size={24} style={{ width: '100%', minWidth: 0 }}>
    <div><Typography.Title level={2} style={{ marginTop: 0 }}>{l('组织总览', 'Visão geral da organização')}</Typography.Title><Typography.Text type="secondary">{l('掌握组织规模、在职人数与负责人配置', 'Tamanho da estrutura, pessoas ativas e lideranças configuradas')}</Typography.Text></div>
    {error ? <Alert type="error" message={l('组织数据加载失败', 'Não foi possível carregar a organização')} description={error} action={<Button onClick={() => setRevision(value => value + 1)}>{l('重试', 'Tentar novamente')}</Button>} /> : loading ? <Skeleton active paragraph={{ rows: 4 }} /> : metrics && <>
      <Row gutter={[16, 16]}>
        {[{ title: l('组织单元', 'Unidades organizacionais'), value: metrics.activeUnits, note: l('当前启用的组织单元', 'Unidades ativas no momento') }, { title: l('当前在职人数', 'Pessoas ativas'), value: metrics.headcount, note: l('在职人员，按主归属统计', 'Colaboradores ativos, pela lotação principal') }, { title: l('已配置成本中心', 'Centros de custo configurados'), value: metrics.costCenters, note: l('组织及岗位绑定的成本中心去重', 'Centros de custo distintos ligados a unidades e cargos') }, { title: l('代理负责人数', 'Líderes interinos'), value: metrics.actingLeaders, note: l('当前有效的代理负责人绑定', 'Interinidades vigentes') }].map(item => <Col xs={24} sm={12} xl={6} key={item.title}><Card style={{ height: '100%' }}><Statistic title={item.title} value={item.value} /><Typography.Paragraph type="secondary" style={{ margin: '12px 0 0' }}>{item.note}</Typography.Paragraph></Card></Col>)}
      </Row>
      <Link href="/org/panorama">{t(locale, 'nav.org_panorama')}</Link>
    </>}
    {structure?.(() => setRevision(value => value + 1))}
  </Space>;
}
