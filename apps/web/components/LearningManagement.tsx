'use client';

import { useMemo, useState } from 'react';
import { useLocale } from './i18n/LocaleProvider';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';

type Asset = { id: string; title: string; description: string | null; fileName: string | null; mimeType: string | null; mediaKind: string; categoryId: string | null; tags: string[]; visibility: string; currentVersion: number; category?: { id: string; name: string; code: string } | null; externalUrl: string | null };
type Version = { id: string; version: number; title: string; summary: string | null; estimatedMinutes: number | null; activities: unknown[]; publishedAt: string | null };
type Course = { id: string; title: string; summary: string | null; category: string | null; status: string; currentVersion: number; versions: Version[] };
type Category = { id: string; name: string; code: string };
type Employee = { id: string; employeeNo: string; fullName: string };
type Question = { id: string; type: string; category: string | null; question: { prompt: string } };

const copy = {
  zh: {
    title: '学习与培训管理', subtitle: '管理课件、课程、学习路径、分配规则、测评、问卷和学员进度。', tabs: ['课件库', '课程与路径', '规则分配', '题库与测评', '问卷', '看板与备注'],
    refresh: '刷新', loading: '正在加载…', retry: '保存失败，请检查输入后重试。', saved: '已保存，数据已刷新。', search: '搜索课件', category: '课件类型', all: '全部', name: '名称', code: '编码', addCategory: '新增类型', titleLabel: '标题', description: '说明', type: '类型', visibility: '可见范围', tags: '标签（逗号分隔）', upload: '上传课件', replace: '替换版本', preview: '预览 / 打开', download: '下载文件', private: '仅管理员', org: '组织可见', public: '公开', noAssets: '暂无课件。', courseware: '课件', categoryGeneral: '通用能力', categoryLeadership: '领导力提升', file: '文件', videoLink: '视频外链', course: '课程', createCourse: '创建课程草稿', editCourse: '编辑课程草稿', courseTitle: '课程名称', summary: '课程简介', estimated: '预计分钟', courseCategory: '课程类别', activities: '课程内容', addActivity: '添加所选课件', remove: '移除', saveDraft: '保存草稿', publish: '发布新版本', published: '已发布', draft: '草稿', path: '学习路径', pathTitle: '路径名称', addPathCourse: '加入所选课程版本', createPath: '创建路径草稿', savePath: '保存路径草稿', publishPath: '发布路径', courseSequence: '路径课程顺序', noCourses: '先创建并发布一门课程。', assign: '规则分配', learnerSearch: '查找员工', employeeIds: '已选学员', orgUnitIds: '组织单元 ID（逗号分隔）', positionIds: '岗位 ID（逗号分隔）', hireFrom: '入职日期从', hireTo: '入职日期至', dueDate: '截止日期', previewAudience: '预览学员', createAssignments: '发布学习任务', matched: '匹配学员', chooseVersion: '发布课程版本', bank: '题库', questionType: '题型', single: '单选题', multiple: '多选题', trueFalse: '判断题', blank: '填空题', written: '简答题', prompt: '题目', options: '选项（逗号分隔）', answer: '标准答案（逗号分隔）', addQuestion: '加入题库', assessment: '测评', passPercent: '通过分数 %', createAssessment: '发布测评', selectQuestions: '选择题目', survey: '问卷', surveyTitle: '问卷名称', anonymous: '匿名收集', question: '题目', choice: '单选', multiChoice: '多选', scale: '评分', text: '文字回答', addSurveyQuestion: '添加题目', publishSurvey: '发布问卷', results: '查看问卷分布', responseCount: '份回复', suppressed: '样本少于 5 份，匿名分布已隐藏。', analytics: '学习看板', assignments: '学习任务', sessions: '培训场次', attempts: '测评提交', averageScore: '平均得分', trainerNotes: '培训官私密备注', employeeId: '员工 ID', note: '备注内容', saveNote: '保存备注', privateHint: '仅具备培训官备注权限的人员可查看；不会展示给学员。', status: '状态', error: '发生错误', empty: '暂无数据', open: '打开', removeQuestion: '删除题目', save: '保存', selected: '已选择', replaceHint: '替换文件会创建新版本，已发布课程继续使用原版本。', previewHint: 'PDF 和图片可预览，Office 文件可下载或由系统打开；视频通过外链播放。', noPermission: '当前账号没有学习管理权限。', courses: '课程', pathCourses: '课程版本', employees: '员工', noMatches: '没有匹配员工。', chooseAsset: '选择课件', chooseCourse: '选择课程', categoryHelp: '按课件用途分类，例如通用能力、领导力提升。', lifecycle: '已发布课程版本会固定课件版本。',
  },
  pt: {
    title: 'Aprendizagem e treinamento', subtitle: 'Gerencie materiais, cursos, trilhas, regras de atribuição, avaliações, pesquisas e progresso.', tabs: ['Materiais', 'Cursos e trilhas', 'Atribuição', 'Banco e avaliações', 'Pesquisas', 'Painel e notas'],
    refresh: 'Atualizar', loading: 'Carregando…', retry: 'Falha ao salvar. Revise os dados e tente novamente.', saved: 'Salvo e atualizado.', search: 'Buscar material', category: 'Tipo de material', all: 'Todos', name: 'Nome', code: 'Código', addCategory: 'Adicionar tipo', titleLabel: 'Título', description: 'Descrição', type: 'Tipo', visibility: 'Visibilidade', tags: 'Tags (separadas por vírgula)', upload: 'Enviar material', replace: 'Substituir versão', preview: 'Visualizar / abrir', download: 'Baixar arquivo', private: 'Somente admins', org: 'Organização', public: 'Público', noAssets: 'Nenhum material ainda.', courseware: 'Material', categoryGeneral: 'Competências gerais', categoryLeadership: 'Liderança', file: 'Arquivo', videoLink: 'Link de vídeo', course: 'Curso', createCourse: 'Criar rascunho', editCourse: 'Editar rascunho', courseTitle: 'Nome do curso', summary: 'Resumo', estimated: 'Minutos estimados', courseCategory: 'Categoria', activities: 'Conteúdo do curso', addActivity: 'Adicionar material selecionado', remove: 'Remover', saveDraft: 'Salvar rascunho', publish: 'Publicar versão', published: 'Publicado', draft: 'Rascunho', path: 'Trilha de aprendizagem', pathTitle: 'Nome da trilha', addPathCourse: 'Adicionar versão selecionada', createPath: 'Criar trilha', savePath: 'Salvar trilha', publishPath: 'Publicar trilha', courseSequence: 'Ordem dos cursos', noCourses: 'Crie e publique um curso primeiro.', assign: 'Atribuição por regras', learnerSearch: 'Buscar funcionários', employeeIds: 'Pessoas selecionadas', orgUnitIds: 'IDs das unidades (separados por vírgula)', positionIds: 'IDs dos cargos (separados por vírgula)', hireFrom: 'Admissão desde', hireTo: 'Admissão até', dueDate: 'Prazo', previewAudience: 'Pré-visualizar público', createAssignments: 'Atribuir aprendizagem', matched: 'Pessoas correspondentes', chooseVersion: 'Versão publicada', bank: 'Banco de questões', questionType: 'Tipo', single: 'Múltipla escolha', multiple: 'Múltipla seleção', trueFalse: 'Verdadeiro / falso', blank: 'Preencher lacuna', written: 'Resposta escrita', prompt: 'Pergunta', options: 'Opções (separadas por vírgula)', answer: 'Resposta correta', addQuestion: 'Adicionar ao banco', assessment: 'Avaliação', passPercent: 'Nota mínima %', createAssessment: 'Publicar avaliação', selectQuestions: 'Selecionar questões', survey: 'Pesquisa', surveyTitle: 'Nome da pesquisa', anonymous: 'Coleta anônima', question: 'Pergunta', choice: 'Escolha', multiChoice: 'Seleção múltipla', scale: 'Escala', text: 'Texto', addSurveyQuestion: 'Adicionar pergunta', publishSurvey: 'Publicar pesquisa', results: 'Ver distribuição', responseCount: 'respostas', suppressed: 'Distribuição anônima oculta abaixo de 5 respostas.', analytics: 'Painel de aprendizagem', assignments: 'Atribuições', sessions: 'Sessões', attempts: 'Avaliações enviadas', averageScore: 'Nota média', trainerNotes: 'Notas privadas do instrutor', employeeId: 'ID do funcionário', note: 'Nota', saveNote: 'Salvar nota', privateHint: 'Visível somente a instrutores autorizados; nunca é exibida ao aluno.', status: 'Status', error: 'Ocorreu um erro', empty: 'Sem dados', open: 'Abrir', removeQuestion: 'Excluir pergunta', save: 'Salvar', selected: 'Selecionado', replaceHint: 'A substituição cria uma nova versão; cursos publicados continuam fixados na versão anterior.', previewHint: 'PDF e imagens podem ser visualizados; arquivos Office podem ser baixados/abertos; vídeos usam links externos.', noPermission: 'A conta não tem acesso à administração de aprendizagem.', courses: 'Cursos', pathCourses: 'Versões dos cursos', employees: 'Funcionários', noMatches: 'Nenhum funcionário encontrado.', chooseAsset: 'Escolher material', chooseCourse: 'Escolher curso', categoryHelp: 'Classifique por finalidade, como competências gerais ou liderança.', lifecycle: 'Cursos publicados mantêm a versão exata do material.',
  },
} as const;

