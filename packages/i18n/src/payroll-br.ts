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
  },
};

export function brPayrollLabel(locale: UiLocale, key: string, values: Record<string, string | number> = {}): string {
  return (labels[locale][key] ?? labels['pt-BR'][key] ?? key).replace(/\{([^}]+)\}/g, (_match, name: string) => String(values[name] ?? ''));
}

/** Formats centavo strings ("1234.56") as Brazilian currency. */
export function formatBrl(value: string | number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}
