#!/usr/bin/env node
/* 巴西 CLT 加班费 + DSR 测算（零依赖）。规则说明：node scripts/br-overtime.cjs --rules */
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

// ── 公司排班（按需修改）：周一至周六 08:30-18:00，午休 12:00-13:30（1.5 小时）；周日休息 ──
const START = 8 * 60 + 30, END = 18 * 60, LUNCH_MINUTES = 90;
const LEGAL_LUNCH = 60;              // 法定最低午休（CLT 第71条：超 6 小时须 1~2 小时）
const WORKDAYS = new Set([1, 2, 3, 4, 5, 6]);
const DIVISOR = 220;                 // 月薪 ÷ 220 = 时薪（每周 44 小时）
// ── 法定参数 ──
const WEEK_LIMIT = 44 * 60, DAILY_OT_LIMIT = 120, INTERJORNADA = 11 * 60;
const NIGHT_WINDOWS = [[0, 300], [1320, 1740], [2760, 3180]]; // 22:00-05:00（含跨日）
const NIGHT_HOUR = 8 / 7;            // 夜里 52分30秒 = 1 小时
const OT = 1.5, REST = 2.0, NIGHT = 1.2, FGTS = 0.08;
const TOLERANCE_EACH = 5, TOLERANCE_DAY = 10;

const RULES = `
巴西加班费怎么算？（CLT 劳动法，白话版）
==========================================
先算时薪：月薪 ÷ 220。比如月薪 R$3300 → 时薪 R$15。
本公司排班：周一~周六 08:30-18:00，中午 12:00-13:30 休息（1.5 小时）；每天正常 8 小时；周日休息。

【员工能拿到的钱】
① 普通加班 ×1.5          早于 08:30 到、晚于 18:00 走，多出来的时间按 1.5 倍。
                          例：19:30 下班 → 多 1.5 小时 × R$15 × 1.5 = R$33.75
                          依据：宪法第7条XVI、CLT 第59条
② 夜班加班 ×1.8          22:00-05:00 再加 20%（1.5×1.2=1.8），而且夜里 52分30秒 就算 1 小时，
                          所以夜里干满 60 分钟 = 1.14 小时。依据：CLT 第73条、TST OJ 97
③ 周日/法定假日上班 ×2    本该休息的日子来上班，按 2 倍付（夜间再 ×1.2）。
                          依据：Lei 605/49 第9条、TST Súmula 146
④ 每周超 44 小时 ×1.5     法律规定每周正常工作最多 44 小时。本排班每天 8 小时 × 6 天 = 48 小时，
                          就算一分钟不多干，每周也有 4 小时属于加班。依据：宪法第7条XIII
⑤ DSR 带薪休息日补差      加班费会“抬高”周日和假日的带薪工资。公式：
                          当月加班费 ÷ 当月工作日天数 × 当月周日+假日天数
                          例：加班 R$600，工作日 25 天，周日+假日 5 天 → 600÷25×5 = R$120
                          依据：Lei 605/49 第7条、TST Súmula 172（周六算工作日）
⑥ 午休没休够 ×1.5         公司规定午休 1.5 小时，法律最低 1 小时，少休分两段算：
                          · 1 小时~1.5 小时之间少休的 → 等于多上班，算加班工资（连带 DSR/FGTS）
                          · 低于 1 小时的 → 补偿款（CLT 第71条§4，不连带）
                          例：12:00 出、12:30 回 → 少休 60 分钟 = 30 分钟加班工资 + 30 分钟补偿款，都 × 1.5
⑦ 两班间隔不足 11 小时 ×1.5  今天下班到明天上班至少隔 11 小时，不够的补。
                          例：23:00 下班、次日 08:30 上班 → 只隔 9.5 小时，补 1.5 小时 × 1.5
                          依据：CLT 第66条；TST 2025-06-30 第225号决议撤销 OJ 355，参照第71条§4

【容差】上下班打卡各偏差 ≤5 分钟、当天合计 ≤10 分钟，不算加班也不算迟到；
        超过就全部计入。依据：CLT 第58条§1、TST Súmula 366

【工资性质】①~⑤ 是“工资”，要连带 DSR、FGTS(公司另缴 8%)、INSS，经常性加班还会抬高
        13薪和带薪年假(依据 TST IRR 第9号，2023-03-20 起)。⑥⑦ 是“补偿款”，不连带。

【风险提示（不影响金额）】
- 每天加班不能超过 2 小时（CLT 第59条），超了钱照付，但公司可能被罚。
- 迟到/早退只显示分钟数，本脚本不扣款。
- 已内置全国法定假日（含 11/20 黑人意识日、耶稣受难日）；州/市假日用 --holidays 补充。
- 狂欢节、圣体节在全国层面只是“可选休息日”，如当地法定放假请用 --holidays 加上。
`;

