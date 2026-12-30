'use client';
import { createContext, FormEvent, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { CostCenter, HCBudget, HCRequest, OrgUnit, UserContext, LoginResult, ChangePasswordResult } from '@northstar/contracts';
import { hasWorkspacePermission } from '../workspace-permissions';
import { WorkspaceLogin } from '../WorkspaceLogin';
import { WorkspacePasswordChange } from '../WorkspacePasswordChange';
import { useLocale } from '../i18n/LocaleProvider';
import { apiErrorMessage, t } from '@northstar/i18n';
import { WorkspaceApiError, type WorkspaceApi, type WorkspaceMutation } from '../workspace-api';
type Session = {revision:number;context:UserContext;api:WorkspaceApi;file:(path:string)=>Promise<Blob>;can:(permission:string)=>boolean;busy:boolean;message:string;units:OrgUnit[];costs:CostCenter[];budgets:HCBudget[];requests:HCRequest[];mutate:WorkspaceMutation;refresh:()=>Promise<void>;logout:()=>void;changePassword:(currentPassword:string,newPassword:string)=>Promise<void>};
const SessionContext=createContext<Session|null>(null);
export function useWorkspaceSession(){const session=useContext(SessionContext);if(!session)throw Error('WorkspaceSessionProvider is required');return session;}
export function WorkspaceSessionProvider({children}:{children:React.ReactNode}){
  const {locale,setLocale}=useLocale();
  const sessionGeneration = useRef(0);
  const [revision,setRevision]=useState(0);
  const [token,setToken]=useState('');const [passwordToken,setPasswordToken]=useState('');const [context,setContext]=useState<UserContext|null>(null);
  const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
  const [units,setUnits]=useState<OrgUnit[]>([]);const [costs,setCosts]=useState<CostCenter[]>([]);
  const [budgets,setBudgets]=useState<HCBudget[]>([]);const [requests,setRequests]=useState<HCRequest[]>([]);
  const can=(permission:string)=>hasWorkspacePermission(context,permission);
  const request=useCallback(async <T,>(path:string,method='GET',body?:unknown,access=token):Promise<T>=>{
    const generation=sessionGeneration.current;
    let response: Response;
    const multipart=typeof FormData!=='undefined'&&body instanceof FormData;
    try { response=await fetch(`/api/v1${path}`,{method,headers:{Accept:'application/json',...(access?{Authorization:`Bearer ${access}`}:{ }),...(body&&!multipart?{'Content-Type':'application/json'}:{})},...(body?{body:multipart?body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)}); }
    catch(error) { const code=error instanceof DOMException && error.name==='TimeoutError'?'TIMEOUT':'NETWORK_ERROR'; throw new WorkspaceApiError(apiErrorMessage(locale,code),0,code); }
    const data=await response.json().catch(()=>null);
    if(generation!==sessionGeneration.current)throw new WorkspaceApiError(apiErrorMessage(locale,'SESSION_CHANGED'),0,'SESSION_CHANGED');
    if(!response.ok){if(response.status===401&&access){sessionGeneration.current++;setToken('');setPasswordToken('');setContext(null);setUnits([]);setBudgets([]);setRequests([]);setCosts([]);}const code=typeof data?.code==='string'?data.code:String(response.status);throw new WorkspaceApiError(apiErrorMessage(locale,code),response.status,code,Array.isArray(data?.fieldErrors)?data.fieldErrors:[]);}return data as T;
  },[token,locale]);
  const file=useCallback(async(path:string):Promise<Blob>=>{
    const generation=sessionGeneration.current;
    let response:Response;
    try{response=await fetch(`/api/v1${path}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)});}catch{throw new WorkspaceApiError(apiErrorMessage(locale,'NETWORK_ERROR'),0,'NETWORK_ERROR');}
    if(generation!==sessionGeneration.current)throw new WorkspaceApiError(apiErrorMessage(locale,'SESSION_CHANGED'),0,'SESSION_CHANGED');
    if(!response.ok){if(response.status===401){sessionGeneration.current++;setToken('');setPasswordToken('');setContext(null);setUnits([]);setBudgets([]);setRequests([]);setCosts([]);}throw new WorkspaceApiError(`文件读取失败（${response.status}）`,response.status,String(response.status));}
    return response.blob();
  },[token,locale]);
  const load=useCallback(async(current=context)=>{
    if(!current)return;
    const permitted=(permission:string)=>hasWorkspacePermission(current,permission);
    const rows=await Promise.all([permitted('organization.read')?request<OrgUnit[]>('/org-units'):Promise.resolve([]),permitted('organization.read')?request<CostCenter[]>('/cost-centers'):Promise.resolve([]),permitted('hc.read')?request<HCBudget[]>('/hc-budgets'):Promise.resolve([]),permitted('hc.read')?request<{items:HCRequest[]}>('/hc-requests'):Promise.resolve({items:[]})]);
    setUnits(rows[0]);setCosts(rows[1]);setBudgets(rows[2]);setRequests(rows[3].items);
  },[context,request]);
  useEffect(()=>{load().catch(error=>setMessage(error.message));},[load]);
  const act=async(work:()=>Promise<unknown>,successMessage=t(locale,'session.saved'))=>{if(busy||!context)return;setBusy(true);setMessage('');try{await work();const fresh=await request<UserContext>('/me');if(JSON.stringify(fresh)!==JSON.stringify(context))setContext(fresh);await load(fresh);setRevision(value=>value+1);setMessage(successMessage);}catch(error){setMessage(error instanceof Error?error.message:t(locale,'session.failed'));}finally{setBusy(false);}};
  const form=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();return Object.fromEntries(new FormData(event.currentTarget));};
  const login=async(event:FormEvent<HTMLFormElement>)=>{const data=form(event);if(busy)return;setBusy(true);setMessage('');try{const result=await request<LoginResult>('/auth/login','POST',{account:data.account,password:data.password},'');if(result.passwordChangeRequired){setToken('');setContext(null);setPasswordToken(result.accessToken);return;}setPasswordToken('');const me=await request<UserContext>('/me','GET',undefined,result.accessToken);if(me.user.uiLocale)setLocale(me.user.uiLocale);setToken(result.accessToken);setContext(me);setUnits([]);}catch(error){setMessage(error instanceof Error?error.message:t(locale,'session.login_failed'));}finally{setBusy(false);}};
  const logout=()=>{sessionGeneration.current++;setToken('');setPasswordToken('');setContext(null);setUnits([]);setCosts([]);setBudgets([]);setRequests([]);setLocale('pt-BR');setMessage(t('pt-BR','session.logged_out'));};
  const changePassword=async(currentPassword:string,newPassword:string)=>{
    const access=passwordToken||token;
    if(!access)throw Error(t(locale,'session.relogin_to_change_password'));
    const result=await request<ChangePasswordResult>('/auth/password','POST',{currentPassword,newPassword},access);
    if(!result.changed||!result.reauthenticate)throw Error(t(locale,'session.password_result_invalid'));
    logout();setMessage(t('pt-BR','session.password_updated'));
  };
  if (passwordToken) return <WorkspacePasswordChange changePassword={changePassword} cancel={logout}/>;
  if (!context) return <WorkspaceLogin submit={login} busy={busy} message={message}/>;
  return <SessionContext.Provider value={{revision,context,api:request,file,can,busy,message,units,costs,budgets,requests,mutate:act,refresh:()=>act(async()=>{},t(locale,'session.refreshed')),logout,changePassword}}>{children}</SessionContext.Provider>;
}
