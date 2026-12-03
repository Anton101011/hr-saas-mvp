'use client';

import { useEffect, useState } from 'react';

type LaunchData = { launchPath: string; studentId: string; studentName: string; cmiData: Record<string, unknown> };
type ScormApi = {
  LMSInitialize(value: string): string;
  LMSFinish(value: string): string;
  LMSGetValue(key: string): string;
  LMSSetValue(key: string, value: string): string;
  LMSCommit(value: string): string;
  LMSGetLastError(): string;
  LMSGetErrorString(code: string): string;
  LMSGetDiagnostic(code: string): string;
};
declare global { interface Window { API?: ScormApi } }

const writable = new Set(['cmi.core.lesson_status', 'cmi.core.lesson_location', 'cmi.suspend_data', 'cmi.core.score.raw', 'cmi.core.score.min', 'cmi.core.score.max', 'cmi.core.session_time', 'cmi.core.exit', 'cmi.student_preference.audio', 'cmi.student_preference.language', 'cmi.student_preference.speed', 'cmi.student_preference.text']);
const writeOnly = new Set(['cmi.core.session_time', 'cmi.core.exit']);
const errorText: Record<string, string> = { '0': 'No error', '101': 'General exception', '201': 'Invalid argument error', '301': 'Not initialized', '401': 'Not implemented error', '402': 'Invalid set value', '403': 'Element is read only', '404': 'Element is write only', '405': 'Incorrect data type' };
function indexedField(key: string) {
  const match = key.match(/^cmi\.(objectives|interactions)\.(\d{1,2})\.(.+)$/);
  if (!match || Number(match[2]) >= 100) return false;
  const [, collection, , field] = match;
  if (collection === 'objectives') return ['id', 'status', 'score.raw', 'score.min', 'score.max'].includes(field);
  return ['id', 'time', 'type', 'weighting', 'student_response', 'result', 'latency'].includes(field)
    || /^objectives\.\d{1,2}\.id$/.test(field) || /^correct_responses\.\d{1,2}\.pattern$/.test(field);
}
const isWritable = (key: string) => writable.has(key) || indexedField(key);
function maxValueLength(key: string) {
  if (key === 'cmi.suspend_data') return 4096;
  if (key === 'cmi.core.lesson_location' || key.endsWith('.id') || key.endsWith('.student_response') || key.endsWith('.pattern') || key === 'cmi.student_preference.language') return 255;
  if (key === 'cmi.core.lesson_status' || key.endsWith('.status') || key.endsWith('.type') || key.endsWith('.result')) return 20;
  if (key === 'cmi.core.session_time' || key === 'cmi.core.exit' || key.endsWith('.latency')) return 16;
  if (key.endsWith('.time')) return 8;
  return 32;
}
function validScormValue(key: string, value: string) {
  const enums: Record<string, string[]> = {
    'cmi.core.lesson_status': ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'],
    'cmi.core.exit': ['', 'time-out', 'suspend', 'logout', 'normal'],
    'cmi.student_preference.audio': ['-1', '0', '1'], 'cmi.student_preference.speed': ['-100', '0', '100'], 'cmi.student_preference.text': ['-1', '0', '1'],
  };
  if (enums[key] && !enums[key].includes(value)) return false;
  if (/^cmi\.(objectives\.\d{1,2}\.status)$/.test(key) && !enums['cmi.core.lesson_status'].includes(value)) return false;
  if (/^cmi\.interactions\.\d{1,2}\.type$/.test(key) && !['true-false', 'choice', 'fill-in', 'matching', 'performance', 'sequencing', 'likert', 'numeric', 'other'].includes(value)) return false;
  if (/^cmi\.interactions\.\d{1,2}\.result$/.test(key) && !['correct', 'wrong', 'unanticipated', 'neutral'].includes(value)) return false;
  if (/^cmi\.(core\.)?session_time$/.test(key) && value && !/^\d{2,4}:[0-5]\d:[0-5]\d(?:\.\d{1,2})?$/.test(value)) return false;
  if (/^cmi\.(objectives\.\d{1,2}\.score\.(raw|min|max)|core\.score\.(raw|min|max)|student_preference\.(audio|speed|text)|interactions\.\d{1,2}\.weighting)$/.test(key) && value && !Number.isFinite(Number(value))) return false;
  return value.length <= maxValueLength(key);
}
const arrayCount = (state: Record<string, string>, collection: string) => {
  const indices = Object.keys(state).map(key => key.match(new RegExp(`^cmi\\.${collection}\\.(\\d{1,2})\\.`))).filter(Boolean).map(match => Number(match![1]));
  return indices.length ? Math.max(...indices) + 1 : 0;
};

