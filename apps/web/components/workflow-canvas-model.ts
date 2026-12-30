export type ApprovalNode = { id: string; name: string; kind: 'USER' | 'ROLE' | 'ORG_LEADER'; targetId: string };
export type WorkflowDraft = { name: string; baseVersion: number; nodes: ApprovalNode[]; ccUserIds?: string[]; ccRoleIds?: string[]; ccSupervisor?: boolean };
export type EditorState = { present: WorkflowDraft; past: WorkflowDraft[]; future: WorkflowDraft[] };
export type EditorAction = { type: 'edit' | 'load'; draft: WorkflowDraft } | { type: 'undo' | 'redo' };
export function initialEditor(draft: WorkflowDraft): EditorState { return { present: draft, past: [], future: [] }; }
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  if (action.type === 'load') return initialEditor(action.draft);
  if (action.type === 'edit') return { present: action.draft, past: [...state.past, state.present].slice(-50), future: [] };
  if (action.type === 'undo' && state.past.length) return { present: state.past[state.past.length - 1], past: state.past.slice(0, -1), future: [state.present, ...state.future] };
  if (action.type === 'redo' && state.future.length) return { present: state.future[0], past: [...state.past, state.present], future: state.future.slice(1) };
  return state;
}
export function reorderNodes(nodes: ApprovalNode[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= nodes.length || to >= nodes.length || from === to) return nodes;
  const next = [...nodes]; const [node] = next.splice(from, 1); next.splice(to, 0, node); return next;
}
type CanvasLocale = 'pt-BR' | 'zh-CN';
const l = (locale: CanvasLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
export function canvasErrors(draft: WorkflowDraft, locale: CanvasLocale = 'zh-CN') {
  const errors: string[] = [];
  if (!draft.name.trim() || draft.name.length > 120) errors.push(l(locale, '请填写120字以内的流程名称', 'Informe um nome de fluxo com até 120 caracteres'));
  if (!draft.nodes.length || draft.nodes.length > 20) errors.push(l(locale, '流程需要1至20个审批节点', 'O fluxo precisa de 1 a 20 etapas de aprovação'));
  if (new Set(draft.nodes.map(node => node.id)).size !== draft.nodes.length) errors.push(l(locale, '节点标识重复，请重新加载流程', 'Etapas com identificador repetido; recarregue o fluxo'));
  draft.nodes.forEach((node, i) => {
    if (!node.name.trim() || node.name.length > 80) errors.push(l(locale, `第${i + 1}个节点需要80字以内的名称`, `A etapa ${i + 1} precisa de um nome com até 80 caracteres`));
    if (!['USER', 'ROLE', 'ORG_LEADER'].includes(node.kind) || (node.kind === 'ORG_LEADER' && node.targetId)) errors.push(l(locale, `第${i + 1}个节点的审批来源无效`, `A etapa ${i + 1} tem uma origem de aprovação inválida`));
    if (node.kind !== 'ORG_LEADER' && !node.targetId) errors.push(l(locale, `请为第${i + 1}个节点选择${node.kind === 'USER' ? '审批人' : '审批角色'}`, `Selecione ${node.kind === 'USER' ? 'o aprovador' : 'a função aprovadora'} da etapa ${i + 1}`));
  });
  return errors;
}
export function canvasPayload(draft: WorkflowDraft, businessType = 'HC_REQUEST', locale: CanvasLocale = 'zh-CN') {
  const errors = canvasErrors(draft, locale); if (errors.length) throw new Error(errors[0]);
  return { businessType, name: draft.name.trim(), expectedVersion: draft.baseVersion, ccUserIds: draft.ccUserIds ?? [], ccRoleIds: draft.ccRoleIds ?? [], ccSupervisor: draft.ccSupervisor ?? false,
    steps: draft.nodes.map((node, i) => ({ stepOrder: i + 1, name: node.name.trim(), ...(node.kind === 'ORG_LEADER' ? { approverOrgLeader: true } : node.kind === 'USER' ? { approverUserId: node.targetId } : { approverRoleId: node.targetId }) })) };
}
