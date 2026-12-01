import { useState } from 'react';
import type { MyEmployeeProfileView as MyProfileView } from '@northstar/contracts';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
const statuses: Record<string, string> = { PRE_ONBOARDING: '待入职', ACTIVE: '在职', SUSPENDED: '停职', PENDING_EXIT: '待离职', SEPARATED: '已离职', CANCELLED: '已取消' };
export function MyProfileScreen() {
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const result = useRemote<MyProfileView>('/me/profile');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const profile = result.data?.profile;
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={result.loading} onRefresh={result.reload} />}>
    <Text style={ui.title}>{label('我的个人信息', 'Meu perfil')}</Text><RemoteStatus {...result} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {result.data && <><Text style={ui.subtitle}>{label('查询时间：', 'Consultado em: ')}{new Date(result.data.asOf).toLocaleString(locale)}</Text>{!result.data.linked || !profile ? <Text style={ui.subtitle}>{label('账号尚未绑定员工档案。', 'A conta não está vinculada a um cadastro de colaborador.')}</Text> : <View style={ui.card}>
      <Text style={ui.label}>{profile.employeeNo} · {profile.fullName}</Text><Text style={ui.body}>{label(statuses[profile.status] ?? profile.status, ({ PRE_ONBOARDING: 'Pré-admissão', ACTIVE: 'Ativo', SUSPENDED: 'Suspenso', PENDING_EXIT: 'Desligamento pendente', SEPARATED: 'Desligado', CANCELLED: 'Cancelado' } as Record<string, string>)[profile.status] ?? profile.status)}</Text><Text style={ui.body}>{label('邮箱：', 'E-mail: ')}{profile.email ?? label('未提供', 'Não informado')}</Text><Text style={ui.body}>{label('电话：', 'Telefone: ')}{profile.phone ?? label('未提供', 'Não informado')}</Text><Text style={ui.body}>{label('入职日期：', 'Data de admissão: ')}{profile.hireDate ?? label('未设置', 'Não definida')}</Text>
      <Text style={ui.body}>{label('当前组织：', 'Organização atual: ')}{profile.organization?.name ?? label('无有效组织定义', 'Sem organização válida')}</Text><Text style={ui.body}>{label('当前岗位：', 'Cargo atual: ')}{profile.position?.title ?? label('无有效岗位定义', 'Sem cargo válido')} · {label('职级：', 'Nível: ')}{profile.position?.grade?.name ?? label('未设置', 'Não definido')}</Text>
      <Text style={ui.subtitle}>{label('下方分享仅包含工号、姓名、组织岗位和状态摘要，不是完整档案文件下载。', 'O compartilhamento abaixo contém apenas número, nome, organização, cargo e status; não é o download do cadastro completo.')}</Text>
      <Action title={label('分享个人信息摘要', 'Compartilhar resumo do perfil')} secondary disabled={busy} onPress={async () => {
        if (busy) return; setBusy(true); setError('');
        try { await Share.share({ message: locale === 'pt-BR' ? ['Resumo do perfil', `${profile.employeeNo} · ${profile.fullName}`, `Status: ${({ PRE_ONBOARDING: 'Pré-admissão', ACTIVE: 'Ativo', SUSPENDED: 'Suspenso', PENDING_EXIT: 'Desligamento pendente', SEPARATED: 'Desligado', CANCELLED: 'Cancelado' } as Record<string, string>)[profile.status] ?? profile.status}`, `Organização: ${profile.organization?.name ?? 'Sem organização válida'}`, `Cargo: ${profile.position?.title ?? 'Sem cargo válido'}`, 'Este é apenas um resumo, não o cadastro completo.'].join('\n') : ['个人信息摘要', `${profile.employeeNo} · ${profile.fullName}`, `状态：${statuses[profile.status] ?? profile.status}`, `组织：${profile.organization?.name ?? '无有效组织定义'}`, `岗位：${profile.position?.title ?? '无有效岗位定义'}`, '仅为摘要，不是完整档案文件。'].join('\n') }); }
        catch (failure) { setError(failure instanceof Error ? failure.message : label('分享失败，请重试', 'Falha ao compartilhar. Tente novamente.')); }
        finally { setBusy(false); }
      }} />
    </View>}</>}
  </ScrollView>;
}
