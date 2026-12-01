const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{Module,createRequire}=require('node:module');
const ts=require('../../../node_modules/typescript'),React=createRequire(path.resolve(__dirname,'../package.json'))('react');
function load(overrides={}){const filename=path.resolve(__dirname,'../components/Recruiting.tsx');if(!fs.existsSync(filename))return {};const mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const original=mod.require.bind(mod);mod.require=name=>overrides[name]??original(name);mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:1,target:9,jsx:4}}).outputText,filename);return mod.exports;}
const candidate={id:'candidate',hcRequestId:'hc',fullName:'候选人',email:'person@example.test',phone:null,status:'NEW',version:7};
const offer={id:'offer',candidateId:'candidate',hcRequestId:'hc',plannedHireDate:'2026-12-01',employmentType:'FULL_TIME',workLocation:'办公室',workloadFte:1,status:'SENT',employeeId:null,sentAt:'2026-01-01T00:00:00Z',acceptedAt:null,version:4,candidate:{id:'candidate',fullName:'候选人'}};
const hc={id:'hc',requestNo:'HC1',requestedCount:2,neededBy:'2026-12-01',orgUnit:{id:'org',name:'公司'},position:{id:'position',title:'职位'}};
const nodes=n=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.props?.children)];
const text=n=>n==null||typeof n==='boolean'?'':Array.isArray(n)?n.map(text).join(''):typeof n!=='object'?String(n):text(n.props?.children);
function fixture({permissions={canRead:true,canCreate:true,canUpdate:true,canOffer:true},fail=false,candidateRecord=candidate,locale='zh-CN'}={}){let index=0;const states=[],reads=[],writes=[];let resets=0;const hooks={...React,useState(initial){const i=index++;if(!(i in states))states[i]=initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];}};const api=async(...args)=>{writes.push(args);if(fail)throw Error('版本冲突，请刷新后重试');return {};};const exports=load({react:hooks,'./i18n/LocaleProvider':{useLocale:()=>({locale})},'./workspace-api':{formData:event=>event.values,useWorkspaceData:(_api,url)=>{reads.push(url);return {data:!url?null:url.startsWith('/recruiting/hc-options')?{items:[hc],total:1}:url.startsWith('/recruiting/candidates')?{items:[candidateRecord],total:22}:{items:[offer],total:1},loading:false,error:''};}}});return {exports,reads,writes,get resets(){return resets;},render(){index=0;assert.equal(typeof exports.Recruiting,'function');return exports.Recruiting({api,...permissions});},event(values){return {values,currentTarget:{reset(){resets++;}}};}};}
const form=(out,label)=>nodes(out).find(n=>n.type==='form'&&n.props['aria-label']===label);
const button=(out,label)=>nodes(out).find(n=>n.type==='button'&&text(n)===label);
test('candidate payloads omit absent contacts and editing sends only explicit changes with current version',()=>{
 const e=fixture().exports;assert.equal(typeof e.recruitingCandidateInput,'function');assert.deepEqual(e.recruitingCandidateInput({fullName:' 新人 ',email:'',phone:''},'hc'),{hcRequestId:'hc',fullName:'新人'});
 assert.deepEqual(e.recruitingCandidatePatch(candidate,{fullName:candidate.fullName,email:'',phone:'',status:''}),{expectedVersion:7,email:null});
 assert.throws(()=>e.recruitingCandidatePatch(candidate,{fullName:candidate.fullName,email:candidate.email,phone:'',status:''}),/修改/);
});
test('Offer status inputs use loaded version and require a reason for cancelling accepted onboarding',()=>{
 const e=fixture().exports;assert.equal(typeof e.recruitingOfferStatusInput,'function');assert.deepEqual(e.recruitingOfferStatusInput(offer,{status:'ACCEPTED',reason:''}),{expectedVersion:4,status:'ACCEPTED'});
 assert.deepEqual(e.recruitingOfferActions('DRAFT'),['SENT','CANCELLED']);assert.deepEqual(e.recruitingOfferActions('ACCEPTED'),['CANCELLED']);assert.deepEqual(e.recruitingOfferActions('CANCELLED'),[]);
 assert.throws(()=>e.recruitingOfferStatusInput({...offer,status:'ACCEPTED'},{status:'CANCELLED',reason:''}),/原因/);
});
test('recruiting reads only canonical permission-specific lists and never borrows hc.read',()=>{
 const f=fixture();f.render();assert.ok(f.reads.some(url=>url?.startsWith('/recruiting/hc-options?')));assert.ok(f.reads.some(url=>url?.startsWith('/recruiting/candidates?')));assert.ok(f.reads.some(url=>url?.startsWith('/recruiting/offers?')));assert.ok(!f.reads.some(url=>url?.startsWith('/hc-requests')));
 const denied=fixture({permissions:{canRead:false,canCreate:true,canUpdate:false,canOffer:false}});const out=denied.render();assert.equal(denied.reads.some(Boolean),false);assert.match(text(out),/查看权限/);assert.equal(form(out,'新增候选人'),undefined);
});
test('Offer operations submit canonical POST plus current version; failures retain real actions and input state',async()=>{
 const f=fixture({fail:true}),out=f.render();const target=form(out,'Offer状态 offer');assert.ok(target);await target.props.onSubmit(f.event({status:'ACCEPTED',reason:''}));await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(f.writes[0],['/recruiting/offers/offer/status','POST',{expectedVersion:4,status:'ACCEPTED'}]);assert.equal(f.resets,0);assert.match(text(f.render()),/版本冲突/);assert.ok(form(f.render(),'Offer状态 offer'));
});
test('candidate edits retain failed form and carry the originally displayed version',async()=>{
 const f=fixture({fail:true});button(f.render(),'编辑候选人').props.onClick();const edit=form(f.render(),'编辑候选人');assert.ok(edit);await edit.props.onSubmit(f.event({fullName:'改名',email:candidate.email,phone:'',status:''}));await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(f.writes[0],['/recruiting/candidates/candidate','PATCH',{expectedVersion:7,fullName:'改名'}]);assert.equal(f.resets,0);assert.ok(form(f.render(),'编辑候选人'));
});
test('candidate paging changes canonical page and supported status actions are bounded',()=>{
 const f=fixture();const nav=nodes(f.render()).find(n=>n.type==='nav'&&n.props['aria-label']==='候选人分页');button(nav,'下一页').props.onClick();f.render();assert.ok(f.reads.some(url=>url?.startsWith('/recruiting/candidates?page=2&')));
 const e=f.exports;assert.deepEqual(e.recruitingCandidateActions('NEW'),['SCREENING','REJECTED']);assert.deepEqual(e.recruitingCandidateActions('SCREENING'),['REJECTED']);assert.deepEqual(e.recruitingCandidateActions('REJECTED'),[]);
});

test('accepted candidate identities expose no unsupported edit action',()=>{
 const f=fixture({candidateRecord:{...candidate,status:'HIRED'}});assert.equal(button(f.render(),'编辑候选人'),undefined);
});

test('recruiting workspace follows the selected Brazilian Portuguese or Chinese locale',()=>{
 const portuguese=fixture({locale:'pt-BR'});assert.match(text(portuguese.render()),/Recrutamento/);assert.match(text(portuguese.render()),/Em triagem/);
 const chinese=fixture();assert.match(text(chinese.render()),/招聘管理/);assert.match(text(chinese.render()),/筛选中/);
});