// ── 工具函数 ──
const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const nightMinutes = (a, b) => NIGHT_WINDOWS.reduce((s, [c, d]) => s + overlap(a, b, c, d), 0);
const round2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const money = x => `R$ ${round2(x).toFixed(2)}`;
const dayIndex = date => Date.parse(`${date}T00:00:00Z`) / 86400000;
const weekday = date => new Date(`${date}T00:00:00Z`).getUTCDay();
const iso = ms => new Date(ms).toISOString().slice(0, 10);

function easter(y) { // 公历复活节（匿名算法）
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}
function nationalHolidays(year) {
  const map = new Map([['01-01', '元旦'], ['04-21', 'Tiradentes 日'], ['05-01', '劳动节'], ['09-07', '独立日'], ['10-12', '圣母显灵日'], ['11-02', '亡灵节'], ['11-15', '共和国日'], ['12-25', '圣诞节']]
    .map(([md, name]) => [`${year}-${md}`, name]));
  if (year >= 2024) map.set(`${year}-11-20`, '黑人意识日');
  map.set(iso(easter(year) - 2 * 86400000), '耶稣受难日');
  return map;
}
function holidayLookup(extra = []) {
  const cache = new Map(), custom = new Set(extra);
  return date => {
    const y = Number(date.slice(0, 4));
    if (!cache.has(y)) cache.set(y, nationalHolidays(y));
    return cache.get(y).get(date) || (custom.has(date) ? '地方假日' : null);
  };
}

function item(label, minutes, factor, night, nature, why, hourly) {
  const hours = minutes / 60 * (night ? NIGHT_HOUR : 1);
  const formula = `${minutes}分钟${night ? '×60/52.5' : ''} = ${hours.toFixed(2)}小时 × 时薪 ${money(hourly)} × ${factor.toFixed(1)}`;
  return { label, minutes, factor, nature, why, formula, pay: hours * hourly * factor };
}

