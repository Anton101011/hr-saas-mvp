'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import Link from 'next/link';
import { Alert, Button, DatePicker, Drawer, Empty, Input, Segmented, Select, Skeleton, Space, Table, Tag, TreeSelect, Typography } from 'antd';
import * as echarts from 'echarts/core';
import { TreeChart } from 'echarts/charts';
import { SVGRenderer } from 'echarts/renderers';
import dayjs from 'dayjs';
import type { Snapshot } from '../organization/types';
import type { WorkspaceApi } from '../workspace-api';
import { buildChartTree, chartDimensions, chartZoomStyles, countOrganizationLevels, scopeOptions, searchChartNodes, type ChartTree, type ChartResponse, type CapacityMode } from './chart-model';
const localized = (locale: string, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
const boundZoom = (value: number) => Math.max(30, Math.min(200, value));
echarts.use([TreeChart, SVGRenderer]);
function option(tree: ChartTree, direction: 'vertical' | 'horizontal') {
  return { animation: false, backgroundColor: '#ffffff', series: [{ type: 'tree' as const, data: [tree], orient: direction === 'vertical' ? 'TB' : 'LR', top: 100, bottom: 100, left: 190, right: 190, symbol: 'rect', symbolSize: [260, 166], nodeScaleRatio: 1, initialTreeDepth: -1, expandAndCollapse: false, roam: true, scaleLimit: { min: .3, max: 2 }, zoom: 1, edgeShape: 'polyline' as const, edgeForkPosition: '50%', itemStyle: { color: '#ffffff', borderColor: '#a6b0bd', borderWidth: 1 }, lineStyle: { color: '#a3b8d5', width: 1.5 }, label: { position: 'inside' as const, color: '#1e3655', fontSize: 13, lineHeight: 22, width: 246, overflow: 'truncate' as const }, leaves: { label: { position: 'inside' as const } }, emphasis: { focus: 'ancestor' as const } }] };
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function OrganizationTree({ api, snapshot }: { api: WorkspaceApi; snapshot: Snapshot }) {
  const { locale } = useLocale();
  const [asOf, setAsOf] = useState(snapshot.asOf);
  const [capacityMode, setCapacityMode] = useState<CapacityMode>('ORG_APPROVED_SUBTREE');
  const [rootId, setRootId] = useState<string>();
  const [depth, setDepth] = useState<number>();
  const [scopeType, setScopeType] = useState('');
  const [revision, setRevision] = useState(0);
  const [fullResponseKey, setFullResponseKey] = useState('');
  const baseKey = `${asOf}|${capacityMode}|${revision}`;
  const [fullResponse, setFullResponse] = useState<ChartResponse | null>(null);
  const [response, setResponse] = useState<ChartResponse | null>(null);
  const [responseKey, setResponseKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const requestKey = `${asOf}|${capacityMode}|${rootId ?? ''}|${depth ?? ''}|${revision}`;
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<'vertical' | 'horizontal'>('vertical');
  const [zoom, setZoom] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof echarts.init> | null>(null);
  useEffect(() => {
    let active = true; setFullResponse(null); setResponse(null); setLoadError(''); setLoading(true);
    const params = new URLSearchParams({ asOf, capacityMode });
    api<ChartResponse>(`/organization/chart?${params}`).then(data => { if (active) { setFullResponse(data); setFullResponseKey(baseKey); } })
      .catch(reason => { if (active) { setLoadError(reason instanceof Error ? reason.message : localized(locale, "组织图加载失败", "Falha ao carregar o organograma")); setLoading(false); } });
    return () => { active = false; };
  }, [api, asOf, capacityMode, revision]);
  useEffect(() => {
    if (!fullResponse || fullResponseKey !== baseKey) return;
    let active = true; setResponse(null); setLoadError(''); setLoading(true); setCollapsed(new Set());
    const params = new URLSearchParams({ asOf, capacityMode });
    if (rootId) params.set('rootId', rootId);
    if (depth) params.set('maxDepartmentDepth', String(depth));
    const request = !rootId && !depth ? Promise.resolve(fullResponse) : api<ChartResponse>(`/organization/chart?${params}`);
    request.then(data => { if (active) { setResponse(data); setResponseKey(requestKey); } })
      .catch(reason => { if (active) setLoadError(reason instanceof Error ? reason.message : localized(locale, "组织图加载失败", "Falha ao carregar o organograma")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, fullResponse, fullResponseKey, baseKey, asOf, capacityMode, rootId, depth, requestKey]);
  const current = responseKey === requestKey ? response : null;
  const nodes = useMemo(() => searchChartNodes(current?.nodes ?? [], query), [current, query]);
  const levels = useMemo(() => countOrganizationLevels(nodes, fullResponse?.nodes ?? current?.nodes ?? []), [nodes, fullResponse, current]);
  const tree = useMemo(() => buildChartTree(nodes, collapsed, locale), [nodes, collapsed]);
  const options = useMemo(() => scopeOptions(fullResponse?.nodes ?? [], scopeType), [fullResponse, scopeType]);
  useEffect(() => { setDetailsOpen(false); }, [requestKey]);
  useEffect(() => {
    if (loading || !chartRef.current || !tree) return;
    const chart = echarts.init(chartRef.current, undefined, { renderer: 'svg' }); instance.current = chart;
    chart.setOption(option(tree, direction));
    const onClick = (event: { data: unknown }) => {
      const id = (event.data as { id?: string } | null)?.id; if (!id || id === '__chart_forest__') return;
      if (!nodes.some(node => node.parentId === id)) return;
      setCollapsed(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    };
    chart.on('click', onClick);
    chart.setOption({ series: [{ zoom: zoom / 100, ...chartZoomStyles(zoom) }] });
    const viewport = chartRef.current.parentElement; if (viewport) { viewport.scrollLeft = Math.max(0, (chartRef.current.clientWidth - viewport.clientWidth) / 2); viewport.scrollTop = 0; }
    const onRoam = () => {
      const series = (chart.getOption().series as { zoom?: number }[])[0];
      const value = Math.round(boundZoom((series.zoom ?? 1) * 100));
      setZoom(value); chart.setOption({ series: [chartZoomStyles(value)] });
    };
    chart.on('treeroam', onRoam);
    const observer = new ResizeObserver(() => chart.resize()); observer.observe(chartRef.current);
    return () => { observer.disconnect(); chart.off('treeroam', onRoam); chart.off('click', onClick); chart.dispose(); instance.current = null; };
  }, [tree, direction, loading]);
  useEffect(() => {
    const onChange = () => { setFullscreen(document.fullscreenElement === panelRef.current); instance.current?.resize(); };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement === panelRef.current) void document.exitFullscreen().catch(() => setError(localized(locale, "退出全屏失败，请使用退出全屏按钮。", "Não foi possível sair da tela cheia. Use o botão para sair.")));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('keydown', onEscape);
    return () => { document.removeEventListener('fullscreenchange', onChange); document.removeEventListener('keydown', onEscape); };
  }, []);
  function changeZoom(value: number) {
    const next = boundZoom(value); setZoom(next); instance.current?.setOption({ series: [{ zoom: next / 100, ...chartZoomStyles(next) }] });
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === panelRef.current) await document.exitFullscreen();
      else await panelRef.current?.requestFullscreen();
    } catch { setError(localized(locale, "当前浏览器无法进入全屏，请使用浏览器窗口查看。", "Este navegador não permite tela cheia. Abra em uma janela do navegador.")); }
  }
  async function exportImage(format: 'svg' | 'png') {
    if (!tree) return;
    setExporting(true); setError('');
    const host = document.createElement('div');
    let exporter: ReturnType<typeof echarts.init> | undefined;
    let imageUrl: string | undefined;
    try {
      const { width, height } = chartDimensions(tree, direction);
      host.style.cssText = `position:fixed;left:-100000px;width:${width}px;height:${height}px;`;
      document.body.append(host);
      exporter = echarts.init(host, undefined, { renderer: 'svg', width, height });
      exporter.setOption(option(tree, direction));
      const dataUrl = exporter.getDataURL({ type: 'svg' });
      const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      if (format === 'svg') { download(blob, `${locale === 'pt-BR' ? 'Organograma' : '组织全景图'}-${asOf.slice(0, 10)}-${capacityMode}.svg`); return; }
      imageUrl = URL.createObjectURL(blob);
      const image = new Image(); image.src = imageUrl;
      await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d'); if (!context) throw new Error('canvas unavailable');
      context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); context.drawImage(image, 0, 0);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('export failed')), 'image/png'));
      download(png, `${locale === 'pt-BR' ? 'Organograma' : '组织全景图'}-${asOf.slice(0, 10)}-${capacityMode}.png`);
    } catch { setError(localized(locale, "图片导出失败，请重试或选择 SVG 格式。", "Falha ao exportar a imagem. Tente novamente ou escolha o formato SVG.")); }
    finally { if (imageUrl) URL.revokeObjectURL(imageUrl); exporter?.dispose(); host.remove(); setExporting(false); }
  }
  return <div ref={panelRef} style={{ background: '#fff', padding: 16, minWidth: 0, ...(fullscreen ? { height: '100%', overflow: 'auto' } : {}) }}>
    <Space wrap style={{ width: '100%', marginBottom: 16 }}>
      <Typography.Text>{localized(locale, "快照时间", "Data da captura")}</Typography.Text><DatePicker aria-label={localized(locale, "组织图快照时间", "Data da captura do organograma")} showTime allowClear={false} value={dayjs(asOf)} onChange={value => { if (value) { setAsOf(value.toISOString()); setRootId(undefined); } }} />
      <Typography.Text>{localized(locale, "范围类型", "Tipo de escopo")}</Typography.Text><Select aria-label={localized(locale, "范围类型", "Tipo de escopo")} value={scopeType} onChange={setScopeType} style={{ width: 110 }} options={[{value:'',label:localized(locale, "全部类型", "Todos os tipos")},{value:'COMPANY',label:localized(locale, "公司", "Empresa")},{value:'BUSINESS_UNIT',label:'BU'},{value:'DEPARTMENT',label:localized(locale, "部门", "Departamento")}]} />
      <Typography.Text>{localized(locale, "查看范围", "Escopo de visualização")}</Typography.Text><TreeSelect aria-label={localized(locale, "查看范围", "Escopo de visualização")} showSearch allowClear placeholder={localized(locale, "全部组织", "Toda a organização")} value={rootId} onChange={value => setRootId(value || undefined)} treeData={options} treeDefaultExpandAll filterTreeNode={(input, node) => String(node.searchText).toLocaleLowerCase().includes(input.toLocaleLowerCase())} style={{ width: 260 }} />
      <Typography.Text>{localized(locale, "展开到", "Expandir até")}</Typography.Text><Select aria-label={localized(locale, "展开到", "Expandir até")} value={depth ?? 0} onChange={value => setDepth(value || undefined)} style={{ width: 120 }} options={[{value:1,label:localized(locale, "一级部门", "Departamento de nível 1")},{value:2,label:localized(locale, "二级部门", "Departamento de nível 2")},{value:3,label:localized(locale, "三级部门", "Departamento de nível 3")},{value:0,label:localized(locale, "全部", "Tudo")}]} />
      <Typography.Text>{localized(locale, "编制口径", "Critério de quadro")}</Typography.Text><Select aria-label={localized(locale, "编制口径", "Critério de quadro")} value={capacityMode} onChange={setCapacityMode} style={{ width: 130 }} options={[{value:'ORG_APPROVED_SUBTREE',label:localized(locale, "组织核定", "Quadro aprovado da organização")},{value:'POSITION_ROLLUP',label:localized(locale, "岗位汇总", "Soma dos cargos")}]} />
      <Button onClick={() => setRevision(value => value + 1)} loading={loading}>{localized(locale, "刷新组织图", "Atualizar organograma")}</Button>
      <Input.Search aria-label={localized(locale, "搜索组织名称、编码或成本中心", "Buscar nome, código ou centro de custo")} placeholder={localized(locale, "搜索组织名称 / 编码 / 成本中心", "Buscar nome / código / centro de custo")} allowClear value={query} onChange={event => setQuery(event.target.value)} style={{ width: 'min(340px, 75vw)' }} />
      <Segmented aria-label={localized(locale, "图谱方向", "Orientação do organograma")} value={direction} onChange={value => setDirection(value as typeof direction)} options={[{ label: localized(locale, "纵向", "Vertical"), value: 'vertical' }, { label: localized(locale, "横向", "Horizontal"), value: 'horizontal' }]} />
      <Button aria-label={localized(locale, "缩小组织图", "Diminuir organograma")} disabled={!tree || zoom <= 30} onClick={() => changeZoom(zoom - 10)}>−</Button>
      <Typography.Text aria-live="polite">{zoom}%</Typography.Text>
      <Button aria-label={localized(locale, "放大组织图", "Aumentar organograma")} disabled={!tree || zoom >= 200} onClick={() => changeZoom(zoom + 10)}>＋</Button>
      <Button onClick={() => changeZoom(100)} disabled={!tree}>{localized(locale, "重置缩放", "Redefinir zoom")}</Button>
      <Button onClick={toggleFullscreen}>{fullscreen ? localized(locale, "退出全屏", "Sair da tela cheia") : localized(locale, "全屏", "Tela cheia")}</Button>
      <Button disabled={!current || !tree} onClick={() => setDetailsOpen(true)}>{localized(locale, "查看职位与预算", "Ver cargos e orçamento")}</Button>
      <Button disabled={!tree || exporting} loading={exporting} onClick={() => exportImage('svg')}>{localized(locale, "导出 SVG", "Exportar SVG")}</Button>
      <Button disabled={!tree || exporting} loading={exporting} onClick={() => exportImage('png')}>{localized(locale, "导出 PNG", "Exportar PNG")}</Button>
    </Space>
    {error && <Alert type="error" message={error} closable onClose={() => setError('')} />}
    <Typography.Paragraph type="secondary">{localized(locale, "支持拖动、滚轮缩放，点击节点收起或展开；通过“查看职位与预算”打开当前范围明细。搜索保留匹配组织及其路径。数字覆盖该组织完整管理范围，不随展开或搜索重新计算；路径节点不展示数字。导出当前范围和搜索结果的完整可见图谱。", "Arraste para mover, use a roda para ampliar e clique nos nós para recolher ou expandir. “Ver cargos e orçamento” abre os detalhes do escopo atual. A busca mantém as organizações correspondentes e seus caminhos. Os números cobrem todo o escopo gerencial e não mudam com a expansão ou a busca; nós de caminho não exibem números. A exportação inclui o organograma visível completo do escopo e da busca atuais.")}</Typography.Paragraph>
    <Typography.Paragraph type="secondary">{capacityMode === 'ORG_APPROVED_SUBTREE' ? localized(locale, "组织核定：有效组织总编制；未配置显示 —。", "Quadro aprovado: total aprovado da organização vigente; “—” indica dado não configurado.") : localized(locale, "岗位汇总：组织完整范围内岗位核定编制；缺少有效编制时显示 —。", "Soma dos cargos: quadro aprovado dos cargos em todo o escopo da organização; “—” indica ausência de quadro vigente.")} {localized(locale, "在岗为有效主岗在职、待离职人员；停职仍占编。超编＝占编HC超出核定HC；预算超额还包含预留与审批中HC。未配置预算显示 —，职级不代表部门级次。", "Pessoal ativo inclui colaboradores ativos em cargos principais e em processo de desligamento; afastamentos continuam ocupando vagas. Excesso de quadro = HC ocupado acima do HC aprovado. O excesso de orçamento também inclui reservas e solicitações de HC pendentes. “—” indica orçamento não configurado; nível do cargo não representa a hierarquia departamental.")}</Typography.Paragraph>
    {current && <Space wrap role="group" aria-label={localized(locale, '当前范围组织数量', 'Contagem de unidades no escopo atual')}>
      <Tag color="blue">{localized(locale, '公司', 'Empresas')} {levels.companies}</Tag>
      <Tag color="cyan">BU {levels.businessUnits}</Tag>
      {levels.departments.map(([level, count]) => <Tag key={level}>
        {localized(locale, `${level} 级部门`, `Departamentos de nível ${level}`)} {count}
      </Tag>)}
    </Space>}
    {current && <Typography.Paragraph type="secondary">{localized(locale, "快照：", "Captura:")}{dayjs(current.asOf).format('YYYY-MM-DD HH:mm:ss')}{localized(locale, "；范围核定编制", " · Quadro aprovado do escopo")} {current.summary.approvedHc ?? '—'}{localized(locale, "，在岗", " · Pessoal ativo")} {current.summary.onPostCount ?? '—'}{localized(locale, "；超编", " · Excesso de quadro")} {current.summary.overHc ?? '—'} {localized(locale, "HC，预算超额", "HC · Excesso de orçamento")} {current.summary.budgetOverHc ?? '—'} {localized(locale, "HC。不同层节点数字有包含关系，不叠加。", " HC. Os valores dos níveis inferiores já estão incluídos nos superiores; não some os valores entre níveis.")}{current.historyStartsAt ? `${localized(locale, '历史数据起点：', 'Início dos dados históricos:')}${dayjs(current.historyStartsAt).format('YYYY-MM-DD HH:mm:ss')}。` : ''}</Typography.Paragraph>}
    {current?.warnings.map((warning, index) => <Alert key={index} type="warning" showIcon message={warning} style={{ marginBottom: 8 }} />)}
    {loadError && <Alert type="error" message={localized(locale, "组织图加载失败", "Falha ao carregar o organograma")} description={loadError} action={<Button onClick={() => setRevision(value => value + 1)}>{localized(locale, "重试", "Tentar novamente")}</Button>} />}
    {loading ? <Skeleton active paragraph={{ rows: 6 }} /> : tree ? <div style={{ width: '100%', overflow: 'auto', maxHeight: fullscreen ? '70vh' : '68vh' }}><div ref={chartRef} role="img" data-testid="organization-chart" aria-label={localized(locale, "组织全景树，显示组织名称、层级、编制和在岗", "Organograma completo com nomes, hierarquia, quadro e pessoal ativo")} style={{ width: `max(100%, ${chartDimensions(tree, direction).width}px)`, height: chartDimensions(tree, direction).height, minHeight: 360 }} /></div> : <Empty description={loadError ? localized(locale, "当前组织图不可用", "Organograma indisponível") : query ? localized(locale, "未找到匹配组织", "Nenhuma organização correspondente") : localized(locale, "暂无组织数据", "Nenhum dado organizacional")} />}
    <Drawer title={localized(locale, "职位与预算明细", "Detalhes de cargos e orçamento")} open={detailsOpen && !!current} onClose={() => setDetailsOpen(false)} width="min(1180px, 96vw)">
      <Typography.Paragraph>{localized(locale, "当前范围：", "Escopo atual:")}{fullResponse?.nodes.find(node => node.id === rootId)?.name ?? localized(locale, "全部组织", "Toda a organização")}{localized(locale, "。统计包含完整下级，不随图谱折叠变化。职级来自该时点的职位版本；名称取全局职级字典。", ". Os dados incluem toda a hierarquia subordinada e não mudam quando o organograma é recolhido. O nível vem da versão do cargo válida na data selecionada; o nome vem do dicionário global de níveis.")}</Typography.Paragraph>
      <Typography.Paragraph type="secondary">{localized(locale, "实际超编依据占编HC；预算超额包含预留与审批中需求。以HC为单位，兼岗占编可能使HC与人员去重数不同。金额预算、胜任力评估不在本表计算。", "O excesso de quadro usa o HC ocupado; o excesso de orçamento inclui reservas e solicitações pendentes. Os valores são em HC. Cargos secundários podem fazer o HC diferir da contagem única de colaboradores. Valores monetários e avaliações de competências não são calculados nesta tabela.")}</Typography.Paragraph>
      <Table rowKey="id" size="small" dataSource={current?.positions ?? []} pagination={{ pageSize: 12, showSizeChanger: false }} scroll={{ x: 1050 }} columns={[
        { title: localized(locale, "职位", "Cargo"), dataIndex: 'title', fixed: 'left', width: 180, render: (title, position) => <><strong>{title}</strong><div><Typography.Text type="secondary">{position.code}</Typography.Text></div></> },
        { title: localized(locale, "组织", "Organização"), dataIndex: 'orgUnitId', render: id => fullResponse?.nodes.find(node => node.id === id)?.name ?? '—' },
        { title: localized(locale, "职级", "Nível do cargo"), dataIndex: 'gradeCode', render: (code, position) => code ? `${code} · ${position.gradeName}` : localized(locale, "未配置", "Não configurado") },
        ...[['核定HC','approvedHc'],['占编HC','occupiedHc'],['预留HC','reservedHc'],['审批中HC','pendingHc'],['超编HC','overHc'],['预算超额HC','budgetOverHc']].map(([title, field]) => ({ title, dataIndex: field, width: 96, render: (value: number | null) => value == null ? '—' : (field === 'overHc' || field === 'budgetOverHc') && value > 0 ? <Tag color="red">{value}</Tag> : value })),
      ]} />
      <Typography.Paragraph style={{ marginTop: 16 }}><Link href="/org/positions">{localized(locale, "维护职位、职级及JD", "Gerenciar cargos, níveis e descrições")}</Link> · <Link href="/org/settings">{localized(locale, "维护职级字典与生效变更", "Gerenciar o dicionário de níveis e alterações vigentes")}</Link></Typography.Paragraph>
    </Drawer>
  </div>;
}
