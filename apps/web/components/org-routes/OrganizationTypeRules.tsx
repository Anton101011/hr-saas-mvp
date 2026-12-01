'use client';
import { useState } from 'react';
import { Alert, DatePicker, Space, Table, Typography } from 'antd';
import dayjs from 'dayjs';
import type { OrganizationTypeRulesView, OrganizationTypeAuditView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from '../workspace-api';
import { orgTypes } from '../organization/types';
const labels = Object.fromEntries(orgTypes);
export function OrganizationTypeRules({ api, canAudit }: { api: WorkspaceApi; canAudit: boolean }) {
  const [at, setAt] = useState(() => dayjs());
  const rules = useWorkspaceData<OrganizationTypeRulesView>(api, '/organization/type-rules');
  const audit = useWorkspaceData<OrganizationTypeAuditView>(api, canAudit ? `/organization/type-audit?asOf=${encodeURIComponent(at.toISOString())}` : null);
  return <section aria-label="组织类型规则与结构检查"><Space direction="vertical" size={16} style={{ width: '100%' }}>
    <Alert type="info" showIcon message="行政类型规则" description="支持独立根节点、BU 与公司互相包含。行政组织类型不代表法人或经营主体；其他类型用于明确扩展。所有新建、导入及结构变更还会检查有效期和组织循环。" />
    {rules.error && <Alert type="error" message={rules.error} />}
    <Table rowKey="type" size="small" loading={rules.loading} dataSource={rules.data?.rules ?? []} pagination={false} columns={[
      { title: '组织类型', dataIndex: 'type', render: value => labels[value] ?? value },
      { title: '允许的上级类型', dataIndex: 'allowedParents', render: (values: string[]) => values.map(value => labels[value] ?? value).join('、') },
      { title: '独立根节点', dataIndex: 'rootAllowed', render: value => value ? '允许' : '不允许' },
    ]} />
    <Typography.Title level={4}>组织类型检查</Typography.Title>
    <Typography.Paragraph type="secondary">只报告所选时点的类型关系，不自动修改旧架构。仅调整名称、负责人或成本中心时，无关的旧类型问题不会阻断维护；改变上级或类型会检查受影响的子边及未来生效边界。</Typography.Paragraph>
    {canAudit ? <><label>检查时点 <DatePicker showTime value={at} allowClear={false} onChange={value => { if (value) setAt(value); }} /></label>
      {audit.error && <Alert type="error" message={audit.error} />}
      {audit.data && <Typography.Text>发现 {audit.data.total} 项类型关系问题 · {dayjs(audit.data.asOf).format('YYYY-MM-DD HH:mm:ss')}</Typography.Text>}
      <Table rowKey="orgUnitId" loading={audit.loading} dataSource={audit.data?.issues ?? []} pagination={{ pageSize: 20 }} locale={{ emptyText: audit.data ? '此时点未发现类型关系问题' : '尚无检查结果' }} columns={[
        { title: '组织', dataIndex: 'orgUnitName' }, { title: '类型', dataIndex: 'type', render: value => labels[value] ?? value },
        { title: '上级组织', dataIndex: 'parentOrgUnitName' }, { title: '上级类型', dataIndex: 'parentType', render: value => labels[value] ?? value },
        { title: '允许的上级类型', dataIndex: 'allowedParents', render: (values: string[]) => values.map(value => labels[value] ?? value).join('、') },
      ]} />
    </> : <Alert type="info" showIcon message="结构问题检查由拥有全部组织查看权限的总部角色使用。当前仅展示静态规则。" />}
  </Space></section>;
}