type Props = { api: WorkspaceApi; file: (path: string) => Promise<Blob>; permissionCodes: string[]; tenantPermissionCodes?: string[] };
const parseIds = (value: string) => [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function LearningManagement({ api, file, permissionCodes, tenantPermissionCodes = permissionCodes }: Props) {
  const { locale } = useLocale();
  const t = locale === 'pt-BR' ? copy.pt : copy.zh;
  const [tab, setTab] = useState(0);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canManage = tenantPermissionCodes.includes('learning.course_manage');
  const canCourseware = tenantPermissionCodes.includes('learning.courseware_manage');
  const canAssign = permissionCodes.includes('learning.assign');
  const canAssess = tenantPermissionCodes.includes('learning.assessment_manage');
  const canSurvey = tenantPermissionCodes.includes('learning.survey_manage');
  const canAnalytics = tenantPermissionCodes.includes('learning.analytics.read');
  const canNotes = permissionCodes.includes('learning.trainer_notes.read') || permissionCodes.includes('learning.trainer_notes.write');
  const act = async (work: () => Promise<unknown>, success: string = t.saved) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t.retry); }
    finally { setBusy(false); }
  };
  const hasAdmin = canManage || canCourseware || canAssign || canAssess || canSurvey || canAnalytics || canNotes;
  return <section className="panel" aria-label={t.title}>
    <div className="panel-heading"><div><h2>{t.title}</h2><p className="muted">{t.subtitle}</p></div><button disabled={busy} onClick={() => setRevision(value => value + 1)}>{t.refresh}</button></div>
    <nav aria-label={t.title} style={{ display: 'flex', overflowX: 'auto', gap: 8, marginBottom: 22 }}>
      {t.tabs.map((label, index) => <button key={label} type="button" aria-pressed={tab === index} className={tab === index ? 'active' : ''} onClick={() => setTab(index)}>{label}</button>)}
    </nav>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status" className="notice">{message}</p>}
    {!hasAdmin ? <p className="empty">{t.noPermission}</p> : <>
      {tab === 0 && (canCourseware || canManage || permissionCodes.includes('learning.read')) && <CoursewareLibrary api={api} file={file} busy={busy} act={act} revision={revision} canManage={canCourseware} t={t} />}
      {tab === 1 && <CourseAndPathEditor api={api} busy={busy} act={act} revision={revision} canManage={canManage} t={t} />}
      {tab === 2 && <AssignmentManager api={api} busy={busy} act={act} revision={revision} canAssign={canAssign} t={t} />}
      {tab === 3 && <AssessmentManager api={api} busy={busy} act={act} revision={revision} canManage={canAssess} t={t} />}
      {tab === 4 && <SurveyManager api={api} busy={busy} act={act} revision={revision} canManage={canSurvey} canAnalytics={canAnalytics} t={t} />}
      {tab === 5 && <AnalyticsAndNotes api={api} busy={busy} act={act} revision={revision} canAnalytics={canAnalytics} canNotes={canNotes} canWriteNotes={permissionCodes.includes('learning.trainer_notes.write')} t={t} />}
    </>}
  </section>;
}