// ── 单日计算 ──
function computeDay(date, times, hourly, holiday = holidayLookup()) {
  if (times.length === 0 || times.length % 2) throw new Error(`${date} 打卡 ${times.length} 次，必须成对（上班/下班）`);
  const mins = [];
  for (const t of times) { // 时间单调递增，回退视为跨零点
    let m = toMinutes(t);
    while (mins.length && m <= mins[mins.length - 1]) m += 1440;
    mins.push(m);
  }
  const pairs = [];
  for (let i = 0; i < mins.length; i += 2) pairs.push([mins[i], mins[i + 1]]);
  const worked = pairs.reduce((s, [a, b]) => s + b - a, 0);
  const holidayName = holiday(date);
  const r = { date, times, holidayName, restDay: !!holidayName || !WORKDAYS.has(weekday(date)), worked, firstIn: mins[0], lastOut: mins[mins.length - 1],
    overtimeDayMinutes: 0, overtimeNightMinutes: 0, lunchShortMinutes: 0, lunchOvertimeMinutes: 0, normalMinutes: 0, lateMinutes: 0, items: [], warnings: [] };

  if (r.restDay) {
    let night = 0;
    for (const [a, b] of pairs) night += nightMinutes(a, b);
    const why = `${holidayName ? `今天是法定假日（${holidayName}）` : '周日是休息日'}，上班按 2 倍付`;
    if (worked - night) r.items.push(item('休息日上班 ×2', worked - night, REST, false, 'salary', why, hourly));
    if (night) r.items.push(item('休息日夜间 ×2.4', night, REST * NIGHT, true, 'salary', why + '，22 点后再加 20%', hourly));
  } else {
    const early = pairs.reduce((s, [a, b]) => s + overlap(a, b, -Infinity, START), 0);
    const late = pairs.reduce((s, [a, b]) => s + overlap(a, b, END, Infinity), 0);
    const tolerated = early <= TOLERANCE_EACH && late <= TOLERANCE_EACH && early + late <= TOLERANCE_DAY;
    if (!tolerated) {
      for (const [a, b] of pairs) for (const [c, d] of [[-Infinity, START], [END, Infinity]]) {
        const s = Math.max(a, c), e = Math.min(b, d);
        if (e > s) { const n = nightMinutes(s, e); r.overtimeNightMinutes += n; r.overtimeDayMinutes += e - s - n; }
      }
    }
    const breaks = pairs.slice(1).reduce((s, [a], i) => s + a - pairs[i][1], 0);
    if (worked > 360) { // 低于法定 60 分钟 → 补偿款；法定 60 ~ 合同 90 之间 → 多干的活，算加班工资
      r.lunchShortMinutes = Math.max(0, LEGAL_LUNCH - breaks);
      r.lunchOvertimeMinutes = Math.max(0, LUNCH_MINUTES - Math.max(breaks, LEGAL_LUNCH));
    }
    r.lateMinutes = Math.max(0, mins[0] - START);
    if (r.lateMinutes <= TOLERANCE_EACH) r.lateMinutes = 0;
    r.normalMinutes = Math.max(0, worked - early - late - r.lunchShortMinutes - r.lunchOvertimeMinutes);
    if (r.overtimeDayMinutes) r.items.push(item('加班 ×1.5', r.overtimeDayMinutes, OT, false, 'salary', '排班外（08:30 前 / 18:00 后）的时间按 1.5 倍付', hourly));
    if (r.overtimeNightMinutes) r.items.push(item('夜间加班 ×1.8', r.overtimeNightMinutes, OT * NIGHT, true, 'salary', '22:00 后是夜班：1.5 倍再加 20%，且 52.5 分钟算 1 小时', hourly));
    if (r.lunchOvertimeMinutes) r.items.push(item('午休提前回岗 ×1.5', r.lunchOvertimeMinutes, OT, false, 'salary', `公司规定午休 ${LUNCH_MINUTES} 分钟，只休了 ${breaks} 分钟；其中法定 60 分钟到规定 ${LUNCH_MINUTES} 分钟之间少休的这段等于多上班，算加班`, hourly));
    if (r.lunchShortMinutes) r.items.push(item('午休低于法定 ×1.5', r.lunchShortMinutes, OT, false, 'indemnity', `午休只休了 ${breaks} 分钟，法律要求至少 60 分钟，差额按补偿款付`, hourly));
    const otTotal = r.overtimeDayMinutes + r.overtimeNightMinutes + r.lunchOvertimeMinutes;
    if (otTotal > DAILY_OT_LIMIT) r.warnings.push(`${date} 加班 ${hhmm(otTotal)}，超过法定每天 2 小时上限（CLT 第59条）`);
  }
  r.total = round2(r.items.reduce((s, x) => s + x.pay, 0));
  return r;
}

