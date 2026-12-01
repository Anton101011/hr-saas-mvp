import { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import type { HCBudget, HCRequest } from '@northstar/contracts';
import { useSession } from '../src/session';
import { useRemote } from '../src/use-remote';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
const statuses: Record<string,[string,string]> = { DRAFT:['草稿','Rascunho'],PENDING:['待审批','Pendente'],APPROVED:['已通过','Aprovado'],REJECTED:['已驳回','Rejeitado'],WITHDRAWN:['已撤回','Retirado'] };
export function HeadcountScreen() {
  const { context, api } = useSession();
  const { locale } = useLocale(); const pt = locale === 'pt-BR'; const label = (zh:string, ptText:string) => pt ? ptText : zh; const statusLabel = (value:string) => statuses[value]?.[pt ? 1 : 0] ?? value;
  const canRead=!!context?.permissionCodes.includes('hc.read'),canCreate=!!context?.permissionCodes.includes('hc.create'),canSubmit=!!context?.permissionCodes.includes('hc.submit');
  const budgets=useRemote<HCBudget[]>(canRead?'/hc-budgets':null);
  const [page,setPage]=useState(1);
  const requests=useRemote<{items:HCRequest[];total:number}>(canRead?`/hc-requests?page=${page}`:null);
  const [selected,setSelected]=useState(''),[count,setCount]=useState('1'),[date,setDate]=useState(''),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const budget=budgets.data?.find(b=>b.id===selected);
  const refresh=()=>{budgets.reload();requests.reload();};
  const act=async(work:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setMessage('');try{await work();refresh();setMessage(label('操作成功，列表已刷新。','Operação concluída; lista atualizada.'));}catch(error){setMessage(error instanceof Error?error.message:label('操作失败','Falha na operação'));}finally{setBusy(false);}};
  const save=()=>act(async()=>{
    if(!api||!budget)return;
    const amount=Number(count);
    if(!Number.isInteger(amount)||amount<1||amount>(budget.remainingCount??0))throw Error(label('申请人数必须为正整数且不超过可用名额','A quantidade solicitada deve ser um número inteiro positivo e não pode exceder as vagas disponíveis'));
    const parsed=new Date(`${date}T00:00:00.000Z`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||parsed.getUTCFullYear()!==budget.fiscalYear)throw Error(label('请填写预算年度内的有效日期，格式 YYYY-MM-DD','Informe uma data válida no exercício orçamentário, no formato AAAA-MM-DD'));
    if(!reason.trim())throw Error(label('请填写申请原因','Informe o motivo da solicitação'));
    await api.request('/hc-requests',{method:'POST',body:JSON.stringify({budgetId:budget.id,orgUnitId:budget.orgUnitId,positionId:budget.positionId,requestedCount:amount,neededBy:date,reason:reason.trim()})});
    setReason('');setSelected('');setCount('1');setPage(1);
  });
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={budgets.loading||requests.loading} onRefresh={refresh}/>}>
    <Text style={ui.title}>{label('HC 与预算申请','Solicitação de quadro e orçamento')}</Text><Text style={ui.subtitle}>{label('在核定编制内申请用人名额，与 Web 同步。草稿不预占，提交时再次校验；不增加编制上限。','Solicite vagas dentro do quadro aprovado, sincronizado com a Web. Rascunhos não reservam vagas; os limites são revalidados no envio e não são ampliados.')}</Text>
    {!canRead?<Text style={ui.subtitle}>{label('当前账号未获 HC 查看权限，请由管理员配置角色与组织范围。','Esta conta não tem permissão para consultar o quadro. Peça ao administrador para configurar função e escopo organizacional.')}</Text>:<><RemoteStatus {...budgets}/><RemoteStatus {...requests}/>
    <Text style={ui.section}>{label('可申请预算','Orçamentos disponíveis')}</Text>{budgets.data?.map(b=><View key={b.id} style={ui.card}><Text style={ui.label}>{b.orgUnit.name} · {b.position.title}</Text><Text style={ui.body}>{b.fiscalYear} · {label('计划','Planejado')} {b.plannedCount} · {label('占用/预留','Ocupado/reservado')} {b.occupiedCount??'—'} · {label('可申请','Disponível')} {b.remainingCount??'—'}</Text>{canCreate&&<Action title={selected===b.id?label('已选择','Selecionado'):label('申请此预算','Solicitar neste orçamento')} secondary={selected!==b.id} disabled={busy||(b.remainingCount??0)<1} onPress={()=>{setSelected(b.id);setDate(`${b.fiscalYear}-12-01`);setMessage('');}}/>}</View>)}{budgets.data?.length===0&&<Text style={ui.subtitle}>{label('暂无获授权的年度预算。','Nenhum orçamento anual autorizado.')}</Text>}
    {budget&&canCreate&&<View style={ui.card}><Text style={ui.label}>{label('新建申请 · ','Nova solicitação · ')}{budget.position.title}</Text><Text style={ui.subtitle}>{label('申请人数','Quantidade')}</Text><TextInput accessibilityLabel={label('HC申请人数','Quantidade de vagas')} style={ui.input} value={count} onChangeText={setCount} keyboardType="number-pad" editable={!busy}/><Text style={ui.subtitle}>{label('期望到岗日期','Data desejada para admissão')}</Text><TextInput accessibilityLabel={label('期望到岗日期','Data desejada para admissão')} placeholder="YYYY-MM-DD" style={ui.input} value={date} onChangeText={setDate} editable={!busy}/><Text style={ui.subtitle}>{label('申请原因','Motivo da solicitação')}</Text><TextInput accessibilityLabel={label('HC申请原因','Motivo da solicitação de vagas')} style={ui.input} value={reason} onChangeText={setReason} multiline maxLength={1000} editable={!busy}/><Action title={busy?label('正在保存…','Salvando…'):label('保存草稿','Salvar rascunho')} onPress={save} disabled={busy}/><Action title={label('取消填写','Cancelar')} secondary onPress={()=>setSelected('')} disabled={busy}/></View>}
    <Text style={ui.section}>{label('申请记录','Histórico de solicitações')}</Text>{requests.data?.items.map(item=><View key={item.id} style={ui.card}><Text style={ui.label}>{item.requestNo} · {statusLabel(item.status)}</Text><Text style={ui.body}>{item.orgUnit.name} · {item.position.title} · {item.requestedCount} {label('人','vagas')}</Text><Text style={ui.subtitle}>{label('期望到岗 ','Admissão desejada: ')}{item.neededBy.slice(0,10)}</Text><Text style={ui.body}>{item.reason}</Text>{item.status==='DRAFT'&&canSubmit&&item.requesterUserId===context?.user.id&&<Action title={label('提交审批','Enviar para aprovação')} disabled={busy} onPress={()=>act(()=>api!.request(`/hc-requests/${item.id}/submit`,{method:'POST'}))}/>}</View>)}
    {requests.data?.items.length===0&&<Text style={ui.subtitle}>{label('暂无申请记录。','Nenhuma solicitação.')}</Text>}<View style={ui.row}><Action title={label('上一页','Anterior')} secondary disabled={page===1||busy||requests.loading} onPress={()=>setPage(p=>p-1)}/><Text style={ui.subtitle}>{label(`第 ${page} 页`,`Página ${page}`)}</Text><Action title={label('下一页','Próxima')} secondary disabled={busy||requests.loading||page*20>=(requests.data?.total??0)} onPress={()=>setPage(p=>p+1)}/></View></>}
    {!!message&&<Text accessibilityRole="alert" style={ui.subtitle}>{message}</Text>}
  </ScrollView>;
}