type T = (typeof copy)[keyof typeof copy];
type Act = (work: () => Promise<unknown>, success?: string) => Promise<void>;

function CoursewareLibrary({ api, file, busy, act, revision, canManage, t }: Pick<Props, 'api' | 'file'> & { busy: boolean; act: Act; revision: number; canManage: boolean; t: T }) {
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<{ title: string; url: string; mime: string } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const categories = useWorkspaceData<Category[]>(api, '/learning/courseware/categories', revision);
  const assets = useWorkspaceData<Asset[]>(api, `/learning/courseware${categoryFilter || search ? `?${categoryFilter ? `categoryId=${encodeURIComponent(categoryFilter)}` : ''}${categoryFilter && search ? '&' : ''}${search ? `search=${encodeURIComponent(search)}` : ''}` : ''}`, revision);
  const open = async (asset: Asset) => {
    setPreviewError('');
    try {
      const result = await api<{ externalUrl?: string; contentUrl?: string; contentPath?: string }>(`/learning/courseware/${asset.id}/content?version=${asset.currentVersion}`);
      if (asset.mediaKind === 'video_link' || result.externalUrl) { const url = result.externalUrl ?? asset.externalUrl; if (url) window.open(url, '_blank', 'noopener,noreferrer'); else throw Error(t.error); return; }
      if (result.contentPath) { const url = result.contentPath; if (asset.mimeType?.includes('pdf') || asset.mimeType?.startsWith('image/')) setPreview({ title: asset.title, url, mime: asset.mimeType }); else window.open(url, '_blank', 'noopener,noreferrer'); return; }
      if (result.contentUrl) { if (asset.mimeType?.includes('pdf') || asset.mimeType?.startsWith('image/')) setPreview({ title: asset.title, url: result.contentUrl, mime: asset.mimeType }); else window.open(result.contentUrl, '_blank', 'noopener,noreferrer'); return; }
      const blob = await file(result.contentPath ?? `/learning/courseware/${asset.id}/content?version=${asset.currentVersion}`);
      const url = URL.createObjectURL(blob);
      setPreview({ title: asset.title, url, mime: asset.mimeType ?? blob.type });
    } catch (failure) { setPreviewError(failure instanceof Error ? failure.message : t.error); }
  };
  const createCategory = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget));
    void act(() => api('/learning/courseware/categories', 'POST', { name: String(values.name), code: String(values.code) })); event.currentTarget.reset();
  };
  const upload = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    const video = String(data.get('mediaKind')) === 'video_link';
    if (!String(data.get('categoryId') ?? '')) data.delete('categoryId');
    if (!String(data.get('externalUrl') ?? '').trim()) data.delete('externalUrl');
    if (!data.get('file') || (data.get('file') as File).size === 0) data.delete('file');
    if (video) data.delete('file');
    void act(async () => { await api('/learning/courseware', 'POST', data); form.reset(); });
  };
  const replace = (event: React.FormEvent<HTMLFormElement>, asset: Asset) => {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    data.set('title', asset.title); data.set('mediaKind', asset.mediaKind); if (asset.categoryId) data.set('categoryId', asset.categoryId);
    if (!String(data.get('externalUrl') ?? '').trim()) data.delete('externalUrl');
    if (!data.get('file') || (data.get('file') as File).size === 0) data.delete('file');
    void act(async () => { await api(`/learning/courseware/${asset.id}`, 'PUT', data); form.reset(); });
  };
  return <div>
    <p className="muted">{t.previewHint} {t.replaceHint}</p>
    {canManage && <div className="budget-grid" style={{ marginBottom: 20 }}>
      <form className="budget-card" onSubmit={createCategory} aria-label={t.addCategory}><h3>{t.addCategory}</h3><p className="muted">{t.categoryHelp}</p><label>{t.name}<input name="name" required maxLength={100} /></label><label>{t.code}<input name="code" required maxLength={60} /></label><button className="primary" disabled={busy}>{t.save}</button></form>
      <form className="budget-card" onSubmit={upload} aria-label={t.upload}><h3>{t.upload}</h3><label>{t.titleLabel}<input name="title" required maxLength={200} /></label><label>{t.description}<input name="description" maxLength={2000} /></label><label>{t.category}<select name="categoryId"><option value="">{t.all}</option>{categories.data?.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><label>{t.type}<select name="mediaKind"><option value="pdf">PDF</option><option value="image">{localeText(t,'图片','Imagem')}</option><option value="office">Office</option><option value="audio">{localeText(t,'音频','Áudio')}</option><option value="video_link">{t.videoLink}</option><option value="file">{t.file}</option></select></label><label>{t.visibility}<select name="visibility"><option value="ORGANIZATION">{t.org}</option><option value="PRIVATE">{t.private}</option><option value="PUBLIC">{t.public}</option></select></label><label>{t.tags}<input name="tags" maxLength={1000} /></label><label>{t.file}<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav" /></label><label>{t.videoLink}<input name="externalUrl" type="url" placeholder="https://" /></label><button className="primary" disabled={busy}>{t.upload}</button></form>
    </div>}
    <form className="inline-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); setSearch(String(data.get('search') ?? '').trim()); }}><label>{t.search}<input name="search" maxLength={100} /></label><label>{t.category}<select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">{t.all}</option>{categories.data?.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label><button>{t.search}</button></form>
    {categories.error && <p role="alert">{categories.error}</p>}{assets.error && <p role="alert">{assets.error}</p>}{assets.loading && <p role="status">{t.loading}</p>}{previewError && <p role="alert">{previewError}</p>}
    <div className="budget-grid">{assets.data?.map(asset => <article className="budget-card" key={asset.id}><h3>{asset.title}</h3><p>{asset.category?.name ?? t.courseware} · {asset.mediaKind} · v{asset.currentVersion}</p>{asset.description && <p>{asset.description}</p>}{asset.tags?.length > 0 && <p>{asset.tags.join(' · ')}</p>}<p>{asset.fileName ?? asset.externalUrl ?? ''}</p><button type="button" disabled={busy} onClick={() => void open(asset)}>{t.preview}</button>{canManage && <details style={{ marginTop: 12 }}><summary>{t.replace}</summary><form onSubmit={event => replace(event, asset)} className="form-grid"><label>{t.tags}<input type="text" name="tags" defaultValue={asset.tags.join(', ')} maxLength={1000} /></label><label>{t.file}<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav" /></label><label>{t.videoLink}<input name="externalUrl" type="url" placeholder="https://" /></label><button disabled={busy}>{t.replace}</button></form></details>}</article>)}</div>
    {assets.data?.length === 0 && <p className="empty">{t.noAssets}</p>}
    {preview && <section className="budget-card" style={{ marginTop: 18 }} aria-label={t.preview}><div className="panel-heading"><h3>{preview.title}</h3><button type="button" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>{t.remove}</button></div>{preview.mime.includes('pdf') ? <iframe title={preview.title} src={preview.url} style={{ width: '100%', minHeight: 560, border: '1px solid #e5e9f2', borderRadius: 8 }} /> : preview.mime.startsWith('image/') ? <img alt={preview.title} src={preview.url} style={{ maxWidth: '100%', maxHeight: 600, objectFit: 'contain' }} /> : <a href={preview.url} download>{t.download}</a>}</section>}
  </div>;
}

function CourseAndPathEditor({ api, busy, act, revision, canManage, t }: { api: WorkspaceApi; busy: boolean; act: Act; revision: number; canManage: boolean; t: T }) {
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [title, setTitle] = useState(''); const [summary, setSummary] = useState(''); const [category, setCategory] = useState(''); const [estimatedMinutes, setEstimatedMinutes] = useState(0);
  const [activities, setActivities] = useState<Record<string, unknown>[]>([]);
  const [pathId, setPathId] = useState(''); const [pathTitle, setPathTitle] = useState(''); const [pathCourseIds, setPathCourseIds] = useState<string[]>([]);
  const courses = useWorkspaceData<Course[]>(api, '/learning/courses', revision);
  const paths = useWorkspaceData<any[]>(api, '/learning/paths', revision);
  const assets = useWorkspaceData<Asset[]>(api, '/learning/courseware', revision);
  const current = courses.data?.find(course => course.id === selectedCourseId);
  const publishedVersions = useMemo(() => (courses.data ?? []).flatMap(course => course.versions.filter(version => version.publishedAt).map(version => ({ ...version, courseTitle: course.title }))), [courses.data]);
  const loadCourse = async (id: string) => {
    setSelectedCourseId(id);
    const course = courses.data?.find(item => item.id === id);
    if (!id || !course) { setTitle(''); setSummary(''); setCategory(''); setActivities([]); return; }
    setTitle(course.title); setSummary(course.summary ?? ''); setCategory(course.category ?? '');
    const detail = await api<Course>(`/learning/courses/${id}`);
    const version = detail.versions?.[0];
    setEstimatedMinutes(version?.estimatedMinutes ?? 0); setActivities(Array.isArray(version?.activities) ? version.activities.filter(object) : []);
  };
  const saveCourse = () => void act(async () => {
    const body = { title: title.trim(), summary, category, estimatedMinutes: Number(estimatedMinutes) || undefined, activities };
    if (!title.trim()) throw Error('请输入课程名称。');
    if (selectedCourseId) await api(`/learning/courses/${selectedCourseId}`, 'PATCH', body);
    else { const created = await api<Course>('/learning/courses', 'POST', body); setSelectedCourseId(created.id); }
  });
  const addActivity = () => {
    const asset = assets.data?.find(item => item.id === selectedAssetId); if (!asset) return;
    setActivities(items => [...items, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type: 'courseware', assetId: asset.id, title: asset.title, required: true }]);
  };
  const addPathCourse = () => { if (!pathCourseIds.includes(selectedAssetId)) setPathCourseIds(ids => [...ids, selectedAssetId]); };
  const savePath = () => void act(async () => {
    if (!pathTitle.trim() || !pathCourseIds.length) throw Error('请填写路径名称并至少选择一门已发布课程。');
    const coursesPayload = pathCourseIds.map((courseVersionId, index) => ({ courseVersionId, required: true, prerequisiteCourseVersionIds: pathCourseIds.slice(0, index) }));
    if (pathId) await api(`/learning/paths/${pathId}`, 'PUT', { title: pathTitle, courses: coursesPayload });
    else { const path = await api<{ id: string }>('/learning/paths', 'POST', { title: pathTitle, courses: coursesPayload }); setPathId(path.id); }
  });
  const choosePath = (id: string) => {
    setPathId(id); const path = paths.data?.find(item => item.id === id); if (!path) return;
    setPathTitle(path.title); const version = path.versions?.[0];
    setPathCourseIds(Array.isArray(version?.courses) ? version.courses.map((item: any) => item.courseVersionId).filter(Boolean) : []);
  };
  if (!canManage) return <p className="empty">{t.noPermission}</p>;
  return <div>
    <p className="muted">{t.lifecycle}</p>
    {courses.error && <p role="alert">{courses.error}</p>}{courses.loading && <p role="status">{t.loading}</p>}
    <div className="budget-card">
      <h3>{t.course}</h3>
      <div className="form-grid"><label>{t.chooseCourse}<select value={selectedCourseId} onChange={event => void loadCourse(event.target.value)}><option value="">{t.createCourse}</option>{courses.data?.map(course => <option value={course.id} key={course.id}>{course.title} · {course.status}</option>)}</select></label><label>{t.status}<input value={current?.status ?? t.draft} readOnly /></label><label>{t.courseTitle}<input value={title} onChange={event => setTitle(event.target.value)} maxLength={200} /></label><label>{t.courseCategory}<input value={category} onChange={event => setCategory(event.target.value)} maxLength={100} /></label><label>{t.summary}<textarea value={summary} onChange={event => setSummary(event.target.value)} rows={3} maxLength={2000} /></label><label>{t.estimated}<input type="number" value={estimatedMinutes} onChange={event => setEstimatedMinutes(Number(event.target.value))} min={0} max={100000} /></label></div>
      <h4>{t.activities}</h4><div className="inline-form"><label>{t.chooseAsset}<select value={selectedAssetId} onChange={event => setSelectedAssetId(event.target.value)}><option value="">{t.all}</option>{assets.data?.map(asset => <option value={asset.id} key={asset.id}>{asset.title}</option>)}</select></label><button type="button" disabled={!selectedAssetId || busy} onClick={addActivity}>{t.addActivity}</button></div>
      {activities.map((activity, index) => <div key={String(activity.id ?? index)} className="leader-history"><div><strong>{index + 1}. {String(activity.title ?? activity.assetId ?? '')}</strong><label><input type="checkbox" checked={activity.required !== false} onChange={event => setActivities(items => items.map((item, itemIndex) => itemIndex === index ? { ...item, required: event.target.checked } : item))} />{localeText(t, '必修', 'Obrigatório')}</label><button type="button" onClick={() => setActivities(items => items.filter((_, itemIndex) => itemIndex !== index))}>{t.remove}</button></div></div>)}
      <div className="inline-form"><button disabled={busy} onClick={saveCourse}>{t.saveDraft}</button>{selectedCourseId && current?.status !== 'ARCHIVED' && <button className="primary" disabled={busy} onClick={() => void act(() => api(`/learning/courses/${selectedCourseId}/publish`, 'POST'))}>{t.publish}</button>}</div>
    </div>
    <div className="budget-card" style={{ marginTop: 18 }}><h3>{t.path}</h3><div className="form-grid"><label>{t.chooseCourse}<select value={pathId} onChange={event => choosePath(event.target.value)}><option value="">{t.createPath}</option>{paths.data?.map(path => <option key={path.id} value={path.id}>{path.title} · {path.status}</option>)}</select></label><label>{t.pathTitle}<input value={pathTitle} onChange={event => setPathTitle(event.target.value)} maxLength={200} /></label></div><div className="inline-form"><label>{t.pathCourses}<select value={selectedAssetId} onChange={event => setSelectedAssetId(event.target.value)}><option value="">{t.chooseVersion}</option>{publishedVersions.map(version => <option value={version.id} key={version.id}>{version.courseTitle} · v{version.version}</option>)}</select></label><button type="button" disabled={!selectedAssetId || busy} onClick={addPathCourse}>{t.addPathCourse}</button></div><ol>{pathCourseIds.map((id, index) => <li key={`${id}-${index}`}>{publishedVersions.find(version => version.id === id)?.courseTitle ?? id} <button type="button" onClick={() => setPathCourseIds(ids => ids.filter((_, itemIndex) => itemIndex !== index))}>{t.remove}</button></li>)}</ol><button disabled={busy || !pathCourseIds.length} onClick={savePath}>{pathId ? t.savePath : t.createPath}</button>{pathId && paths.data?.find(path => path.id === pathId)?.status !== 'PUBLISHED' && <button className="primary" disabled={busy} onClick={() => void act(() => api(`/learning/paths/${pathId}/publish`, 'POST'))}>{t.publishPath}</button>}</div>
    {!publishedVersions.length && <p className="empty">{t.noCourses}</p>}
  </div>;
}

function AssignmentManager({ api, busy, act, revision, canAssign, t }: { api: WorkspaceApi; busy: boolean; act: Act; revision: number; canAssign: boolean; t: T }) {
  const [courseVersionId, setCourseVersionId] = useState(''); const [search, setSearch] = useState(''); const [employeeIds, setEmployeeIds] = useState<string[]>([]); const [orgUnitIds, setOrgUnitIds] = useState(''); const [positionIds, setPositionIds] = useState(''); const [hiredFrom, setHiredFrom] = useState(''); const [hiredTo, setHiredTo] = useState(''); const [dueDate, setDueDate] = useState(''); const [preview, setPreview] = useState<{ matchedCount: number; employees: Employee[] } | null>(null);
  const courses = useWorkspaceData<Course[]>(api, '/learning/courses', revision);
  const employees = useWorkspaceData<Employee[]>(api, search.trim() ? `/learning-assignments/eligible-employees?search=${encodeURIComponent(search.trim())}` : null, revision);
  const versions = (courses.data ?? []).flatMap(course => course.versions.filter(version => version.publishedAt).map(version => ({ id: version.id, title: version.title, version: version.version })));
  const rule = { ...(employeeIds.length ? { employeeIds } : {}), ...(parseIds(orgUnitIds).length ? { orgUnitIds: parseIds(orgUnitIds) } : {}), ...(parseIds(positionIds).length ? { positionIds: parseIds(positionIds) } : {}), ...(hiredFrom ? { hiredFrom } : {}), ...(hiredTo ? { hiredTo } : {}), statuses: ['ACTIVE', 'PENDING_EXIT'] };
  if (!canAssign) return <p className="empty">{t.noPermission}</p>;
  const previewAudience = () => void act(async () => { if (!courseVersionId) throw Error('请选择已发布课程版本。'); const result = await api<typeof preview>('/learning/assignments/preview', 'POST', { courseVersionId, rule }); setPreview(result); }, t.saved);
  return <div className="budget-card"><h3>{t.assign}</h3><p className="muted">{localeText(t, '规则预览显示匹配解释；发布后会保存员工快照。', 'A prévia mostra o público; a publicação salva uma lista de pessoas correspondente.')}</p><div className="form-grid"><label>{t.chooseVersion}<select value={courseVersionId} onChange={event => setCourseVersionId(event.target.value)}><option value="">{t.all}</option>{versions.map(version => <option key={version.id} value={version.id}>{version.title} · v{version.version}</option>)}</select></label><label>{t.dueDate}<input type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} /></label><label>{t.orgUnitIds}<input value={orgUnitIds} onChange={event => setOrgUnitIds(event.target.value)} placeholder="UUID, UUID" /></label><label>{t.positionIds}<input value={positionIds} onChange={event => setPositionIds(event.target.value)} placeholder="UUID, UUID" /></label><label>{t.hireFrom}<input type="date" value={hiredFrom} onChange={event => setHiredFrom(event.target.value)} /></label><label>{t.hireTo}<input type="date" value={hiredTo} onChange={event => setHiredTo(event.target.value)} /></label></div>
    <form className="inline-form" onSubmit={event => { event.preventDefault(); setSearch(String(new FormData(event.currentTarget).get('search') ?? '')); }}><label>{t.learnerSearch}<input name="search" maxLength={100} /></label><button>{t.learnerSearch}</button></form>{employees.loading && <p role="status">{t.loading}</p>}{employees.error && <p role="alert">{employees.error}</p>}<fieldset><legend>{t.employeeIds}</legend>{employees.data?.map(employee => <label key={employee.id} style={{ flexDirection: 'row', alignItems: 'center', margin: '8px 0' }}><input type="checkbox" checked={employeeIds.includes(employee.id)} onChange={event => setEmployeeIds(ids => event.target.checked ? [...ids, employee.id] : ids.filter(id => id !== employee.id))} />{employee.employeeNo} · {employee.fullName}</label>)}{search && employees.data?.length === 0 && <p className="empty">{t.noMatches}</p>}</fieldset>
    <div className="inline-form"><button type="button" disabled={busy} onClick={previewAudience}>{t.previewAudience}</button>{preview && <button className="primary" type="button" disabled={busy} onClick={() => void act(() => api('/learning/assignments', 'POST', { courseVersionId, rule, ...(dueDate ? { dueDate } : {}) }))}>{t.createAssignments}</button>}</div>{preview && <section className="budget-card" aria-live="polite"><h4>{t.matched}：{preview.matchedCount}</h4><ul>{preview.employees.slice(0, 100).map(employee => <li key={employee.id}>{employee.employeeNo} · {employee.fullName}</li>)}</ul></section>}</div>;
}

function AssessmentManager({ api, busy, act, revision, canManage, t }: { api: WorkspaceApi; busy: boolean; act: Act; revision: number; canManage: boolean; t: T }) {
  const [type, setType] = useState('single_choice'); const [prompt, setPrompt] = useState(''); const [options, setOptions] = useState(''); const [answer, setAnswer] = useState(''); const [category, setCategory] = useState(''); const [selected, setSelected] = useState<string[]>([]); const [assessmentTitle, setAssessmentTitle] = useState(''); const [passPercent, setPassPercent] = useState(70);
  const bank = useWorkspaceData<Question[]>(api, canManage ? '/learning/question-bank' : null, revision);
  const labels: Record<string, string> = { single_choice: t.single, multiple_choice: t.multiple, true_false: t.trueFalse, fill_blank: t.blank, written: t.written };
  if (!canManage) return <p className="empty">{t.noPermission}</p>;
  const addQuestion = () => void act(() => api('/learning/question-bank', 'POST', { type, category, question: { prompt, ...(options ? { options: options.split(',').map(value => value.trim()).filter(Boolean) } : {}), ...(answer ? { correctAnswer: type === 'multiple_choice' ? answer.split(',').map(value => value.trim()) : answer } : {}) } }));
  const publishAssessment = () => void act(async () => { if (!assessmentTitle.trim() || !selected.length) throw Error('填写测评名称并选择至少一道题目。'); await api('/learning/assessments', 'POST', { title: assessmentTitle, passPercent, bankItemIds: selected }); setAssessmentTitle(''); setSelected([]); });
  return <div className="budget-grid"><section className="budget-card"><h3>{t.bank}</h3><div className="form-grid"><label>{t.questionType}<select value={type} onChange={event => setType(event.target.value)}>{Object.entries(labels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label>{t.category}<input value={category} onChange={event => setCategory(event.target.value)} maxLength={100} /></label><label>{t.prompt}<textarea value={prompt} onChange={event => setPrompt(event.target.value)} rows={3} maxLength={1000} /></label>{['single_choice', 'multiple_choice', 'true_false'].includes(type) && <label>{t.options}<input value={options} onChange={event => setOptions(event.target.value)} placeholder={type === 'true_false' ? 'true,false' : ''} /></label>}{type !== 'written' && <label>{t.answer}<input value={answer} onChange={event => setAnswer(event.target.value)} /></label>}</div><button className="primary" disabled={busy || !prompt.trim()} onClick={addQuestion}>{t.addQuestion}</button></section><section className="budget-card"><h3>{t.assessment}</h3><label>{t.titleLabel}<input value={assessmentTitle} onChange={event => setAssessmentTitle(event.target.value)} maxLength={200} /></label><label>{t.passPercent}<input type="number" value={passPercent} onChange={event => setPassPercent(Number(event.target.value))} min={0} max={100} /></label><fieldset><legend>{t.selectQuestions}</legend>{bank.loading && <p role="status">{t.loading}</p>}{bank.error && <p role="alert">{bank.error}</p>}{bank.data?.map(item => <label key={item.id} style={{ flexDirection: 'row', alignItems: 'center', margin: '8px 0' }}><input type="checkbox" checked={selected.includes(item.id)} onChange={event => setSelected(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} /><span>{labels[item.type] ?? item.type} · {item.question.prompt}</span></label>)}</fieldset><button className="primary" disabled={busy || !selected.length} onClick={publishAssessment}>{t.createAssessment}</button></section></div>;
}

function SurveyManager({ api, busy, act, revision, canManage, canAnalytics, t }: { api: WorkspaceApi; busy: boolean; act: Act; revision: number; canManage: boolean; canAnalytics: boolean; t: T }) {
  const [title, setTitle] = useState(''); const [anonymous, setAnonymous] = useState(true); const [questions, setQuestions] = useState<Array<{ id: string; type: string; prompt: string; options: string[] }>>([]); const [prompt, setPrompt] = useState(''); const [type, setType] = useState('choice'); const [options, setOptions] = useState(''); const [surveyId, setSurveyId] = useState('');
  const results = useWorkspaceData<any>(api, canAnalytics && surveyId ? `/learning/surveys/${surveyId}/results` : null, revision);
  const addQuestion = () => { if (!prompt.trim()) return; setQuestions(items => [...items, { id: `${Date.now()}`, type, prompt: prompt.trim(), options: ['choice', 'multi_choice'].includes(type) ? options.split(',').map(value => value.trim()).filter(Boolean) : [] }]); setPrompt(''); };
  const publish = () => void act(async () => { if (!title.trim() || !questions.length) throw Error('填写问卷名称并至少添加一道题目。'); const survey = await api<{ id: string }>('/learning/surveys', 'POST', { title, anonymous, questions }); setSurveyId(survey.id); setTitle(''); setQuestions([]); });
  return <div className="budget-grid">{canManage && <section className="budget-card"><h3>{t.survey}</h3><label>{t.surveyTitle}<input value={title} onChange={event => setTitle(event.target.value)} maxLength={200} /></label><label style={{ flexDirection: 'row', alignItems: 'center', margin: '14px 0' }}><input type="checkbox" checked={anonymous} onChange={event => setAnonymous(event.target.checked)} />{t.anonymous}</label><div className="form-grid"><label>{t.question}<textarea value={prompt} onChange={event => setPrompt(event.target.value)} rows={2} /></label><label>{t.questionType}<select value={type} onChange={event => setType(event.target.value)}><option value="choice">{t.choice}</option><option value="multi_choice">{t.multiChoice}</option><option value="scale">{t.scale}</option><option value="text">{t.text}</option></select></label>{['choice', 'multi_choice'].includes(type) && <label>{t.options}<input value={options} onChange={event => setOptions(event.target.value)} /></label>}</div><button type="button" disabled={!prompt.trim()} onClick={addQuestion}>{t.addSurveyQuestion}</button><ol>{questions.map((question, index) => <li key={question.id}>{index + 1}. {question.prompt} <button onClick={() => setQuestions(items => items.filter(item => item.id !== question.id))}>{t.remove}</button></li>)}</ol><button className="primary" disabled={busy || !questions.length} onClick={publish}>{t.publishSurvey}</button></section>}
    {canAnalytics && <section className="budget-card"><h3>{t.results}</h3><label>{t.surveyTitle}<input value={surveyId} onChange={event => setSurveyId(event.target.value)} placeholder="Survey UUID" /></label>{results.error && <p role="alert">{results.error}</p>}{results.data && (results.data.suppressed ? <p className="notice">{t.suppressed}</p> : <><p>{results.data.responseCount} {t.responseCount}</p>{results.data.distributions?.map((item: any) => <div key={item.questionId}><h4>{item.prompt}</h4>{item.counts.map((count: any) => <p key={count.value}>{count.value}：{count.count}</p>)}</div>)}</>)}</section>}
  </div>;
}

function AnalyticsAndNotes({ api, busy, act, revision, canAnalytics, canNotes, canWriteNotes, t }: { api: WorkspaceApi; busy: boolean; act: Act; revision: number; canAnalytics: boolean; canNotes: boolean; canWriteNotes: boolean; t: T }) {
  const [employeeId, setEmployeeId] = useState(''); const [note, setNote] = useState('');
  const analytics = useWorkspaceData<any>(api, canAnalytics ? '/learning/analytics' : null, revision);
  const notes = useWorkspaceData<any[]>(api, canNotes && employeeId ? `/learning/employees/${employeeId}/trainer-notes` : null, revision);
  return <div>{canAnalytics && <section><h3>{t.analytics}</h3>{analytics.error && <p role="alert">{analytics.error}</p>}{analytics.loading && <p role="status">{t.loading}</p>}{analytics.data && <div className="budget-grid"><Metric title={t.assignments} items={analytics.data.assignments} /><Metric title={t.sessions} items={analytics.data.sessions} /><article className="budget-card"><span>{t.attempts}</span><strong>{analytics.data.assessments?.attemptCount ?? 0}</strong><p>{t.averageScore}：{analytics.data.assessments?.averageScorePercent == null ? '—' : `${Math.round(analytics.data.assessments.averageScorePercent)}%`}</p></article></div>}</section>}
    {canNotes && <section className="budget-card" style={{ marginTop: 18 }}><h3>{t.trainerNotes}</h3><p className="muted">{t.privateHint}</p><label>{t.employeeId}<input value={employeeId} onChange={event => setEmployeeId(event.target.value.trim())} /></label>{canWriteNotes && <><label>{t.note}<textarea value={note} onChange={event => setNote(event.target.value)} maxLength={4000} rows={4} /></label><button disabled={busy || !employeeId || !note.trim()} onClick={() => void act(async () => { await api('/learning/trainer-notes', 'POST', { employeeId, note }); setNote(''); })}>{t.saveNote}</button></>}{notes.error && <p role="alert">{notes.error}</p>}{notes.data?.map(item => <article key={item.id} className="budget-card" style={{ marginTop: 10 }}><p>{new Date(item.createdAt).toLocaleString()} · {item.authorUserId}</p><p style={{ whiteSpace: 'pre-wrap' }}>{item.note}</p></article>)}</section>}
  </div>;
}

function Metric({ title, items }: { title: string; items?: Array<{ status: string; count: number }> }) { return <article className="budget-card"><h4>{title}</h4>{items?.map(item => <p key={item.status}>{item.status}：<strong>{item.count}</strong></p>)}</article>; }
function localeText(t: T, zh: string, pt: string) { return t === copy.pt ? pt : zh; }
