'use client';
import { useState } from 'react';
import type { MyCostAllocationView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
export function MyCostAllocations({ api }: { api: WorkspaceApi }) {
  const { locale } = useLocale(), l = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const date = (value: string) => new Date(value).toLocaleString(locale);
  const [revision, setRevision] = useState(0);
  const result = useWorkspaceData<MyCostAllocationView>(api, '/me/cost-allocations', revision);
  return <section className="panel" aria-label={l('我的成本分配', 'Meu rateio de custos')}>
    <div className="panel-heading"><h3>{l('我的成本分配', 'Meu rateio de custos')}</h3><button disabled={result.loading} onClick={() => setRevision(value => value + 1)}>{l('刷新我的成本分配', 'Atualizar meu rateio')}</button></div>
    <p className="muted">{l('仅展示当前成本归属比例及发布时的成本中心名称，不表示实际薪酬金额或项目投入。', 'Mostra apenas os percentuais vigentes e o nome do centro de custo na publicação; não representa valores de salário nem dedicação a projetos.')}</p>
    {result.loading && <p role="status">{l('正在读取成本分配…', 'Carregando rateio de custos…')}</p>}
    {result.error && <p role="alert" className="notice">{result.error}</p>}
    {result.data && <>
      <p className="muted">{l('查询时间：', 'Consultado em: ')}{date(result.data.asOf)}</p>
      {!result.data.linked ? <p className="empty">{l('账号尚未绑定员工档案，暂无法查询成本分配。', 'Sua conta ainda não está vinculada a um cadastro de colaborador; não é possível consultar o rateio.')}</p>
        : result.data.state === 'UNCONFIGURED' || !result.data.allocation ? <p className="empty">{l('尚未配置成本分配。', 'Rateio de custos ainda não configurado.')}</p>
        : <article className="budget-card">
          <p>{l('配置版本', 'Versão')} {result.data.allocation.versionNo} · {date(result.data.allocation.validFrom)} {l('至', 'até')} {result.data.allocation.validTo ? date(result.data.allocation.validTo) : l('长期有效', 'sem data de término')}</p>
          {result.data.allocation.items.map(item => <p key={item.costCenterId}>{item.code} · {item.name}{l('：', ': ')}{(item.basisPoints / 100).toFixed(2)}%</p>)}
        </article>}
    </>}
  </section>;
}
