'use client';
import { useState } from 'react';
import type { MyVirtualOrganizationsView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
type Pair = readonly [zh: string, pt: string];
const kinds: Record<'PROJECT' | 'COMMITTEE' | 'OTHER', Pair> = { PROJECT: ['项目组', 'Projeto'], COMMITTEE: ['委员会', 'Comitê'], OTHER: ['其他虚拟组织', 'Outro grupo virtual'] };
const allocationStatuses: Record<'UNKNOWN' | 'AVAILABLE' | 'FULL' | 'OVERALLOCATED', Pair> = { UNKNOWN: ['待完善投入资料', 'Dedicação a completar'], AVAILABLE: ['有可用容量', 'Com capacidade disponível'], FULL: ['计划投入已满', 'Dedicação planejada completa'], OVERALLOCATED: ['已知计划投入超额', 'Dedicação planejada acima da capacidade'] };
export function MyVirtualOrganizations({ api }: { api: WorkspaceApi }) {
  const { locale } = useLocale(), pt = locale === 'pt-BR', l = (zh: string, br: string) => pt ? br : zh, pick = (pair: Pair) => pair[pt ? 1 : 0];
  const date = (value: string) => new Date(value).toLocaleString(locale), unknown = l('未知', 'Desconhecido');
  const [revision, setRevision] = useState(0);
  const result = useWorkspaceData<MyVirtualOrganizationsView>(api, '/me/virtual-organizations', revision);
  return <section aria-label={l('我的项目与虚拟组织', 'Meus projetos e grupos virtuais')} className="panel">
    <div className="panel-heading"><h3>{l('我的项目与虚拟组织', 'Meus projetos e grupos virtuais')}</h3><button type="button" disabled={result.loading} onClick={() => setRevision(value => value + 1)}>{l('刷新我的项目', 'Atualizar meus projetos')}</button></div>
    <p className="muted">{l('展示当前有效成员关系和当前目录名称。项目归属不改变行政任职，不占用 HC。计划投入 FTE 表示预期分配，不代表实际工时。', 'Mostra as participações vigentes com o nome atual do cadastro. Projetos não alteram o cargo administrativo nem ocupam quadro (HC). A dedicação em FTE é planejada e não representa horas trabalhadas.')}</p>
    {result.loading && <p role="status">{l('正在读取我的项目…', 'Carregando meus projetos…')}</p>}{result.error && <p role="alert" className="notice">{result.error}</p>}
    {result.data && <>
      {result.data.linked && <div aria-label={l('项目计划投入汇总', 'Resumo da dedicação planejada')}>
        {result.data.allocation && <p>{l('计划投入状态：', 'Situação da dedicação: ')}{pick(allocationStatuses[result.data.allocation.status])}</p>}
        <p>{l('主岗容量：', 'Capacidade do cargo principal: ')}{result.data.allocation?.primaryFte == null ? unknown : `${result.data.allocation.primaryFte} FTE`}</p>
        <p>{l('已知项目计划投入：', 'Dedicação conhecida em projetos: ')}{result.data.allocation?.knownProjectFte == null ? unknown : `${result.data.allocation.knownProjectFte} FTE`}</p>
        <p>{l('可用容量：', 'Capacidade disponível: ')}{result.data.allocation?.availableFte == null ? unknown : `${result.data.allocation.availableFte} FTE`}</p>
        <p>{l('未知投入项目：', 'Projetos sem dedicação informada: ')}{result.data.allocation?.unknownProjectCount ?? unknown}</p>
      </div>}
      <p className="muted">{l('查询时间：', 'Consultado em: ')}{date(result.data.evaluatedAt)}</p>{!result.data.linked ? <p className="empty">{l('账号尚未绑定员工档案，暂无法查询成员关系。', 'Sua conta ainda não está vinculada a um cadastro de colaborador; não é possível consultar participações.')}</p> : result.data.items.length === 0 ? <p className="empty">{l('暂无有效的项目或虚拟组织关系。', 'Nenhuma participação vigente em projetos ou grupos virtuais.')}</p> : result.data.items.map(item => <article className="panel" key={item.id}>
      <h4>{item.organization.name}</h4><p>{pick(kinds[item.organization.type])} · {item.organization.code}</p><p>{l('成员角色：', 'Papel: ')}{item.memberRole}</p>
      {item.organization.type === 'PROJECT' && <p>{l('计划投入：', 'Dedicação planejada: ')}{item.plannedFte == null ? unknown : `${item.plannedFte} FTE`}</p>}
      <p>{l('有效期：', 'Vigência: ')}{date(item.validFrom)} {l('至', 'até')} {item.validTo ? date(item.validTo) : l('长期有效', 'sem data de término')}</p>
    </article>)}</>}
  </section>;
}
