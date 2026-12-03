type UiLocale = 'pt-BR' | 'zh-CN';

const labels: Record<UiLocale, Record<string, string>> = {
  'pt-BR': {
    'business.HC_REQUEST': 'Solicitação de quadro', 'business.LEAVE_REQUEST': 'Licença', 'business.ATTENDANCE_CORRECTION': 'Correção de ponto', 'business.SALARY_CHANGE': 'Alteração salarial', 'business.EMPLOYEE_TRANSFER': 'Transferência', 'business.EMPLOYEE_SEPARATION': 'Desligamento', 'business.LEARNING_NOMINATION': 'Indicação para aprendizagem',
    'status.PENDING': 'Pendente', 'status.APPROVED': 'Aprovado', 'status.REJECTED': 'Rejeitado', 'status.SKIPPED': 'Ignorado',
    title: 'Aprovações atribuídas a mim', status: 'Status da tarefa de aprovação', no_permission: 'Esta conta não tem permissão para consultar tarefas pendentes.', loading: 'Carregando…',
    type: 'Tipo de processo', submitted: 'Enviado em', step: 'Etapa de aprovação', state: 'Status', actions: 'Ações', details: 'Ver detalhes', empty: 'Nenhuma tarefa com este status.',
    detail: 'Detalhes da aprovação', close: 'Fechar detalhes', loading_detail: 'Carregando solicitação…', requester: 'Solicitante', completed: 'Esta tarefa foi concluída; somente consulta disponível.',
    transfer_note: 'A aprovação executa a alteração imediatamente; o vínculo do colaborador permanece inalterado durante a solicitação.', approval_note: 'Comentário da aprovação', approve: 'Aprovar solicitação', reject: 'Rejeitar solicitação', dash: '—',
    'field.requestNo': 'Número da solicitação', 'field.requestedCount': 'Quantidade solicitada', 'field.reason': 'Motivo', 'field.neededBy': 'Data desejada de início', 'field.orgUnit': 'Organização', 'field.position': 'Cargo', 'field.startAt': 'Início', 'field.endAt': 'Fim', 'field.leaveType': 'Tipo de licença', 'field.requestedAt': 'Horário corrigido', 'field.oldAmount': 'Valor anterior', 'field.newAmount': 'Novo valor', 'field.currency': 'Moeda', 'field.effectiveOn': 'Data de vigência', 'field.employeeNo': 'Matrícula', 'field.employeeName': 'Pessoa indicada', 'field.courseTitle': 'Curso', 'field.courseVersion': 'Versão do curso', 'field.dueDate': 'Prazo', 'field.rationale': 'Justificativa',
  },
  'zh-CN': {
    'business.HC_REQUEST': '编制申请', 'business.LEAVE_REQUEST': '请假', 'business.ATTENDANCE_CORRECTION': '补卡', 'business.SALARY_CHANGE': '调薪', 'business.EMPLOYEE_TRANSFER': '调岗', 'business.EMPLOYEE_SEPARATION': '离职', 'business.LEARNING_NOMINATION': '学习提名',
    'status.PENDING': '待审批', 'status.APPROVED': '已批准', 'status.REJECTED': '已驳回', 'status.SKIPPED': '已跳过',
    title: '分配给我的审批', status: '审批任务状态', no_permission: '当前账号没有待办查看权限。', loading: '正在加载…',
    type: '业务类型', submitted: '提交时间', step: '审批节点', state: '状态', actions: '操作', details: '查看详情', empty: '没有此状态的审批任务。',
    detail: '审批详情', close: '关闭详情', loading_detail: '正在加载申请详情…', requester: '申请人', completed: '此任务已完成，当前仅查看。',
    transfer_note: '批准后立即执行异动；申请期间员工任职不变。', approval_note: '审批意见', approve: '批准申请', reject: '驳回申请', dash: '—',
    'field.requestNo': '申请单号', 'field.requestedCount': '需求人数', 'field.reason': '申请原因', 'field.neededBy': '期望到岗', 'field.orgUnit': '组织', 'field.position': '职位', 'field.startAt': '开始时间', 'field.endAt': '结束时间', 'field.leaveType': '假期类型', 'field.requestedAt': '补卡时间', 'field.oldAmount': '调整前金额', 'field.newAmount': '调整后金额', 'field.currency': '币种', 'field.effectiveOn': '生效日期', 'field.employeeNo': '员工编号', 'field.employeeName': '提名员工', 'field.courseTitle': '课程', 'field.courseVersion': '课程版本', 'field.dueDate': '截止日期', 'field.rationale': '提名理由',
  },
};

export function approvalLabel(locale: UiLocale, key: string) {
  return labels[locale][key] ?? key;
}