// ── 整段期间：单日 + 周 44 小时 + 两班间隔 + 按月 DSR ──
function computePeriod(rows, hourly, extraHolidays = []) {
  const holiday = holidayLookup(extraHolidays);
  const days = [...rows].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, times }) => computeDay(date, times, hourly, holiday));
  const extras = []; // { date, item }
  const warnings = days.flatMap(d => d.warnings);

  // 两班间隔不足 11 小时（CLT 第66条）
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1], cur = days[i];
    const rest = (dayIndex(cur.date) - dayIndex(prev.date)) * 1440 + cur.firstIn - prev.lastOut;
    if (rest < INTERJORNADA) extras.push({ date: cur.date, item: item('两班间隔不足 ×1.5', INTERJORNADA - rest, OT, false, 'indemnity',
      `${prev.date} 下班到 ${cur.date} 上班只隔 ${hhmm(rest)}，法定至少 11 小时，差额补偿`, hourly) });
  }
  // 每周正常工时超 44 小时（周一~周日为一周）
  const weeks = new Map();
  for (const d of days) {
    const monday = iso((dayIndex(d.date) - ((weekday(d.date) + 6) % 7)) * 86400000);
    const w = weeks.get(monday) || { normal: 0, last: d.date };
    w.normal += d.normalMinutes; w.last = d.date;
    weeks.set(monday, w);
  }
  for (const [monday, w] of weeks) if (w.normal > WEEK_LIMIT) extras.push({ date: w.last, item: item('每周超 44 小时 ×1.5', w.normal - WEEK_LIMIT, OT, false, 'salary',
    `${monday} 这一周正常班共 ${hhmm(w.normal)}，超过法定 44 小时`, hourly) });

  // 按月汇总 + DSR
  const months = new Map();
  const bucket = date => { const k = date.slice(0, 7); if (!months.has(k)) months.set(k, { month: k, salary: 0, indemnity: 0 }); return months.get(k); };
  for (const d of days) for (const x of d.items) bucket(d.date)[x.nature] += x.pay;
  for (const { date, item: x } of extras) bucket(date)[x.nature] += x.pay;
  for (const m of months.values()) {
    const [y, mo] = m.month.split('-').map(Number), n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    m.workDays = 0; m.restDays = 0;
    for (let d = 1; d <= n; d++) {
      const date = `${m.month}-${String(d).padStart(2, '0')}`;
      if (weekday(date) === 0 || holiday(date)) m.restDays++; else m.workDays++;
    }
    m.dsr = m.salary / m.workDays * m.restDays;
    m.fgts = (m.salary + m.dsr) * FGTS;
    m.total = round2(m.salary + m.dsr + m.indemnity);
  }
  return { hourly, days, extras, warnings, months: [...months.values()], grand: round2([...months.values()].reduce((s, m) => s + m.total, 0)) };
}

