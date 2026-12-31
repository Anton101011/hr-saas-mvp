const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createRequire,Module}=require('node:module');
const ts=require('../../../node_modules/typescript'),React=createRequire(path.resolve(__dirname,'../package.json'))('react');
const compile=(mod,filename)=>mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:1,target:9,jsx:4}}).outputText,filename);
function load(relative,overrides){const filename=path.resolve(__dirname,relative);if(!fs.existsSync(filename))return{};const mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const actual=mod.require.bind(mod);mod.require=name=>overrides[name]??actual(name);compile(mod,filename);return mod.exports;}
function text(n){return n==null||typeof n==='boolean'?'':Array.isArray(n)?n.map(text).join(''):typeof n!=='object'?String(n):typeof n.type==='function'?text(n.type(n.props)):text(n.props?.children);}
const data={evaluatedAt:'2026-11-01T00:00:00Z',catalogMetadataScope:'CURRENT_CATALOG',linked:true,items:[{id:'m',memberRole:'技术顾问',validFrom:'2026-01-01T00:00:00Z',validTo:null,organization:{id:'p',code:'P1',name:'平台升级项目',type:'PROJECT'}}]};
function state(){return{...React,useState:initial=>[initial,()=>{}]};}
const catalogs=load('../../../packages/i18n/src/catalogs.ts').catalogs;
const localeMock={useLocale:()=>({locale:'zh-CN',t:(_locale,key,values={})=>Object.entries(values).reduce((message,[name,value])=>message.replace(`{${name}}`,String(value)),catalogs['zh-CN'][key]??key),formatDate:(_locale,value)=>new Date(value).toLocaleDateString('zh-CN'),formatNumber:(_locale,value)=>new Intl.NumberFormat('zh-CN').format(value)})};
test('web self panel reads only the self endpoint and describes current catalog and HC boundary',()=>{
 const reads=[];const {MyVirtualOrganizations}=load('../components/MyVirtualOrganizations.tsx',{'./i18n/LocaleProvider':{useLocale:()=>({locale:'zh-CN'})},react:state(),'./workspace-api':{useWorkspaceData:(_api,url)=>{reads.push(url);return{data,error:'',loading:false}}}});
 const out=MyVirtualOrganizations?.({api:async()=>{}});assert.match(text(out),/平台升级项目/);assert.match(text(out),/技术顾问/);assert.match(text(out),/当前目录/);assert.match(text(out),/不.*HC/);assert.deepEqual(reads,['/me/virtual-organizations']);
});
test('web distinguishes unlinked accounts from linked employees without memberships',()=>{
 for(const linked of [true,false]){const {MyVirtualOrganizations}=load('../components/MyVirtualOrganizations.tsx',{'./i18n/LocaleProvider':{useLocale:()=>({locale:'zh-CN'})},react:state(),'./workspace-api':{useWorkspaceData:()=>({data:{...data,linked,items:[]},error:'',loading:false})}});assert.match(text(MyVirtualOrganizations?.({api:async()=>{}})),linked?/暂无有效的项目或虚拟组织关系/:/尚未绑定员工档案/);}
});
test('mobile self page preserves scope and supports retry through the remote hook',()=>{
 const reads=[],C=tag=>({children,...props})=>React.createElement(tag,props,children);
 const {MyVirtualOrganizationsScreen}=load('../../mobile/components/MyVirtualOrganizationsScreen.tsx',{'react-native':{ScrollView:C('scroll'),View:C('view'),Text:C('text'),RefreshControl:C('refresh')},'../src/ui':{ui:{},RemoteStatus:()=>null},'../src/use-remote':{useRemote:url=>{reads.push(url);return{data,error:'',loading:false,reload(){}}}},'../src/i18n':localeMock});
 const out=MyVirtualOrganizationsScreen?.();assert.match(text(out),/平台升级项目/);assert.match(text(out),/技术顾问/);assert.match(text(out),/不.*HC/);assert.deepEqual(reads,['/me/virtual-organizations']);
});
test('mobile failure renders the actual RemoteStatus retry button and calls the page reload handler',()=>{
 const C=tag=>({children,...props})=>React.createElement(tag,props,children);
 const native={ScrollView:C('scroll'),View:C('view'),Text:C('text'),RefreshControl:C('refresh'),Pressable:C('pressable'),ActivityIndicator:C('spinner'),StyleSheet:{create:value=>value}};
 const actualUi=load('../../mobile/src/ui.tsx',{'./i18n':{useLocale:()=>({locale:'zh-CN'})},'react-native':native});let retries=0;
 const {MyVirtualOrganizationsScreen}=load('../../mobile/components/MyVirtualOrganizationsScreen.tsx',{'react-native':native,'../src/ui':actualUi,'../src/use-remote':{useRemote:()=>({data:null,error:'本机连接失败',loading:false,reload(){retries++;}})},'../src/i18n':localeMock});
 const output=MyVirtualOrganizationsScreen();assert.match(text(output),/本机连接失败/);
 function nodes(n){return n==null||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):typeof n.type==='function'?nodes(n.type(n.props)):[n,...nodes(n.props?.children)];}
 const retry=nodes(output).find(n=>n.type==='pressable'&&text(n)==='重新加载');assert.ok(retry);retry.props.onPress();assert.equal(retries,1);
});
