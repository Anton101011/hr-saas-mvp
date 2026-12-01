'use client';
import { useState } from 'react';
import type { MyCostAllocationView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
const date = (value: string) => new Date(value).toLocaleString('zh-CN');
export function MyCostAllocations({ api }: { api: WorkspaceApi }) {
  const [revision, setRevision] = useState(0);
  const result = useWorkspaceData<MyCostAllocationView>(api, '/me/cost-allocations', revision);
  return <section className="panel" aria-label="我的成本分配">
    <div className="panel-heading"><h3>我的成本分配</h3><button disabled={result.loading} onClick={() => setRevision(value => value + 1)}>刷新我的成本分配</button></div>
    <p className="muted">仅展示当前成本归属比例及发布时的成本中心名称，不表示实际薪酬金额或项目投入。</p>
    {result.loading && <p role="status">正在读取成本分配…</p>}
    {result.error && <p role="alert" className="notice">{result.error}</p>}
    {result.data && <>
      <p className="muted">查询时间：{date(result.data.asOf)}</p>
      {!result.data.linked ? <p className="empty">账号尚未绑定员工档案，暂无法查询成本分配。</p>
        : result.data.state === 'UNCONFIGURED' || !result.data.allocation ? <p className="empty">尚未配置成本分配。</p>
        : <article className="budget-card">
          <p>配置版本 {result.data.allocation.versionNo} · {date(result.data.allocation.validFrom)} 至 {result.data.allocation.validTo ? date(result.data.allocation.validTo) : '长期有效'}</p>
          {result.data.allocation.items.map(item => <p key={item.costCenterId}>{item.code} · {item.name}：{(item.basisPoints / 100).toFixed(2)}%</p>)}
        </article>}
    </>}
  </section>;
}