export default function Player() {
  const [launch, setLaunch] = useState<LaunchData | null>(null);
  const [apiReady, setApiReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('正在验证学习链接…');

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const grant = params.get('grant') ?? '';
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    if (!/^[A-Za-z0-9_-]{43}$/.test(grant)) { setError('学习链接无效或已过期，请从学习计划重新打开。'); return; }
    void fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant }), cache: 'no-store' })
      .then(async response => { const result = await response.json() as LaunchData & { error?: string }; if (!response.ok) throw new Error(result.error ?? '无法启动课程。'); setLaunch(result); setNotice('课程已加载'); })
      .catch(failure => setError(failure instanceof Error ? failure.message : '无法启动课程。'));
  }, []);

  useEffect(() => {
    if (!launch) return;
    const state: Record<string, string> = {};
    for (const [key, value] of Object.entries(launch.cmiData)) if (isWritable(key) && typeof value === 'string') state[key] = value;
    state['cmi.student_preference.audio'] ??= '0';
    state['cmi.student_preference.language'] ??= '';
    state['cmi.student_preference.speed'] ??= '0';
    state['cmi.student_preference.text'] ??= '0';
    const readonlyValues: Record<string, string> = {
      'cmi._version': '3.4',
      'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
      'cmi.core.score._children': 'raw,min,max',
      'cmi.objectives._children': 'id,score,status',
      'cmi.objectives._count': String(arrayCount(state, 'objectives')),
      'cmi.interactions._children': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency',
      'cmi.interactions._count': String(arrayCount(state, 'interactions')),
      'cmi.objectives.0.score._children': 'raw,min,max',
      'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
      'cmi.student_data.mastery_score': '',
      'cmi.student_data.max_time_allowed': '',
      'cmi.student_data.time_limit_action': '',
      'cmi.student_preference._children': 'audio,language,speed,text',
      'cmi.interactions.0.objectives._count': '0',
      'cmi.interactions.0.correct_responses._count': '0',
      'cmi.core.student_id': launch.studentId,
      'cmi.core.student_name': launch.studentName,
      'cmi.core.credit': 'credit',
      'cmi.core.entry': state['cmi.suspend_data'] || state['cmi.core.lesson_status'] && state['cmi.core.lesson_status'] !== 'not attempted' ? 'resume' : 'ab-initio',
      'cmi.core.lesson_mode': 'normal',
      'cmi.core.total_time': typeof launch.cmiData['cmi.core.total_time'] === 'string' ? launch.cmiData['cmi.core.total_time'] : '0000:00:00.00',
      'cmi.launch_data': '',
    };
    let initialized = false, finished = false, lastError = '0';
    let pending = Promise.resolve();
    const cmi = () => ({ ...state });
    const queueCommit = (finish: boolean) => {
      pending = pending.catch(() => undefined).then(async () => {
        const response = await fetch('/api/commit', { method: finish ? 'POST' : 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmi: cmi() }), cache: 'no-store', keepalive: true });
        if (!response.ok) throw new Error('学习进度保存失败。');
        if (finish) {
          const result = await response.json() as { completed?: boolean; error?: string };
          setNotice(result.completed ? '学习已完成，可以关闭此页面。' : '学习状态已保存，可以关闭此页面。');
        } else setNotice('学习进度已保存');
      }).catch(failure => { setNotice(failure instanceof Error ? failure.message : '学习进度保存失败。'); });
      return pending;
    };
    const api: ScormApi = {
      LMSInitialize: value => { if (value !== '' || initialized || finished) { lastError = '101'; return 'false'; } initialized = true; lastError = '0'; return 'true'; },
      LMSFinish: value => { if (value !== '' || !initialized || finished) { lastError = initialized ? '101' : '301'; return 'false'; } finished = true; lastError = '0'; void queueCommit(true); return 'true'; },
      LMSGetValue: key => { if (!initialized || finished) { lastError = '301'; return ''; } if (key === 'cmi.objectives._count') { lastError = '0'; return String(arrayCount(state, 'objectives')); } if (key === 'cmi.interactions._count') { lastError = '0'; return String(arrayCount(state, 'interactions')); } const nestedCount = key.match(/^cmi\.interactions\.(\d{1,2})\.(objectives|correct_responses)\._count$/); if (nestedCount) { lastError = '0'; const prefix = `cmi.interactions.${nestedCount[1]}.${nestedCount[2]}.`; const indices = Object.keys(state).map(path => path.startsWith(prefix) ? path.slice(prefix.length).match(/^(\d{1,2})\./) : null).filter(Boolean).map(match => Number(match![1])); return String(indices.length ? Math.max(...indices) + 1 : 0); } if (/^cmi\.objectives\.\d{1,2}\.score\._children$/.test(key)) { lastError = '0'; return 'raw,min,max'; } if (key in readonlyValues) { lastError = '0'; return readonlyValues[key]; } if (writeOnly.has(key)) { lastError = '404'; return ''; } if (isWritable(key)) { lastError = '0'; return state[key] ?? ''; } lastError = '201'; return ''; },
      LMSSetValue: (key, value) => { if (!initialized || finished) { lastError = '301'; return 'false'; } if (typeof value !== 'string') { lastError = '405'; return 'false'; } if (!isWritable(key)) { lastError = key.startsWith('cmi.') ? '403' : '201'; return 'false'; } if (!validScormValue(key, value)) { lastError = '402'; return 'false'; } state[key] = value; lastError = '0'; return 'true'; },
      LMSCommit: value => { if (value !== '' || !initialized || finished) { lastError = initialized ? '101' : '301'; return 'false'; } lastError = '0'; void queueCommit(false); return 'true'; },
      LMSGetLastError: () => lastError,
      LMSGetErrorString: code => errorText[code] ?? 'Unknown error',
      LMSGetDiagnostic: code => errorText[code] ?? 'Unknown error',
    };
    window.API = api;
    setApiReady(true);
    return () => { if (window.API === api) delete window.API; };
  }, [launch]);

  const launchPath = launch?.launchPath;
  const contentUrl = launchPath ? `/content/${launchPath.split('/').map(encodeURIComponent).join('/')}` : '';
  return <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
    <header style={{ display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px', background: '#fff', borderBottom: '1px solid #e4e8f0' }}>
      <div><strong>课程学习</strong>{launch && <span style={{ marginLeft: 12, color: '#64748b' }}>{launch.studentName}</span>}</div>
      <span role="status" style={{ color: error ? '#b42318' : '#475569' }}>{error || notice}</span>
    </header>
    {error ? <section style={{ margin: 'auto', padding: 24, maxWidth: 560, textAlign: 'center' }}><h2>无法打开课程</h2><p>{error}</p></section> : launch && apiReady ? <iframe title="SCORM 1.2 course" src={contentUrl} style={{ flex: 1, width: '100%', minHeight: 'calc(100vh - 54px)', border: 0, background: '#fff' }} /> : <div style={{ margin: 'auto' }}>正在加载课程…</div>}
  </main>;
}
