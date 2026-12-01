'use client';
import { useState } from 'react';
import type { MyVirtualOrganizationsView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
const kinds = { PROJECT: '项目组', COMMITTEE: '委员会', OTHER: '其他虚拟组织' };
const date = (value: string) => new Date(value).toLocaleString('zh-CN');
const allocationStatuses = { UNKNOWN: '待完善投入资料', AVAILABLE: '有可用容量', FULL: '计划投入已满', OVERALLOCATED: '已知计划投入超额' };
export function MyVirtualOrganizations({ api }: { api: WorkspaceApi }) {
  const [revision, setRevision] = useState(0);
  const result = useWorkspaceData<MyVirtualOrganizationsView>(api, '/me/virtual-organizations', revision);
  return <section aria-label="我的项目与虚拟组织" className="panel">
    <div className="panel-heading"><h3>我的项目与虚拟组织</h3><button type="button" disabled={result.loading} onClick={() => setRevision(value => value + 1)}>刷新我的项目</button></div>
    <p className="muted">展示当前有效成员关系和当前目录名称。项目归属不改变行政任职，不占用 HC。计划投入 FTE 表示预期分配，不代表实际工时。</p>
    {result.loading && <p role="status">正在读取我的项目…</p>}{result.error && <p role="alert" className="notice">{result.error}</p>}
    {result.data && <>
      {result.data.linked && <div aria-label="项目计划投入汇总">
        {result.data.allocation && <p>计划投入状态：{allocationStatuses[result.data.allocation.status]}</p>}
        <p>主岗容量：{result.data.allocation?.primaryFte == null ? '未知' : `${result.data.allocation.primaryFte} FTE`}</p>
        <p>已知项目计划投入：{result.data.allocation?.knownProjectFte == null ? '未知' : `${result.data.allocation.knownProjectFte} FTE`}</p>
        <p>可用容量：{result.data.allocation?.availableFte == null ? '未知' : `${result.data.allocation.availableFte} FTE`}</p>
        <p>未知投入项目：{result.data.allocation?.unknownProjectCount ?? '未知'}</p>
      </div>}
      <p className="muted">查询时间：{date(result.data.evaluatedAt)}</p>{!result.data.linked ? <p className="empty">账号尚未绑定员工档案，暂无法查询成员关系。</p> : result.data.items.length === 0 ? <p className="empty">暂无有效的项目或虚拟组织关系。</p> : result.data.items.map(item => <article className="panel" key={item.id}>
      <h4>{item.organization.name}</h4><p>{kinds[item.organization.type]} · {item.organization.code}</p><p>成员角色：{item.memberRole}</p>
      {item.organization.type === 'PROJECT' && <p>计划投入：{item.plannedFte == null ? '未知' : `${item.plannedFte} FTE`}</p>}
      <p>有效期：{date(item.validFrom)} 至 {item.validTo ? date(item.validTo) : '长期有效'}</p>
    </article>)}</>}
  </section>;
}
