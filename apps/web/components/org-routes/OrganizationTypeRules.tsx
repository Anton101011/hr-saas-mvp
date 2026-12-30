'use client';
import { useState } from 'react';
import { Alert, DatePicker, Space, Table, Typography } from 'antd';
import dayjs from 'dayjs';
import type { OrganizationTypeRulesView, OrganizationTypeAuditView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from '../workspace-api';
import { orgTypeText } from '../organization/types';
import { useLocale } from '../i18n/LocaleProvider';
export function OrganizationTypeRules({ api, canAudit }: { api: WorkspaceApi; canAudit: boolean }) {
  const { locale } = useLocale(), l = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const type = (value: string) => orgTypeText(value, locale), types = (values: string[]) => values.map(type).join(l('、', ', '));
  const [at, setAt] = useState(() => dayjs());
  const rules = useWorkspaceData<OrganizationTypeRulesView>(api, '/organization/type-rules');
  const audit = useWorkspaceData<OrganizationTypeAuditView>(api, canAudit ? `/organization/type-audit?asOf=${encodeURIComponent(at.toISOString())}` : null);
  return <section aria-label={l('组织类型规则与结构检查', 'Regras de tipos organizacionais e verificação da estrutura')}><Space direction="vertical" size={16} style={{ width: '100%' }}>
    <Alert type="info" showIcon message={l('行政类型规则', 'Regras dos tipos administrativos')} description={l('支持独立根节点、BU 与公司互相包含。行政组织类型不代表法人或经营主体；其他类型用于明确扩展。所有新建、导入及结构变更还会检查有效期和组织循环。', 'Raízes independentes são permitidas e BU e empresa podem conter uma à outra. O tipo administrativo não representa pessoa jurídica nem unidade operacional; “Outro” serve para extensões explícitas. Criações, importações e mudanças de estrutura também verificam vigência e ciclos.')} />
    {rules.error && <Alert type="error" message={rules.error} />}
    <Table rowKey="type" size="small" loading={rules.loading} dataSource={rules.data?.rules ?? []} pagination={false} columns={[
      { title: l('组织类型', 'Tipo de organização'), dataIndex: 'type', render: type },
      { title: l('允许的上级类型', 'Tipos superiores permitidos'), dataIndex: 'allowedParents', render: types },
      { title: l('独立根节点', 'Raiz independente'), dataIndex: 'rootAllowed', render: value => value ? l('允许', 'Permitida') : l('不允许', 'Não permitida') },
    ]} />
    <Typography.Title level={4}>{l('组织类型检查', 'Verificação de tipos')}</Typography.Title>
    <Typography.Paragraph type="secondary">{l('只报告所选时点的类型关系，不自动修改旧架构。仅调整名称、负责人或成本中心时，无关的旧类型问题不会阻断维护；改变上级或类型会检查受影响的子边及未来生效边界。', 'Relata apenas as relações de tipo na data escolhida, sem alterar a estrutura antiga. Mudar só nome, liderança ou centro de custo não é bloqueado por problemas antigos não relacionados; mudar superior ou tipo verifica os vínculos afetados e as vigências futuras.')}</Typography.Paragraph>
    {canAudit ? <><label>{l('检查时点', 'Data da verificação')} <DatePicker showTime value={at} allowClear={false} onChange={value => { if (value) setAt(value); }} /></label>
      {audit.error && <Alert type="error" message={audit.error} />}
      {audit.data && <Typography.Text>{l(`发现 ${audit.data.total} 项类型关系问题`, `${audit.data.total} problema(s) de relação entre tipos`)} · {dayjs(audit.data.asOf).format('YYYY-MM-DD HH:mm:ss')}</Typography.Text>}
      <Table rowKey="orgUnitId" loading={audit.loading} dataSource={audit.data?.issues ?? []} pagination={{ pageSize: 20 }} locale={{ emptyText: audit.data ? l('此时点未发现类型关系问题', 'Nenhum problema de tipo nesta data') : l('尚无检查结果', 'Ainda sem resultado') }} columns={[
        { title: l('组织', 'Unidade'), dataIndex: 'orgUnitName' }, { title: l('类型', 'Tipo'), dataIndex: 'type', render: type },
        { title: l('上级组织', 'Unidade superior'), dataIndex: 'parentOrgUnitName' }, { title: l('上级类型', 'Tipo superior'), dataIndex: 'parentType', render: type },
        { title: l('允许的上级类型', 'Tipos superiores permitidos'), dataIndex: 'allowedParents', render: types },
      ]} />
    </> : <Alert type="info" showIcon message={l('结构问题检查由拥有全部组织查看权限的总部角色使用。当前仅展示静态规则。', 'A verificação de estrutura é usada por perfis da matriz com acesso a toda a organização. Aqui são exibidas apenas as regras estáticas.')} />}
  </Space></section>;
}
