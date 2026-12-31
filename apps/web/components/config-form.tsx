'use client';
import { useState, type ReactNode } from 'react';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';

/**
 * Configuration records described once — fields with their input rules and how a form value becomes the API value —
 * and rendered as a form, a table and a create/edit flow with optimistic locking. New settings are a new field entry.
 */
type Raw = FormDataEntryValue | undefined;
export type FormValues = Record<string, Raw>;
type Scalar = string | number | boolean | null | undefined;
export type Option = string | { value: string; label: string };
export type Field<T> = {
  name: string; label: string; title?: string;
  type?: 'text' | 'number' | 'time' | 'date' | 'checkbox' | 'select' | 'textarea';
  required?: boolean; min?: number; max?: number; step?: string; maxLength?: number; pattern?: string; placeholder?: string; rows?: number;
  options?: readonly Option[];
  /** Value of a new record. */
  initial?: Scalar;
  /** Value shown when editing; defaults to the record's property of the same name. */
  value?: (row: T) => Scalar;
  /** Form text to API value; defaults to the trimmed text, a number for number fields and a boolean for checkboxes. */
  parse?: (value: string, all: FormValues) => unknown;
};
export type Column<T> = { label: ReactNode; cell: (row: T) => ReactNode };

const trimmed = (value: Raw): string => String(value ?? '').trim();
/** Trimmed text, or undefined (left out of the request) when empty. */
export const optional = (value: string): string | undefined => value || undefined;

export function fieldValues<T>(fields: readonly Field<T>[], values: FormValues): Record<string, unknown> {
  return Object.fromEntries(fields.map(field => [field.name, field.type === 'checkbox' ? values[field.name] === 'on' : field.parse ? field.parse(trimmed(values[field.name]), values) : field.type === 'number' ? Number(trimmed(values[field.name])) : trimmed(values[field.name])]));
}

function FieldInput<T>({ field, row }: { field: Field<T>; row: T | null }) {
  const current = row ? field.value ? field.value(row) : (row as Record<string, unknown>)[field.name] as Scalar : field.initial;
  const defaultValue = current == null ? '' : String(current);
  if (field.type === 'checkbox') return <label title={field.title}><input type="checkbox" name={field.name} defaultChecked={Boolean(current)} /> {field.label}</label>;
  const control = field.type === 'select'
    ? <select name={field.name} required={field.required} defaultValue={defaultValue}>{field.options?.map(option => typeof option === 'string' ? <option key={option}>{option}</option> : <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    : field.type === 'textarea'
      ? <textarea name={field.name} required={field.required} rows={field.rows} maxLength={field.maxLength} defaultValue={defaultValue} />
      : <input name={field.name} type={field.type === 'text' ? undefined : field.type} required={field.required} min={field.min} max={field.max} step={field.step} maxLength={field.maxLength} pattern={field.pattern} placeholder={field.placeholder} defaultValue={defaultValue} />;
  return <label title={field.title}>{field.label}{control}</label>;
}

export function ConfigForm<T extends { id?: string }>({ fields, row, title, busy, saveLabel, cancelLabel, onSave, onCancel, inline = false, ariaLabel }: {
  fields: readonly Field<T>[]; row: T | null; title?: string; busy: boolean; saveLabel: string; cancelLabel?: string;
  onSave: (values: Record<string, unknown>, form: HTMLFormElement) => void; onCancel?: () => void; inline?: boolean; ariaLabel?: string;
}) {
  return <form className={inline ? 'inline-form' : 'form-grid'} key={row?.id ?? 'new'} aria-label={ariaLabel} onSubmit={event => { const form = event.currentTarget; onSave(fieldValues(fields, formData(event) as FormValues), form); }}>
    {title && <h3>{title}</h3>}
    {fields.map(field => <FieldInput key={field.name} field={field} row={row} />)}
    <button className={inline ? undefined : 'primary'} disabled={busy}>{saveLabel}</button>{onCancel && <button type="button" onClick={onCancel}>{cancelLabel}</button>}
  </form>;
}

export function ConfigTable<T extends { id: string }>({ columns, rows, actionsLabel, actions, extra }: { columns: readonly Column<T>[]; rows: readonly T[]; actionsLabel?: string; actions?: (row: T) => ReactNode; extra?: ReactNode }) {
  return <div className="table-scroll"><table><thead><tr>{columns.map((column, index) => <th key={index}>{column.label}</th>)}{actions && <th>{actionsLabel}</th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>{columns.map((column, index) => <td key={index}>{column.cell(row)}</td>)}{actions && <td>{actions(row)}</td>}</tr>)}{extra}</tbody></table></div>;
}

type Labels = { edit: string; create: string; save: string; cancel: string; actions: string };
/** List + create/edit of one kind of record at `path` (POST to create, PATCH `path/:id` with expectedVersion to edit). */
export function ConfigCrud<T extends { id: string; version?: number }>({ api, path, labels, act, busy, revision, editable, fields, columns }: {
  api: WorkspaceApi; path: string; labels: Labels; act: (work: () => Promise<unknown>) => Promise<void>; busy: boolean; revision: number; editable: boolean;
  fields: readonly Field<T>[]; columns: readonly Column<T>[];
}) {
  const [editing, setEditing] = useState<T | null>(null);
  const list = useWorkspaceData<T[]>(api, path, revision);
  return <>
    {editable && <ConfigForm fields={fields} row={editing} title={editing ? labels.edit : labels.create} busy={busy} saveLabel={labels.save} cancelLabel={labels.cancel} onCancel={editing ? () => setEditing(null) : undefined}
      onSave={values => void act(async () => { await api(editing ? `${path}/${editing.id}` : path, editing ? 'PATCH' : 'POST', { ...values, ...(editing ? { expectedVersion: editing.version } : {}) }); setEditing(null); })} />}
    {list.error && <p className="notice">{list.error}</p>}
    <ConfigTable columns={columns} rows={list.data ?? []} actionsLabel={labels.actions} actions={row => editable && <button onClick={() => setEditing(row)}>{labels.edit}</button>} />
  </>;
}
