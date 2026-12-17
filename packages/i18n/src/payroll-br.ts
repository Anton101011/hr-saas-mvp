type UiLocale = 'pt-BR' | 'zh-CN';

const labels: Record<UiLocale, Record<string, string>> = {
  'pt-BR': {
    title: 'Folha de pagamento CLT (Brasil)', legal_note: 'Cálculo com tabelas INSS/IRRF/FGTS vigentes e regras da CCT; confira com a contabilidade antes do primeiro pagamento.',
    tab_runs: 'Folhas mensais', tab_employees: 'Salários e dependentes', tab_tables: 'Tabelas legais',
    period: 'Competência', create_run: 'Nova folha', calculate: 'Calcular', recalculate: 'Recalcular', approve: 'Aprovar e gerar holerites', cancel_run: 'Cancelar folha', open: 'Abrir',
    status_DRAFT: 'Rascunho', status_CALCULATED: 'Calculada', status_APPROVED: 'Aprovada', status_CANCELLED: 'Cancelada',
    employees: 'Colaboradores', gross: 'Proventos', deductions: 'Descontos', net: 'Líquido', inss: 'INSS', irrf: 'IRRF', fgts: 'FGTS', warnings: 'Alertas', with_warnings: 'com alertas',
    missing_salary: '{count} colaborador(es) ativo(s) sem salário cadastrado: {list}', attendance_status: 'Ponto: {status}', no_attendance_period: 'Sem período de ponto do mês: horas extras e faltas não entram.',
    tables_used: 'Tabelas de {date} ({source})', source_DEFAULT: 'padrão do sistema', source_TENANT: 'da empresa', approved_note: 'Holerites gerados; publique-os na lista de lotes para os colaboradores verem.',
    search: 'Buscar', warnings_only: 'Só com alertas', employee: 'Colaborador', lines: 'Verbas', reference: 'Referência', amount: 'Valor', inputs: 'Base de cálculo', hourly_rate: 'Valor hora',
    calculated: 'Folha calculada: {employees} colaboradores em {ms} ms', approved: 'Folha aprovada', cancelled: 'Folha cancelada', saved: 'Salvo',
    salary: 'Salário', salary_type: 'Tipo', MONTHLY: 'Mensalista', HOURLY: 'Horista', monthly_hours: 'Horas/mês', effective_from: 'Vigência', reason: 'Motivo', history: 'Histórico salarial', add_salary: 'Registrar salário',
    hire_date: 'Admissão', no_salary: 'Sem salário', only_missing: 'Só sem salário', profile: 'Dados para a folha', save_profile: 'Salvar dados', dependents: 'Dependentes IRRF', children: 'Filhos (salário-família)', transport_voucher: 'Vale-transporte', voucher_cost: 'Custo mensal do VT', alimony: 'Pensão alimentícia (%)',
    import_salaries: 'Carga de salários em lote', import_hint: 'Uma linha por colaborador: matrícula; vigência (AAAA-MM-DD); MONTHLY ou HOURLY; valor; horas/mês (opcional). Separe por ";" ou tabulação.', validate: 'Validar', import_apply: 'Gravar', import_valid: '{rows} linha(s) válidas', import_done: '{saved} salário(s) gravados', import_errors: 'Corrija as linhas abaixo; nada foi gravado.', row: 'Linha',
    current_tables: 'Tabelas vigentes', defaults: 'Padrão do sistema', overrides: 'Ajustes da empresa', legal_review: 'Revisão', PENDING_COUNSEL: 'Pendente de revisão contábil', CONFIRMED: 'Confirmada', save_override: 'Salvar tabela', tables_json: 'Tabelas (JSON, valores em centavos)', note: 'Observação',
    inss_brackets: 'INSS (até, alíquota)', irrf_brackets: 'IRRF (até, alíquota, parcela a deduzir)', dependent_deduction: 'Dedução por dependente', simplified: 'Desconto simplificado', reduction: 'Redução Lei 15.270', minimum_wage: 'Salário mínimo',
    previous: 'Anterior', next: 'Próxima', page: 'Página {page} de {pages}', empty: 'Nada encontrado', none: '—', confirm_approve: 'Aprovar a folha {period}? Ela não poderá mais ser recalculada.',
    w_NO_ATTENDANCE: 'sem ponto', w_PRORATED_ADMISSION: 'admissão no mês', w_ABSENCES_EXCEED_PAY: 'faltas maiores que os proventos', w_NEGATIVE_NET: 'líquido negativo', w_BELOW_MINIMUM_WAGE: 'abaixo do mínimo', w_SALARY_CHANGED_IN_MONTH: 'salário alterado no mês', w_UNAUTHORIZED_OVERTIME: 'hora extra sem autorização',
    l_SALARIO: 'Salário', l_DSR_HORISTA: 'DSR (horista)', l_HORA_EXTRA: 'Horas extras', l_HORA_EXTRA_FAIXA2: 'Horas extras (2ª faixa)', l_HORA_EXTRA_DSR_FERIADO: 'Horas extras em DSR/feriado', l_ADICIONAL_NOTURNO: 'Adicional noturno', l_DSR_VARIAVEIS: 'DSR sobre variáveis',
    l_SALARIO_FAMILIA: 'Salário-família', l_FALTAS_ATRASOS: 'Faltas e atrasos', l_DSR_PERDIDO: 'DSR perdido', l_INSS: 'INSS', l_IRRF: 'IRRF', l_IRRF_REDUCAO_LEI_15270: 'Redução IRRF (Lei 15.270)', l_PENSAO_ALIMENTICIA: 'Pensão alimentícia', l_VALE_TRANSPORTE: 'Vale-transporte', l_FGTS: 'FGTS (empregador)',
    k_EARNING: 'Provento', k_DEDUCTION: 'Desconto', k_INFO: 'Informativo',
    run_kind: 'Tipo de folha', kind_MONTHLY: 'Mensal', kind_THIRTEENTH_FIRST: '13º — 1ª parcela', kind_THIRTEENTH_SECOND: '13º — 2ª parcela',
    no_first_installment: 'Nenhuma 1ª parcela do 13º aprovada neste ano: a 2ª parcela paga o valor integral.', avos: '{avos}/12 avos', variable_average: 'média de variáveis {amount} ({months} meses)',
    w_HOURLY_13TH_BASE: 'horista: base = valor hora × horas/mês', w_NO_FIRST_INSTALLMENT: 'sem 1ª parcela', w_NO_APPROVED_PAYROLL_FOR_AVERAGE: 'sem folhas aprovadas para média',
    l_DECIMO_TERCEIRO: '13º salário', l_DECIMO_TERCEIRO_MEDIAS: '13º — médias de variáveis', l_DECIMO_TERCEIRO_ADIANTAMENTO: '13º — 1ª parcela', l_DECIMO_TERCEIRO_MEDIAS_ADIANTAMENTO: '13º — médias (1ª parcela)',
    l_DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO: 'Desconto da 1ª parcela', l_INSS_13: 'INSS sobre o 13º', l_IRRF_13: 'IRRF sobre o 13º',
    tab_vacations: 'Férias', vacations: 'Férias', schedule_vacation: 'Programar férias', start_date: 'Início', days: 'Dias de gozo', abono_days: 'Dias vendidos (abono)', absences: 'Faltas injustificadas no período aquisitivo',
    acquisition: 'Período aquisitivo', concession_end: 'Conceder até', entitled: 'Direito', used: 'Usados', balance: 'Saldo', overdue: 'Vencidas', incomplete: 'Em aquisição', payment_date: 'Pagamento até', return_date: 'Retorno',
    vacation_status_CALCULATED: 'Calculada', vacation_status_APPROVED: 'Aprovada', vacation_status_CANCELLED: 'Cancelada', approve_vacation: 'Aprovar e gerar recibo', cancel_vacation: 'Cancelar',
    confirm_vacation: 'Aprovar as férias de {name} ({start} a {end})? O recibo será gerado e os dias entram no ponto como férias.', vacation_created: 'Férias calculadas: líquido {net}', no_hire_date: 'Sem data de admissão: não é possível calcular férias.', upcoming: 'Próximas férias', competences: 'INSS por competência',
    w_ON_VACATION: 'férias no mês', w_HOURLY_VACATION_BASE: 'horista: base = valor hora × horas/mês', w_VACATION_SPANS_MONTHS: 'férias em dois meses', w_PAYMENT_DATE_PASSED: 'prazo de pagamento vencido', w_DOUBLE_PAY: 'em dobro (fora do prazo)', w_OVERLAPS_LEAVE: 'sobrepõe licença', w_IMPORTED_VACATION_NO_AMOUNTS: 'férias importadas sem valores (confira o INSS)',
    import_vacations: 'Carga do histórico de férias', import_vacations_hint: 'Uma linha por registro: matrícula; início do período aquisitivo; início das férias; dias; dias vendidos; faltas; remuneração; INSS (os quatro últimos opcionais). Só matrícula e período aquisitivo = todos os períodos anteriores já quitados no sistema anterior.', import_vacations_done: '{settlements} quitação(ões) e {vacations} férias gravadas', settled: 'Quitado (sistema anterior)', imported: 'Importada', settled_before: 'Quitados antes de {date}',
    l_FERIAS: 'Férias', l_FERIAS_MEDIAS: 'Férias — médias', l_FERIAS_TERCO: '1/3 de férias', l_FERIAS_DOBRO: 'Dobra de férias', l_ABONO_PECUNIARIO: 'Abono pecuniário', l_ABONO_PECUNIARIO_TERCO: '1/3 do abono', l_INSS_FERIAS: 'INSS sobre férias', l_IRRF_FERIAS: 'IRRF sobre férias', l_FERIAS_NO_MES: 'Férias no mês (base INSS)',
  },
  'zh-CN': {
    title: '巴西 CLT 薪酬', legal_note: '按现行 INSS/IRRF/FGTS 税表和工会协议（CCT）规则计算；首次发薪前请会计复核。',
    tab_runs: '月度算薪', tab_employees: '工资与扶养人', tab_tables: '法定税表',
    period: '所属月份', create_run: '新建算薪', calculate: '计算', recalculate: '重新计算', approve: '审批并生成工资条', cancel_run: '作废', open: '查看',
    status_DRAFT: '草稿', status_CALCULATED: '已计算', status_APPROVED: '已审批', status_CANCELLED: '已作废',
    employees: '人数', gross: '应发', deductions: '扣款', net: '实发', inss: 'INSS', irrf: 'IRRF', fgts: 'FGTS', warnings: '提示', with_warnings: '人有提示',
    missing_salary: '{count} 名在职员工没有录入工资：{list}', attendance_status: '考勤：{status}', no_attendance_period: '本月没有考勤结算周期：加班和缺勤不会计入。',
    tables_used: '使用 {date} 起的税表（{source}）', source_DEFAULT: '系统默认', source_TENANT: '公司自定义', approved_note: '工资条已生成；请在下方批次列表中发布，员工才能看到。',
    search: '搜索', warnings_only: '只看有提示的', employee: '员工', lines: '薪资项目', reference: '依据', amount: '金额', inputs: '计算依据', hourly_rate: '时薪',
    calculated: '已计算：{employees} 人，用时 {ms} 毫秒', approved: '已审批', cancelled: '已作废', saved: '已保存',
    salary: '工资', salary_type: '计薪方式', MONTHLY: '月薪', HOURLY: '时薪', monthly_hours: '月标准工时', effective_from: '生效日期', reason: '原因', history: '工资历史', add_salary: '录入工资',
    hire_date: '入职日期', no_salary: '未录工资', only_missing: '只看未录工资', profile: '算薪资料', save_profile: '保存资料', dependents: 'IRRF 扶养人数', children: '子女数（家庭补贴）', transport_voucher: '交通券', voucher_cost: '交通券月成本', alimony: '赡养费（%）',
    import_salaries: '批量导入工资', import_hint: '每行一名员工：工号；生效日期（YYYY-MM-DD）；MONTHLY 或 HOURLY；金额；月工时（可省略）。用";"或 Tab 分隔。', validate: '校验', import_apply: '导入', import_valid: '{rows} 行校验通过', import_done: '已导入 {saved} 条工资', import_errors: '请修正以下行，本次未写入任何数据。', row: '行',
    current_tables: '现行税表', defaults: '系统默认', overrides: '公司自定义', legal_review: '复核', PENDING_COUNSEL: '待会计复核', CONFIRMED: '已确认', save_override: '保存税表', tables_json: '税表（JSON，金额单位：分）', note: '备注',
    inss_brackets: 'INSS（上限，费率）', irrf_brackets: 'IRRF（上限，税率，速算扣除）', dependent_deduction: '每个扶养人扣除', simplified: '简易扣除', reduction: 'Lei 15.270 减免', minimum_wage: '最低工资',
    previous: '上一页', next: '下一页', page: '第 {page}/{pages} 页', empty: '没有数据', none: '—', confirm_approve: '确认审批 {period} 的薪酬？审批后不能再重新计算。',
    w_NO_ATTENDANCE: '无考勤', w_PRORATED_ADMISSION: '当月入职折算', w_ABSENCES_EXCEED_PAY: '缺勤扣款超过应发', w_NEGATIVE_NET: '实发为负', w_BELOW_MINIMUM_WAGE: '低于最低工资', w_SALARY_CHANGED_IN_MONTH: '月中调薪', w_UNAUTHORIZED_OVERTIME: '有未审批加班',
    l_SALARIO: '基本工资', l_DSR_HORISTA: '时薪工休息日工资', l_HORA_EXTRA: '加班费', l_HORA_EXTRA_FAIXA2: '加班费（第二档）', l_HORA_EXTRA_DSR_FERIADO: '休息日/节假日加班费', l_ADICIONAL_NOTURNO: '夜班津贴', l_DSR_VARIAVEIS: '加班与夜班的休息日补偿',
    l_SALARIO_FAMILIA: '家庭补贴', l_FALTAS_ATRASOS: '缺勤与迟到扣款', l_DSR_PERDIDO: '旷工扣休息日工资', l_INSS: 'INSS 社保', l_IRRF: 'IRRF 个税', l_IRRF_REDUCAO_LEI_15270: 'IRRF 减免（Lei 15.270）', l_PENSAO_ALIMENTICIA: '赡养费', l_VALE_TRANSPORTE: '交通券扣款', l_FGTS: 'FGTS（雇主缴纳）',
    k_EARNING: '应发', k_DEDUCTION: '扣款', k_INFO: '仅供参考',
    run_kind: '类型', kind_MONTHLY: '月薪', kind_THIRTEENTH_FIRST: '13 薪第一期', kind_THIRTEENTH_SECOND: '13 薪第二期',
    no_first_installment: '本年度没有已审批的 13 薪第一期：第二期将一次付清全额。', avos: '{avos}/12 个月', variable_average: '浮动工资月均 {amount}（{months} 个月）',
    w_HOURLY_13TH_BASE: '时薪工：按时薪×月工时估算', w_NO_FIRST_INSTALLMENT: '未发第一期', w_NO_APPROVED_PAYROLL_FOR_AVERAGE: '无已审批月薪可算平均',
    l_DECIMO_TERCEIRO: '13 薪', l_DECIMO_TERCEIRO_MEDIAS: '13 薪（加班夜班平均）', l_DECIMO_TERCEIRO_ADIANTAMENTO: '13 薪第一期', l_DECIMO_TERCEIRO_MEDIAS_ADIANTAMENTO: '13 薪第一期（加班夜班平均）',
    l_DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO: '扣回第一期', l_INSS_13: '13 薪 INSS', l_IRRF_13: '13 薪 IRRF（单独计税）',
    tab_vacations: '休假', vacations: '休假', schedule_vacation: '安排休假', start_date: '开始日期', days: '休假天数', abono_days: '折现天数（卖假）', absences: '累积期内无故缺勤天数',
    acquisition: '累积期', concession_end: '最晚休假日', entitled: '应得', used: '已用', balance: '剩余', overdue: '已逾期', incomplete: '累积中', payment_date: '最晚付款日', return_date: '返岗日',
    vacation_status_CALCULATED: '已计算', vacation_status_APPROVED: '已审批', vacation_status_CANCELLED: '已作废', approve_vacation: '审批并生成休假工资单', cancel_vacation: '作废',
    confirm_vacation: '确认审批 {name} 的休假（{start} 至 {end}）？将生成休假工资单，考勤中这些天记为休假。', vacation_created: '休假工资已计算：实发 {net}', no_hire_date: '没有入职日期，无法计算休假。', upcoming: '即将休假', competences: 'INSS 按月份分摊',
    w_ON_VACATION: '当月有休假', w_HOURLY_VACATION_BASE: '时薪工：按时薪×月工时估算', w_VACATION_SPANS_MONTHS: '休假跨月', w_PAYMENT_DATE_PASSED: '已过最晚付款日', w_DOUBLE_PAY: '逾期双倍支付', w_OVERLAPS_LEAVE: '与请假重叠', w_IMPORTED_VACATION_NO_AMOUNTS: '导入的休假没有金额（请核对 INSS）',
    import_vacations: '导入历史休假', import_vacations_hint: '每行一条：工号；累积期开始日；休假开始日；天数；卖假天数；无故缺勤；休假工资；INSS（后四项可省略）。只填工号和累积期开始日 = 此前所有累积期已在旧系统结清。', import_vacations_done: '已写入 {settlements} 条结清、{vacations} 条休假', settled: '已结清（旧系统）', imported: '导入', settled_before: '{date} 之前的累积期已结清',
    l_FERIAS: '休假工资', l_FERIAS_MEDIAS: '休假工资（加班夜班平均）', l_FERIAS_TERCO: '休假 1/3 补贴', l_FERIAS_DOBRO: '逾期休假双倍', l_ABONO_PECUNIARIO: '卖假折现', l_ABONO_PECUNIARIO_TERCO: '卖假 1/3 补贴', l_INSS_FERIAS: '休假 INSS', l_IRRF_FERIAS: '休假 IRRF', l_FERIAS_NO_MES: '当月休假工资（INSS 基数）',
  },
};

export function brPayrollLabel(locale: UiLocale, key: string, values: Record<string, string | number> = {}): string {
  return (labels[locale][key] ?? labels['pt-BR'][key] ?? key).replace(/\{([^}]+)\}/g, (_match, name: string) => String(values[name] ?? ''));
}

/** Formats centavo strings ("1234.56") as Brazilian currency. */
export function formatBrl(value: string | number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}
