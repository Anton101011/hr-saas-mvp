type UiLocale = 'pt-BR' | 'zh-CN';

const labels: Record<UiLocale, Record<string, string>> = {
  'pt-BR': {
    title: 'Ponto eletrônico (REP-P)', legal_note: 'Registro conforme Portaria MTP 671/2021: marcações originais são imutáveis; ajustes e desconsiderações ficam registrados com justificativa. Parâmetros legais pendentes de validação jurídica estão sinalizados.',
    tab_days: 'Espelho de ponto', tab_marks: 'Marcações', tab_roster: 'Escala', tab_shifts: 'Turnos', tab_sites: 'Locais', tab_profiles: 'Colaboradores', tab_periods: 'Fechamento', tab_holidays: 'Feriados', tab_rules: 'Regras CLT', tab_clocks: 'REP-P e AFD',
    from: 'De', to: 'Até', employee: 'Colaborador', search: 'Buscar', status: 'Situação', all: 'Todas', save: 'Salvar', create: 'Criar', edit: 'Editar', cancel: 'Cancelar', loading: 'Carregando…', empty: 'Nenhum registro.', saved: 'Salvo.', reason: 'Justificativa', actions: 'Ações', code: 'Código', name: 'Nome', active: 'Ativo', yes: 'Sim', no: 'Não', page: 'Página {page} de {pages}', previous: 'Anterior', next: 'Próxima',
    date: 'Data', day_type: 'Tipo do dia', shift: 'Turno', scheduled: 'Previsto', worked: 'Trabalhado', break: 'Intervalo', night: 'Noturno (reduzido)', late: 'Atraso', early_leave: 'Saída antecipada', overtime: 'Hora extra', absence: 'Falta', rest_work: 'Trabalho em descanso/feriado', interjornada: 'Déficit interjornada', suppressed_break: 'Intervalo suprimido', marks: 'Marcações', violations: 'Ocorrências', locked: 'Fechado',
    status_NORMAL: 'Normal', status_IRREGULAR: 'Irregular', status_ABSENT: 'Falta', status_MISSING_MARK: 'Marcação ímpar', status_REST: 'Descanso', status_HOLIDAY: 'Feriado', status_LEAVE: 'Afastamento', status_UNSCHEDULED: 'Sem escala',
    day_WORK: 'Trabalho', day_REST: 'Folga', day_DSR: 'DSR', day_HOLIDAY: 'Feriado', day_COMPENSATION: 'Compensação',
    v_INTERJORNADA: 'Interjornada < 11h', v_INTRAJORNADA: 'Intervalo insuficiente', v_EXCESS_OVERTIME: 'Hora extra acima de 2h', v_ODD_MARKS: 'Marcação ímpar', v_WORK_ON_REST_DAY: 'Trabalho em descanso', v_CONSECUTIVE_DAYS: 'Dias seguidos sem DSR', v_NO_SUNDAY_REST: 'Sem folga dominical', v_WEEKLY_OVER_CONTRACT: 'Acima da jornada semanal',
    compute: 'Calcular período', computed: 'Calculados {days} dia(s) de {employees} colaborador(es) em {ms} ms.',
    nsr: 'NSR', marked_at: 'Data/hora', source: 'Origem', location: 'Local', warnings: 'Alertas', hash: 'Hash', disregard: 'Desconsiderar', disregarded: 'Desconsiderada', add_mark: 'Incluir marcação', mark_time: 'Data e hora da marcação',
    w_OFFLINE: 'Offline', w_NO_LOCATION: 'Sem localização', w_OUTSIDE_FENCE: 'Fora da cerca', w_LOW_GPS_ACCURACY: 'GPS impreciso',
    src_MOBILE: 'App', src_WEB: 'Web', src_KIOSK: 'Quiosque', src_IMPORT: 'Importação', src_ADJUSTMENT: 'Ajuste',
    start: 'Início', end: 'Fim', break_minutes: 'Intervalo (min)', latitude: 'Latitude', longitude: 'Longitude', radius: 'Raio (m)', time_zone: 'Fuso horário', state: 'UF', city: 'Município (IBGE)',
    document: 'CPF', site: 'Local', default_shift: 'Turno padrão', pattern: 'Escala', geofence: 'Cerca virtual', field_work: 'Trabalho externo', offline_allowed: 'Permite offline', motorcycle: 'Motoboy (periculosidade)', none: '—',
    generate: 'Gerar escala', rest_weekday: 'Dia do DSR', overwrite_manual: 'Substituir ajustes manuais', generated: 'Escala gerada: {written} dia(s); {skipped} ajuste(s) manuais preservados.', employees_selected: '{count} colaborador(es) selecionado(s)',
    period_code: 'Código do período', start_date: 'Início', end_date: 'Fim', review: 'Revisar', close: 'Fechar', reopen: 'Reabrir', export: 'Enviar à folha', summary: 'Resumo', period_OPEN: 'Aberto', period_REVIEW: 'Em revisão', period_CLOSED: 'Fechado', period_EXPORTED: 'Enviado à folha', dsr_loss: 'Semanas com perda de DSR', absent_days: 'Dias de falta', missing_days: 'Dias com marcação ímpar',
    seed_holidays: 'Carregar feriados nacionais', year: 'Ano', optional: 'Ponto facultativo', level: 'Abrangência', national: 'Nacional', remove: 'Remover',
    rules_code: 'Conjunto de regras', effective_from: 'Vigência', legal_review: 'Validação jurídica', PENDING_COUNSEL: 'Pendente de advogado', CONFIRMED: 'Confirmada', defaults: 'Padrão CLT', params: 'Parâmetros (JSON)',
    employer: 'Empregador', employer_document: 'CNPJ/CPF', inpi: 'Registro INPI', last_nsr: 'Último NSR', download_afd: 'Baixar AFD', afd_note: 'Antes do uso legal, o AFD precisa ter o leiaute conferido e ser assinado (CAdES, arquivo .p7s) com o certificado ICP-Brasil do desenvolvedor do REP-P.',
    my_clock: 'Meu ponto', mark_now: 'Registrar ponto', receipt: 'Comprovante', my_days: 'Meu espelho', unlinked: 'Conta não vinculada a um colaborador.',
    tab_overtime: 'Horas extras', tab_bank: 'Banco de horas', bank_mode: 'Banco de horas', agreement_ref: 'Acordo (nº/referência)',
    bank_NONE: 'Sem banco (paga HE)', bank_MONTHLY: 'Compensação no mês (§6)', bank_INDIVIDUAL_6M: 'Acordo individual – 6 meses (§5)', bank_COLLECTIVE_12M: 'Acordo coletivo – 12 meses (§2)',
    treatment: 'Destino', treat_PAY: 'Pagar', treat_BANK: 'Banco de horas', authorized: 'Autorizada', unauthorized: 'Não autorizada', note: 'Observação', decided: 'Decidido', pending: 'Pendentes', decided_list: 'Decididas', default_treatment: 'Padrão',
    overtime_note: 'Hora extra trabalhada é sempre devida: aqui só se escolhe pagar ou compensar. "Não autorizada" é apenas um registro disciplinar.',
    select_all: 'Selecionar todos', apply_selected: 'Aplicar aos selecionados', truncated: 'Mostrando os primeiros 20.000 dias; refine o filtro.',
    balance: 'Saldo', deficit: 'Saldo negativo', expiring_30: 'Vence em 30 dias', lots: 'Créditos em aberto', earned_on: 'Gerado em', expires_on: 'Vence em', remaining: 'Restante', kind: 'Tipo',
    kind_CREDIT: 'Crédito', kind_DEBIT: 'Compensação', kind_PAYOUT: 'Pago como HE', kind_ADJUST: 'Ajuste', minutes_signed: 'Minutos (+/-)',
    adjust_bank: 'Ajustar saldo', settle_bank: 'Quitar saldo (rescisão/fim do acordo)', settled: 'Pago {paid}; saldo negativo {deficit}.', my_bank: 'Meu banco de horas',
    pay_overtime: 'HE a pagar', pay_rest_day: 'Descanso/feriado a pagar', banked: 'Creditado no banco', bank_debited: 'Compensado', bank_payout: 'Banco vencido pago', unpaid_shortfall: 'Faltas/atrasos a descontar', unauthorized_days: 'Dias HE não autorizada',
    assign_clock: 'Vincular unidades a este REP-P', org_units: 'Unidades', include_children: 'Incluir subunidades', assigned: '{employees} colaborador(es) vinculados a {clock}.',
  },
  'zh-CN': {
    title: '电子打卡（巴西 REP-P）', legal_note: '按巴西 Portaria MTP 671/2021 记录：原始打卡不可修改；补卡与作废均带理由留痕。待律师确认的法定参数已标注。',
    tab_days: '考勤日结果', tab_marks: '打卡记录', tab_roster: '排班', tab_shifts: '班次', tab_sites: '打卡地点', tab_profiles: '员工考勤档案', tab_periods: '考勤封账', tab_holidays: '节假日', tab_rules: 'CLT 规则', tab_clocks: 'REP-P 与 AFD',
    from: '开始', to: '结束', employee: '员工', search: '搜索', status: '状态', all: '全部', save: '保存', create: '新建', edit: '编辑', cancel: '取消', loading: '加载中…', empty: '暂无记录。', saved: '已保存。', reason: '理由', actions: '操作', code: '编码', name: '名称', active: '启用', yes: '是', no: '否', page: '第 {page} / {pages} 页', previous: '上一页', next: '下一页',
    date: '日期', day_type: '日类型', shift: '班次', scheduled: '应出勤', worked: '实际工时', break: '休息', night: '夜班（折算）', late: '迟到', early_leave: '早退', overtime: '加班', absence: '缺勤', rest_work: '休息日/节假日工作', interjornada: '班间休息不足', suppressed_break: '午休不足', marks: '打卡数', violations: '异常', locked: '已封账',
    status_NORMAL: '正常', status_IRREGULAR: '异常', status_ABSENT: '缺勤', status_MISSING_MARK: '缺卡', status_REST: '休息', status_HOLIDAY: '节假日', status_LEAVE: '请假', status_UNSCHEDULED: '未排班',
    day_WORK: '工作日', day_REST: '休息日', day_DSR: '周休(DSR)', day_HOLIDAY: '节假日', day_COMPENSATION: '调休',
    v_INTERJORNADA: '班间休息 < 11 小时', v_INTRAJORNADA: '午休不足', v_EXCESS_OVERTIME: '加班超过 2 小时', v_ODD_MARKS: '打卡次数为奇数', v_WORK_ON_REST_DAY: '休息日上班', v_CONSECUTIVE_DAYS: '连续上班未周休', v_NO_SUNDAY_REST: '长期无周日休息', v_WEEKLY_OVER_CONTRACT: '超出周合同工时',
    compute: '计算考勤', computed: '已计算 {employees} 名员工共 {days} 天，用时 {ms} 毫秒。',
    nsr: 'NSR', marked_at: '打卡时间', source: '来源', location: '地点', warnings: '提示', hash: '哈希', disregard: '作废', disregarded: '已作废', add_mark: '补录打卡', mark_time: '打卡日期时间',
    w_OFFLINE: '离线', w_NO_LOCATION: '无定位', w_OUTSIDE_FENCE: '围栏外', w_LOW_GPS_ACCURACY: '定位精度差',
    src_MOBILE: '手机', src_WEB: '网页', src_KIOSK: '考勤机', src_IMPORT: '导入', src_ADJUSTMENT: '补录',
    start: '开始', end: '结束', break_minutes: '休息（分钟）', latitude: '纬度', longitude: '经度', radius: '半径（米）', time_zone: '时区', state: '州', city: '城市（IBGE）',
    document: 'CPF', site: '地点', default_shift: '默认班次', pattern: '排班模式', geofence: '电子围栏', field_work: '外勤', offline_allowed: '允许离线', motorcycle: '摩托快递员（危险津贴）', none: '—',
    generate: '生成排班', rest_weekday: '周休日', overwrite_manual: '覆盖手工调整', generated: '已生成 {written} 天排班；保留 {skipped} 条手工调整。', employees_selected: '已选 {count} 名员工',
    period_code: '期间编码', start_date: '开始日期', end_date: '结束日期', review: '进入复核', close: '封账', reopen: '重新打开', export: '推送薪资', summary: '汇总', period_OPEN: '开放', period_REVIEW: '复核中', period_CLOSED: '已封账', period_EXPORTED: '已推送薪资', dsr_loss: '扣周休周数', absent_days: '缺勤天数', missing_days: '缺卡天数',
    seed_holidays: '导入巴西全国节假日', year: '年份', optional: '可选休假日', level: '范围', national: '全国', remove: '删除',
    rules_code: '规则集', effective_from: '生效日期', legal_review: '法务确认', PENDING_COUNSEL: '待律师确认', CONFIRMED: '已确认', defaults: 'CLT 默认值', params: '参数（JSON）',
    employer: '雇主', employer_document: 'CNPJ/CPF', inpi: 'INPI 注册号', last_nsr: '最新 NSR', download_afd: '下载 AFD', afd_note: 'AFD 需先核对格式，并用 REP-P 开发方的 ICP-Brasil 证书做 CAdES 签名（.p7s 文件）后才具法律效力。',
    my_clock: '我的打卡', mark_now: '打卡', receipt: '打卡凭证', my_days: '我的考勤', unlinked: '账号尚未关联员工档案。',
    tab_overtime: '加班处理', tab_bank: '工时银行', bank_mode: '工时银行', agreement_ref: '协议编号',
    bank_NONE: '无（加班付钱）', bank_MONTHLY: '当月调休（§6）', bank_INDIVIDUAL_6M: '个人书面协议·6个月（§5）', bank_COLLECTIVE_12M: '集体协议·12个月（§2）',
    treatment: '处理方式', treat_PAY: '付加班费', treat_BANK: '存工时银行', authorized: '已授权', unauthorized: '未经授权', note: '备注', decided: '已处理', pending: '待处理', decided_list: '已处理', default_treatment: '默认',
    overtime_note: '实际干了的加班一定要算：这里只决定付钱还是存工时银行。"未经授权"只是纪律记录，不会扣掉加班。',
    select_all: '全选', apply_selected: '应用到所选', truncated: '只显示前 20,000 天，请缩小筛选范围。',
    balance: '余额', deficit: '欠工时', expiring_30: '30 天内到期', lots: '未用完的存入', earned_on: '存入日期', expires_on: '到期日', remaining: '剩余', kind: '类型',
    kind_CREDIT: '存入', kind_DEBIT: '抵扣', kind_PAYOUT: '到期付加班费', kind_ADJUST: '手工调整', minutes_signed: '分钟（+/-）',
    adjust_bank: '调整余额', settle_bank: '结清余额（离职/协议终止）', settled: '已付 {paid}；欠工时 {deficit}。', my_bank: '我的工时银行',
    pay_overtime: '应付加班', pay_rest_day: '应付休息日/节假日', banked: '存入工时银行', bank_debited: '工时银行抵扣', bank_payout: '到期转加班费', unpaid_shortfall: '应扣缺勤/迟到', unauthorized_days: '未授权加班天数',
    assign_clock: '把组织单元分配到这台打卡机', org_units: '组织单元', include_children: '包含下级单元', assigned: '已把 {employees} 名员工分配到 {clock}。',
  },
};

export function timeLabel(locale: UiLocale, key: string, values: Record<string, string | number> = {}): string {
  return (labels[locale][key] ?? labels['pt-BR'][key] ?? key).replace(/\{([^}]+)\}/g, (_match, name: string) => String(values[name] ?? ''));
}

/** Minutes as H:MM, the format used on Brazilian timesheets (espelho de ponto). */
export function formatMinutes(minutes: number): string {
  const sign = minutes < 0 ? '-' : '', abs = Math.abs(Math.round(minutes));
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
}
