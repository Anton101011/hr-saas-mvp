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
export function canvasErrors(draft: WorkflowDraft) {
  const errors: string[] = [];
  if (!draft.name.trim() || draft.name.length > 120) errors.push('请填写120字以内的流程名称');
  if (!draft.nodes.length || draft.nodes.length > 20) errors.push('流程需要1至20个审批节点');
  if (new Set(draft.nodes.map(node => node.id)).size !== draft.nodes.length) errors.push('节点标识重复，请重新加载流程');
  draft.nodes.forEach((node, i) => {
    if (!node.name.trim() || node.name.length > 80) errors.push(`第${i + 1}个节点需要80字以内的名称`);
    if (!['USER', 'ROLE', 'ORG_LEADER'].includes(node.kind) || (node.kind === 'ORG_LEADER' && node.targetId)) errors.push(`第${i + 1}个节点的审批来源无效`);
    if (node.kind !== 'ORG_LEADER' && !node.targetId) errors.push(`请为第${i + 1}个节点选择${node.kind === 'USER' ? '审批人' : '审批角色'}`);
  });
  return errors;
}
export function canvasPayload(draft: WorkflowDraft, businessType = 'HC_REQUEST') {
  const errors = canvasErrors(draft); if (errors.length) throw new Error(errors[0]);
  return { businessType, name: draft.name.trim(), expectedVersion: draft.baseVersion, ccUserIds: draft.ccUserIds ?? [], ccRoleIds: draft.ccRoleIds ?? [], ccSupervisor: draft.ccSupervisor ?? false,
    steps: draft.nodes.map((node, i) => ({ stepOrder: i + 1, name: node.name.trim(), ...(node.kind === 'ORG_LEADER' ? { approverOrgLeader: true } : node.kind === 'USER' ? { approverUserId: node.targetId } : { approverRoleId: node.targetId }) })) };
}
