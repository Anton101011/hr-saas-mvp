type UiLocale = 'pt-BR' | 'zh-CN';

const labels: Record<UiLocale, Record<string, string>> = {
  'pt-BR': {
    workspace: 'Espaço da folha de pagamento', title: 'Folha e resultados salariais', refresh: 'Atualizar', read_only: 'Este módulo recebe somente resultados calculados externamente. O valor líquido vem de net_amount; os itens são exibidos sem serem somados.',
    import: 'Importar resultados da folha', import_help: 'O Excel deve conter employee_no, period, currency e net_amount. Colunas adicionais serão exibidas como itens. Limite de 500 linhas; fórmulas não são permitidas.', choose_file: 'Selecionar planilha .xlsx', invalid_file: 'Selecione um arquivo .xlsx de até 10 MB.', sheet_error: 'Não foi possível ler a planilha.', employee_count: 'funcionário(s)', validate_preview: 'Validar e pré-visualizar', preview_updated: 'Pré-visualização atualizada.', imported: 'Resultados importados; ainda não publicados.', preview_ok: 'Validação aprovada: {count} linha(s)', preview_error: 'Validação falhou: {count} problema(s); nenhum dado foi gravado', row: 'Linha {row}', confirm_import: 'Confirmar importação',
    batches: 'Lotes da folha', reading_batches: 'Carregando lotes…', publish_slips: 'Publicar demonstrativos', batch_detail: 'Detalhes do lote', organization_missing: 'Organização não registrada', position_missing: 'Cargo não registrado', net_amount: 'Líquido', details_not_summed: 'itens não são somados', personal_slips: 'Meus demonstrativos', unlinked: 'A conta ainda não está vinculada ao cadastro de colaborador; não é possível consultar seus demonstrativos.', download: 'Baixar demonstrativo', downloaded: 'Demonstrativo baixado.', no_slips: 'Nenhum demonstrativo publicado.', no_permission: 'Esta conta não tem permissão para consultar resultados da folha.', failure: 'Falha na operação. Atualize e tente novamente.',
    imported_status: 'Importado', published_status: 'Publicado', cancelled_status: 'Cancelado', draft_status: 'Rascunho', published: 'Lote publicado.', pending: 'Pendente', approved: 'Aprovado', rejected: 'Rejeitado',
    previous_page: 'Página anterior', next_page: 'Próxima página', page_position: 'Página {page} de {total}',
    salary_requests: 'Solicitações de alteração salarial', salary_help: 'A alteração salarial exige aprovação separada. A aprovação registra o resultado, sem alterar o razão salarial ou demonstrativos já publicados.', employee: 'Colaborador', select_employee: 'Selecione um colaborador', old_amount: 'Valor salarial anterior', new_amount: 'Novo valor solicitado', currency: 'Moeda', effective_date: 'Data de vigência', reason: 'Motivo da solicitação', submit_salary: 'Enviar para aprovação', salary_submitted: 'Solicitação de alteração salarial enviada.', reading_salary: 'Carregando solicitações salariais…', salary_record: 'Registro de alteração salarial', original_amount: 'Valor original declarado', requested_amount: 'Valor solicitado', withdraw: 'Retirar solicitação', salary_withdrawn: 'Solicitação retirada.', no_salary: 'Nenhuma solicitação de alteração salarial.', salary_failure: 'Falha na alteração salarial. Atualize e tente novamente.',
  },
  'zh-CN': {
    workspace: '工资单工作区', title: '工资单与薪酬结果', refresh: '刷新', read_only: '本模块只接收外部已计算结果。实发金额以 net_amount 为准，明细仅展示，不会相加推算。',
    import: '导入工资结果', import_help: 'Excel 必须含 employee_no、period、currency、net_amount；附加列作为明细展示。最多500行，禁止公式。', choose_file: '选择 .xlsx 工资表', invalid_file: '请选择不超过10MB的 .xlsx 文件。', sheet_error: '工资表无法读取。', employee_count: '名员工', validate_preview: '校验并预览', preview_updated: '校验预览已更新。', imported: '工资结果已导入，尚未发布。', preview_ok: '校验通过：{count}行', preview_error: '校验失败：{count}项，未写入任何数据', row: '第{row}行', confirm_import: '确认导入',
    batches: '工资批次', reading_batches: '正在读取批次…', publish_slips: '发布工资单', batch_detail: '批次明细', organization_missing: '组织未记录', position_missing: '岗位未记录', net_amount: '实发', details_not_summed: '明细不参与求和', personal_slips: '我的工资单', unlinked: '账号尚未绑定员工档案，暂无法查看本人工资单。', download: '下载工资单', downloaded: '工资单已下载。', no_slips: '暂无已发布工资单。', no_permission: '当前账号没有薪酬结果访问权限。', failure: '操作失败，请刷新重试。',
    imported_status: '待发布', published_status: '已发布', cancelled_status: '已取消', draft_status: '草稿', published: '工资单已发布。', pending: '待审批', approved: '已批准', rejected: '已驳回',
    previous_page: '上一页', next_page: '下一页', page_position: '第 {page} 页，共 {total} 页',
    salary_requests: '调薪申请', salary_help: '调薪需单独审批。批准只记录审批结果，不改工资台账，也不修改已发布工资单。', employee: '员工', select_employee: '选择员工', old_amount: '申报调前金额', new_amount: '申请金额', currency: '币种', effective_date: '生效日期', reason: '申请原因', submit_salary: '提交调薪审批', salary_submitted: '调薪申请已提交审批。', reading_salary: '正在读取调薪记录…', salary_record: '调薪申请记录', original_amount: '申报原金额', requested_amount: '申请金额', withdraw: '撤回申请', salary_withdrawn: '调薪申请已撤回。', no_salary: '暂无调薪申请。', salary_failure: '调薪操作失败，请刷新重试。',
  },
};

export function payrollLabel(locale: UiLocale, key: string, values: Record<string, string | number> = {}) {
  return (labels[locale][key] ?? key).replace(/\{([^}]+)\}/g, (_match, name: string) => String(values[name] ?? ''));
}

export function payrollStatus(locale: UiLocale, status: string) {
  const key = ({ IMPORTED: 'imported_status', PUBLISHED: 'published_status', CANCELLED: 'cancelled_status', DRAFT: 'draft_status', PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' } as Record<string, string>)[status];
  return key ? payrollLabel(locale, key) : status;
}
