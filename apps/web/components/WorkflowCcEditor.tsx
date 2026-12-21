import type { RoleDefinition, WorkAccount } from '@northstar/contracts';
import type { WorkflowDraft } from './workflow-canvas-model';

type Label = (zh: string, pt: string) => string;
type Option = { id: string; name: string };

/** Removable chips plus a select that adds one more; `options` is null when the account may not list them. */
function Picker({ ids, options, add, limit, editable, onChange, label }: { ids: string[]; options: Option[] | null; add: string; limit: number; editable: boolean; onChange: (ids: string[]) => void; label: Label }) {
  return <>
    {ids.map(id => { const name = options?.find(option => option.id === id)?.name ?? label('已配置', 'Já configurado'); return <span className="chip" key={id}>{name}<button aria-label={`${label('移除抄送', 'Remover da cópia')} ${name}`} disabled={!editable} onClick={() => onChange(ids.filter(item => item !== id))}>×</button></span>; })}
    <select aria-label={add} value="" disabled={!editable || !options || ids.length >= limit} onChange={event => { if (event.target.value) onChange([...ids, event.target.value]); }}>
      <option value="">+ {add}</option>{options?.filter(option => !ids.includes(option.id)).map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  </>;
}

/** Carbon copy settings of a workflow: named people, the requester's supervisor, and roles that cover the organization. */
export function WorkflowCcEditor({ draft, edit, editable, accounts, roles, label }: { draft: WorkflowDraft; edit: (next: WorkflowDraft) => void; editable: boolean; accounts: WorkAccount[] | null; roles: RoleDefinition[] | null; label: Label }) {
  return <div className="workflow-cc" role="group" aria-label={label('抄送', 'Cópia')}>
    <strong>{label('抄送', 'Cópia')}</strong>
    <label className="workflow-cc-check"><input type="checkbox" checked={draft.ccSupervisor ?? false} disabled={!editable} onChange={event => edit({ ...draft, ccSupervisor: event.target.checked })}/>{label('申请人的直属上级', 'Gestor direto do solicitante')}</label>
    <Picker ids={draft.ccRoleIds ?? []} options={roles && roles.filter(role => role.active && role.dataScope !== 'SELF')} add={label('添加抄送角色', 'Adicionar função em cópia')} limit={10} editable={editable} onChange={ccRoleIds => edit({ ...draft, ccRoleIds })} label={label}/>
    <Picker ids={draft.ccUserIds ?? []} options={accounts && accounts.map(account => ({ id: account.id, name: `${account.displayName} · ${account.email}` }))} add={label('添加抄送人', 'Adicionar pessoa em cópia')} limit={50} editable={editable} onChange={ccUserIds => edit({ ...draft, ccUserIds })} label={label}/>
    <small className="muted">{label('提交时通知，只读不审批。角色只抄送管辖范围覆盖该组织的成员；申请人和当事员工不会被抄送。', 'Aviso no envio, somente leitura. A função copia apenas quem cobre a organização; o solicitante e o colaborador envolvido nunca recebem cópia.')}</small>
  </div>;
}
