import { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

type Goal = { id:string; title:string; target:string; weight:number; selfResult:string|null; managerResult:string|null; version:number };
type Review = { id:string; status:string; version:number; selfSummary:string|null; managerSummary:string|null; managerScore:string|number|null; appealNote:string|null; appealOutcome:string|null; appealResolutionNote:string|null; cycle:{name:string;status:string}; goals:Goal[] };
export function PerformanceScreen(){
 const {api,context}=useSession();const{locale}=useLocale();const label=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;const[busy,setBusy]=useState(false),[error,setError]=useState(''),[summary,setSummary]=useState(''),[appeal,setAppeal]=useState(''),[goalResults,setGoalResults]=useState<Record<string,string>>({});
 const allowed=!!context?.permissionCodes.includes('performance.read_self');const reviews=useRemote<Review[]>(allowed?'/performance/reviews/mine':null);
 const run=async(work:()=>Promise<unknown>)=>{if(!api||busy)return;setBusy(true);setError('');try{await work();reviews.reload();}catch(e){setError(e instanceof Error?e.message:label('操作失败，请重试。','Falha na operação. Tente novamente.'));}finally{setBusy(false);}};
 const post=(path:string,body:unknown)=>run(()=>api!.request(path,{method:'POST',body:JSON.stringify(body)}));
 const patch=(path:string,body:unknown)=>run(()=>api!.request(path,{method:'PATCH',body:JSON.stringify(body)}));
 return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={reviews.loading} onRefresh={reviews.reload}/> }>
  <Text style={ui.title}>{label('我的绩效评审','Minhas avaliações de desempenho')}</Text><Text style={ui.subtitle}>{label('查看目标、自评和主管反馈，确认或提交申诉。评分不会自动改变薪酬或作出人事决定。','Consulte objetivos, autoavaliação e feedback da liderança; confirme a avaliação ou envie um recurso. A pontuação não altera automaticamente remuneração nem decisões de pessoal.')}</Text>
  {!allowed?<Text style={ui.subtitle}>{label('当前账号未开通绩效查看权限。','Esta conta não tem permissão para consultar avaliações.')}</Text>:<><Action title={label('刷新评审','Atualizar avaliações')} secondary disabled={busy||reviews.loading} onPress={reviews.reload}/><RemoteStatus {...reviews} reload={reviews.reload}/>{!!error&&<Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
   {reviews.data?.map(review=><View style={ui.card} key={review.id}><Text style={ui.label}>{review.cycle.name} · {review.status}</Text>
    {review.goals.map(goal=><View key={goal.id} style={ui.card}><Text style={ui.label}>{goal.title} · {label('权重','Peso')} {goal.weight}%</Text><Text style={ui.body}>{goal.target}</Text>{!!goal.managerResult&&<Text style={ui.subtitle}>{label('主管结果：','Resultado da liderança: ')}{goal.managerResult}</Text>}{review.status==='DRAFT'&&<><TextInput value={goalResults[goal.id]??goal.selfResult??''} onChangeText={value=>setGoalResults(prev=>({...prev,[goal.id]:value}))} multiline placeholder={label('填写目标结果','Informe o resultado do objetivo')} style={ui.input}/><Action title={label('保存目标结果','Salvar resultado')} secondary disabled={busy||!(goalResults[goal.id]??goal.selfResult)?.trim()} onPress={()=>patch(`/performance/goals/${goal.id}/self-result`,{expectedVersion:goal.version,result:goalResults[goal.id]??goal.selfResult})}/></>}</View>)}
    {review.status==='DRAFT'&&<><TextInput value={summary} onChangeText={setSummary} multiline maxLength={4000} placeholder={label('填写自评总结','Escreva sua autoavaliação')} style={ui.input}/><Action title={label('提交自评','Enviar autoavaliação')} disabled={busy||!summary.trim()} onPress={()=>post(`/performance/reviews/${review.id}/self-submit`,{expectedVersion:review.version,summary})}/></>}
    {!!review.selfSummary&&<Text style={ui.body}>{label('自评：','Autoavaliação: ')}{review.selfSummary}</Text>}{!!review.managerSummary&&<Text style={ui.body}>{label('主管评语：','Feedback da liderança: ')}{review.managerSummary}</Text>}{review.managerScore!==null&&<Text style={ui.label}>{label('评分：','Nota: ')}{review.managerScore} / 5</Text>}
    {review.status==='MANAGER_SUBMITTED'&&<><Action title={label('确认评审','Confirmar avaliação')} disabled={busy} onPress={()=>post(`/performance/reviews/${review.id}/respond`,{expectedVersion:review.version,status:'ACKNOWLEDGED'})}/><TextInput value={appeal} onChangeText={setAppeal} maxLength={2000} multiline placeholder={label('申诉理由（至少3个字符）','Motivo do recurso (mínimo 3 caracteres)')} style={ui.input}/><Action title={label('提交申诉','Enviar recurso')} secondary disabled={busy||appeal.trim().length<3} onPress={()=>post(`/performance/reviews/${review.id}/respond`,{expectedVersion:review.version,status:'APPEALED',note:appeal})}/></>}
    {!!review.appealNote&&<Text style={ui.body}>{label('申诉理由：','Motivo do recurso: ')}{review.appealNote}</Text>}{!!review.appealOutcome&&<Text style={ui.body}>{label('申诉结论：','Resultado do recurso: ')}{review.appealOutcome} · {review.appealResolutionNote}</Text>}
   </View>)}{reviews.data?.length===0&&<Text style={ui.subtitle}>{label('暂无绩效评审。','Nenhuma avaliação de desempenho.')}</Text>}</>}
 </ScrollView>;
}
