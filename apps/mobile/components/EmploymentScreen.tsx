import { useState } from 'react';
import { EmployeeChangeRequests } from './EmployeeChangeRequests';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import type { EmploymentSnapshot } from '@northstar/contracts';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

export function EmploymentScreen() {
  const [draft, setDraft] = useState('');
  const [asOf, setAsOf] = useState('');
  const [queryError, setQueryError] = useState('');
  const remote = useRemote<EmploymentSnapshot>(`/me/employment${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}`);
  const { context } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const queryHistory = () => {
    const value = draft.trim(), date = new Date(value);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime())) { setQueryError(label('请输入本地时间，例如 2026-10-27T09:00', 'Informe a hora local, por exemplo, 2026-10-27T09:00')); return; }
    const [year, month, day, hour, minute] = value.split(/\D/).map(Number);
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) { setQueryError(label('日期或时间不存在，请重新输入', 'Data ou hora inválida. Informe novamente.')); return; }
    setQueryError(''); setAsOf(date.toISOString());
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={remote.loading} onRefresh={remote.reload} />}>
    <Text style={ui.title}>{label('我的任职', 'Meu vínculo empregatício')}</Text>
    {(context?.permissionCodes.includes('employees.transfer') || context?.permissionCodes.includes('employees.separate')) && <EmployeeChangeRequests />}
    <View style={ui.card}><Text style={ui.label}>{label('按时点查询任职', 'Consultar vínculo em uma data')}</Text><TextInput accessibilityLabel={label('任职查询时点，本地时间', 'Data e hora local da consulta')} autoCapitalize="none" style={ui.input} placeholder={label('2026-10-27T09:00（本地时间）', '2026-10-27T09:00 (hora local)')} value={draft} onChangeText={setDraft} /><View style={ui.row}><Action title={label('查询该时点', 'Consultar data')} secondary onPress={queryHistory} disabled={remote.loading} /><Action title={label('返回当前', 'Voltar ao atual')} secondary onPress={() => { setAsOf(''); setDraft(''); setQueryError(''); }} /></View>{!!queryError && <Text accessibilityRole="alert" style={ui.error}>{queryError}</Text>}</View>
    <RemoteStatus {...remote} />
    {remote.data && <Text style={ui.subtitle}>{label('查询时点：', 'Consultado em: ')}{new Date(remote.data.asOf).toLocaleString(locale)}</Text>}
    {remote.data && !remote.data.employee && <Text style={ui.subtitle}>{label('账号尚未关联员工档案，请联系 HR。管理账号也可使用组织与审批功能。', 'A conta não está vinculada a um cadastro de colaborador. Fale com o RH. Contas administrativas também podem acessar organização e aprovações.')}</Text>}
    {remote.data?.employee && <>
      <View style={ui.card}><Text style={ui.label}>{remote.data.employee.fullName}</Text><Text style={ui.body}>{label('工号', 'Matrícula')} {remote.data.employee.employeeNo}</Text><Text style={ui.body}>{label('组织路径（当前组织树）：', 'Caminho organizacional (estrutura atual): ')}{remote.data.organizationPath.map(unit => unit.name).join(' › ') || label('无可用主岗路径', 'Sem caminho de cargo principal')}</Text><Text style={ui.subtitle}>{label('当前档案直属上级：', 'Gestor direto no cadastro atual: ')}{remote.data.employee.supervisor?.displayName || label('未指定', 'Não definido')}</Text></View>
      <Text style={ui.section}>{asOf ? label('该时点主岗与兼岗', 'Cargos na data consultada') : label('当前主岗与兼岗', 'Cargos atuais')}</Text>
      {remote.data.assignments.length === 0 && <Text style={ui.subtitle}>{label(`此时点没有可回溯的任岗记录，请 HR 核对。当前档案职位为 ${remote.data.employee.position.title}；迁移前记录可能未留存。`, `Não há atribuições históricas para esta data. Peça ao RH para verificar. O cargo atual é ${remote.data.employee.position.title}; registros anteriores à migração podem não estar disponíveis.`)}</Text>}
      {remote.data.assignments.map(item => <View key={item.id} style={ui.card}>
        <Text style={ui.label}>{item.kind === 'PRIMARY' ? label('主岗', 'Principal') : label('兼岗', 'Secundário')} · {item.position?.title || label('职位版本不可用', 'Versão do cargo indisponível')}</Text><Text style={ui.body}>{item.position?.orgUnit.name}</Text>
        {item.positionHistoryAvailable === false && <Text style={ui.subtitle}>{label('该时点尚无此职位的定义基线，不使用当前名称替代历史。', 'Não havia uma definição-base deste cargo naquela data; o nome atual não é usado como substituto histórico.')}</Text>}
        <Text style={ui.subtitle}>{label('职务：', 'Função: ')}{item.position?.job?.title || label('未关联职务模板', 'Sem modelo de função vinculado')}</Text><Text style={ui.body}>{label('工作量', 'Carga')} {Number(item.workloadFte).toFixed(3)} FTE · {label('占编', 'HC')} {item.hcUnits}</Text>
        <Text style={ui.subtitle}>{new Date(item.validFrom).toLocaleString(locale)} {label('起', 'a partir de ')}{item.validTo ? `${new Date(item.validTo).toLocaleString(locale)} ${label('结束', 'até')}` : label('持续有效', 'vigente')}</Text>
        {(item.reporting ?? []).map((line, index) => <View key={`${line.type}-${line.targetPositionId}-${index}`}><Text style={ui.body}>{({ SOLID: label('实线汇报', 'Reporte direto'), DOTTED: label('虚线汇报', 'Reporte pontilhado'), PROJECT: label('项目汇报', 'Reporte de projeto') })[line.type]}：{line.targetPositionTitle}</Text><Text style={ui.subtitle}>{line.holders.map(holder => `${holder.fullName}${holder.status === 'PRE_ONBOARDING' ? label('（待入职）', ' (pré-admissão)') : ''}`).join('、') || label('职位暂空缺', 'Cargo vago')} · {line.source === 'ASSIGNMENT' ? label('个人任岗例外', 'Exceção individual de atribuição') : label('职位默认关系', 'Relação padrão do cargo')}{line.contextLabel ? ` · ${line.contextLabel}` : ''}</Text></View>)}
      </View>)}
      <Text style={ui.subtitle}>{label('该时点总工作量：', 'Carga total na data consultada: ')}{(remote.data.totalWorkloadFte ?? 0).toFixed(3)} FTE。{label('组织路径与员工档案信息使用当前主数据；职位/职务名称按查询时点解析。', 'Caminho organizacional e dados cadastrais usam dados atuais; nomes dos cargos e funções são resolvidos na data consultada.')}</Text>
    </>}
    <Text style={ui.section}>{label('当前角色来源（与历史查询无关）', 'Origem das funções atuais (independente da consulta histórica)')}</Text>{context?.grants.map((grant, index) => <View key={`${grant.sourceId}-${index}`} style={ui.card}><Text style={ui.label}>{grant.roleCode}</Text><Text style={ui.subtitle}>{grant.source === 'POSITION' ? label('随当前有效任岗自动带出', 'Concedida pela atribuição atual válida') : label('管理员直接分配', 'Concedida diretamente por um administrador')}</Text></View>)}
    <Text style={ui.subtitle}>{label('历史查询不会恢复历史权限；兼岗带权须显式配置，虚线关系不自动授予管理权限。', 'A consulta histórica não restaura permissões antigas. Permissões em cargos secundários exigem configuração explícita; relações pontilhadas não concedem acesso administrativo automaticamente.')}</Text>
  </ScrollView>;
}