// ── 从 OCR/文本中提取「日期 + 若干 HH:MM」行；无日期的行（如合计）忽略 ──
function parsePunchText(text, year) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    let date;
    const isoMatch = line.match(/(\d{4})-(\d{2})-(\d{2})/);
    const br = line.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (isoMatch) date = isoMatch.slice(1, 4).join('-');
    else if (br) {
      const y = br[3] ? (br[3].length === 2 ? `20${br[3]}` : br[3]) : String(year);
      date = `${y}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
    } else continue;
    const rest = line.replace(isoMatch ? isoMatch[0] : br[0], '');
    const times = [...rest.matchAll(/\b([01]?\d|2[0-3])[:h]([0-5]\d)\b/g)].map(m => `${m[1].padStart(2, '0')}:${m[2]}`);
    if (times.length) rows.push({ date, times });
  }
  return rows;
}

function report(p, salary) {
  const week = ['日', '一', '二', '三', '四', '五', '六'];
  const out = [`时薪 ${money(p.hourly)}${salary ? `（月薪 R$ ${salary} ÷ ${DIVISOR}）` : ''}`, ''];
  const printItem = x => out.push(`    ${x.label}  ${money(x.pay)}${x.nature === 'indemnity' ? '（补偿款）' : ''}`, `      算法：${x.formula}`, `      为什么：${x.why}`);
  out.push('【每日明细】');
  for (const d of p.days) {
    out.push(`${d.date} 周${week[weekday(d.date)]}${d.holidayName ? `·${d.holidayName}` : ''}  打卡 ${d.times.join(' ')}  在岗 ${hhmm(d.worked)}${d.lateMinutes ? `  迟到 ${d.lateMinutes} 分钟（未扣款）` : ''}`);
    if (!d.items.length) out.push('    ✓ 正常，无加班');
    d.items.forEach(printItem);
  }
  if (p.extras.length) { out.push('', '【跨天/整周规则】'); for (const { item: x } of p.extras) printItem(x); }
  for (const m of p.months) {
    out.push('', `【${m.month} 月汇总】`,
      `  ① 加班类工资            ${money(m.salary)}`,
      `  ② DSR 带薪休息日补差     ${money(m.dsr)}`,
      `      算法：${money(m.salary)} ÷ 本月工作日 ${m.workDays} 天 × 本月周日+假日 ${m.restDays} 天`,
      `      为什么：加班多了，周日/假日的带薪工资也要按比例涨`,
      `  ③ 补偿款（午休/间隔不足）  ${money(m.indemnity)}`,
      `  员工应得合计 ①+②+③      ${money(m.total)}`,
      `  公司另缴 FGTS 8%（①+②） ${money(m.fgts)}（存入员工 FGTS 账户，不在工资里发）`);
  }
  if (p.months.length > 1) out.push('', `全部期间员工应得合计 ${money(p.grand)}`);
  if (p.warnings.length) out.push('', '【风险提示】', ...p.warnings.map(w => '  ⚠ ' + w));
  return out.join('\n');
}

function main(argv) {
  const args = { punch: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--rules') args.rules = true;
    else if (k === '--punch') args.punch.push(argv[++i]);
    else if (['--salary', '--hourly', '--file', '--image', '--year', '--holidays'].includes(k)) args[k.slice(2)] = argv[++i];
    else throw new Error(`未知参数 ${k}`);
  }
  if (args.rules) return console.log(RULES);
  const hourly = args.hourly ? Number(args.hourly) : Number(args.salary) / DIVISOR;
  const year = Number(args.year) || new Date().getFullYear();
  let text = args.punch.join('\n');
  if (args.file) text += '\n' + readFileSync(args.file, 'utf8');
  if (args.image) {
    const raw = execFileSync('swift', [path.join(__dirname, 'ocr-vision.swift'), args.image], { encoding: 'utf8', maxBuffer: 16 << 20 });
    console.log('--- OCR 识别结果（请核对）---\n' + raw.trim() + '\n----------------------------');
    text += '\n' + raw;
  }
  const rows = parsePunchText(text, year);
  if (!(hourly > 0) || !rows.length) {
    console.log(`用法：
  node scripts/br-overtime.cjs --rules                         # 白话版规则
  node scripts/br-overtime.cjs --salary 3300 --punch "2026-11-23 08:30 12:00 12:30 19:30"
  node scripts/br-overtime.cjs --salary 3300 --file 打卡.txt    # 每行：日期 上班 下班 [上班 下班]
  node scripts/br-overtime.cjs --salary 3300 --image 截图.png [--year 2026]
  可选：--hourly 15（直接给时薪）  --holidays 2026-01-25,2026-07-09（州/市假日）`);
    process.exitCode = 1;
    return;
  }
  const extra = args.holidays ? args.holidays.split(',').map(s => s.trim()) : [];
  console.log(report(computePeriod(rows, hourly, extra), args.salary));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('错误：' + e.message); process.exitCode = 1; }
}
module.exports = { computeDay, computePeriod, parsePunchText, nationalHolidays };
