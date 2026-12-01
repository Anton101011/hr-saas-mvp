// Shared, dependency-free organization viewer used by the prototype and Next Web.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function chartLayout(nodes, horizontal = false, collapsed = new Set()) {
  const byId = new Map(nodes.map(n => [n.id,n]));
  const children = new Map();
  for (const node of nodes) { const parent = byId.has(node.parentId) ? node.parentId : null; const list = children.get(parent) ?? []; list.push(node); children.set(parent,list); }
  const placed = [], links = [], visited = new Set(); let cursor = 0;
  function walk(node, depth) {
    if (visited.has(node.id)) return null;
    visited.add(node.id);
    const descendants = collapsed.has(node.id) ? [] : (children.get(node.id) ?? []);
    const kids = descendants.map(child => walk(child,depth+1)).filter(Boolean);
    const breadth = kids.length ? (kids[0].breadth + kids[kids.length-1].breadth)/2 : cursor++;
    const point = { ...node, breadth, x: 32+(horizontal ? depth*328 : breadth*300), y:32+(horizontal ? breadth*188 : depth*202), hasChildren:(children.get(node.id)?.length ?? 0)>0 };
    placed.push(point); for(const kid of kids) links.push({from:point,to:kid}); return point;
  }
  for(const root of children.get(null) ?? []) walk(root,0);
  // Only administrative roots are rendered; collapsed descendants stay hidden.
  return {nodes:placed,links,width:Math.max(620,...placed.map(p=>p.x+310)),height:Math.max(360,...placed.map(p=>p.y+196))};
}
export function mountOrganizationChart(container, allNodes) {
  let horizontal=false, zoom=1, root='', search='', collapsed=new Set(), expanded=false;
  const onEscape=e=>{if(e.key==='Escape'&&expanded){expanded=false;container.classList.remove('org-fullscreen');render();}};
  document.addEventListener('keydown',onEscape);
  container.classList.add('organization-viewer');
  function render() {
    const ids=new Set();
    function include(id){if(ids.has(id))return;ids.add(id);for(const n of allNodes)if(n.parentId===id)include(n.id);}
    if(root)include(root);else for(const n of allNodes)ids.add(n.id);
    let nodes=allNodes.filter(n=>ids.has(n.id));
    if(search){const matches=new Set();const map=new Map(nodes.map(n=>[n.id,n]));for(const n of nodes)if(`${n.name} ${n.code} ${n.costCenter??''} ${n.leaders??''}`.toLowerCase().includes(search.toLowerCase())){let cur=n;const seen=new Set();while(cur&&!seen.has(cur.id)){seen.add(cur.id);matches.add(cur.id);cur=map.get(cur.parentId);}}nodes=nodes.filter(n=>matches.has(n.id));}
    const chart=chartLayout(nodes,horizontal,search?new Set():collapsed);
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${chart.width}" height="${chart.height}" viewBox="0 0 ${chart.width} ${chart.height}" role="img" aria-label="${horizontal?'横向':'纵向'}组织架构，${chart.nodes.length}个节点"><rect width="100%" height="100%" fill="#f8fafc"/>${chart.links.map(({from:a,to:b})=>{const ax=a.x+(horizontal?276:138),ay=a.y+(horizontal?78:158),bx=b.x+(horizontal?0:138),by=b.y+(horizontal?78:0);return `<path d="M${ax} ${ay} ${horizontal?`H${(ax+bx)/2} V${by} H${bx}`:`V${(ay+by)/2} H${bx} V${by}`}" stroke="#cbd5e1" fill="none" stroke-width="2"/>`;}).join('')}${chart.nodes.map(n=>`<g data-chart-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.name)}，直属${n.directCount}人，含下级${n.subtreeCount}人${n.hasChildren?'，点击展开或折叠':''}" aria-expanded="${!collapsed.has(n.id)}" style="cursor:pointer"><rect x="${n.x}" y="${n.y}" width="276" height="158" rx="14" fill="white" stroke="#dce2ed"/><rect x="${n.x}" y="${n.y+16}" width="4" height="26" rx="2" fill="#4f46e5"/><text x="${n.x+18}" y="${n.y+27}" fill="#64748b" font-size="11" font-family="sans-serif">${esc(n.type)} · ${esc(n.code)}</text><text x="${n.x+18}" y="${n.y+52}" fill="#182238" font-size="17" font-weight="600" font-family="sans-serif">${esc(n.name.slice(0,16))}${n.name.length>16?'…':''}</text><text x="${n.x+18}" y="${n.y+78}" fill="#475569" font-size="12" font-family="sans-serif">${esc((n.leaders||'正职 / 代理：未配置').slice(0,26))}</text><text x="${n.x+18}" y="${n.y+100}" fill="#64748b" font-size="12" font-family="sans-serif">成本中心：${esc((n.costCenter||'未配置').slice(0,22))}</text><text x="${n.x+18}" y="${n.y+134}" fill="#4338ca" font-size="13" font-weight="600" font-family="sans-serif">直属 ${n.directCount} 人 · 含下级 ${n.subtreeCount} 人</text>${n.hasChildren?`<text x="${n.x+252}" y="${n.y+135}" fill="#4f46e5" font-size="19">${collapsed.has(n.id)?'+':'−'}</text>`:''}</g>`).join('')}</svg>`;
    container.innerHTML=`<div class="chart-toolbar"><div class="segmented"><button type="button" data-cmd="vertical" aria-pressed="${!horizontal}">纵向</button><button type="button" data-cmd="horizontal" aria-pressed="${horizontal}">横向</button></div><select aria-label="查看局部组织" data-chart-root><option value="">全部组织</option>${allNodes.map(n=>`<option value="${esc(n.id)}" ${root===n.id?'selected':''}>${esc(n.name)}</option>`).join('')}</select><input aria-label="搜索组织" data-chart-search placeholder="搜索组织 / 成本中心" value="${esc(search)}"/><button type="button" data-cmd="out" aria-label="缩小">−</button><span aria-live="polite">${Math.round(zoom*100)}%</span><button type="button" data-cmd="in" aria-label="放大">＋</button><button type="button" data-cmd="reset">重置</button><button type="button" data-cmd="svg">下载 SVG</button><button type="button" data-cmd="png">下载 PNG</button><button type="button" data-cmd="fullscreen">${expanded?'退出全屏':'全屏'}</button></div><p class="chart-hint">${nodes.length} 个组织 · 在职人数 = 在职 + 停职 + 待离职；不含待入职 / 已离职 · 可拖动画布、点击节点折叠</p><div class="chart-viewport" tabindex="0" aria-label="可拖动组织图画布"><div class="chart-size" style="width:${chart.width*zoom}px;height:${chart.height*zoom}px"><div style="transform:scale(${zoom});transform-origin:top left">${svg}</div></div></div><p class="chart-feedback" role="status"></p>`;
    const viewport=container.querySelector('.chart-viewport');
    let drag=null;
    viewport.addEventListener('pointerdown',e=>{if(e.target.closest('[data-chart-node]'))return;drag={x:e.clientX,y:e.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};viewport.setPointerCapture(e.pointerId);});
    viewport.addEventListener('pointermove',e=>{if(drag){viewport.scrollLeft=drag.left-(e.clientX-drag.x);viewport.scrollTop=drag.top-(e.clientY-drag.y);}});
    viewport.addEventListener('pointerup',()=>{drag=null;});viewport.addEventListener('pointercancel',()=>{drag=null;});
    container.querySelector('[data-chart-root]').onchange=e=>{root=e.target.value;collapsed.clear();render();};
    container.querySelector('[data-chart-search]').oninput=e=>{const pos=e.target.selectionStart;search=e.target.value;render();const input=container.querySelector('[data-chart-search]');input.focus();input.setSelectionRange(pos,pos);};
    for(const node of container.querySelectorAll('[data-chart-node]')){const toggle=()=>{const id=node.dataset.chartNode;collapsed.has(id)?collapsed.delete(id):collapsed.add(id);render();};node.onclick=toggle;node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}};}
    for(const button of container.querySelectorAll('[data-cmd]'))button.onclick=async()=>{
      const cmd=button.dataset.cmd;
      if(cmd==='svg'||cmd==='png'){
        try{const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'});if(cmd==='svg'){download(blob,'组织架构.svg');return;}
          if(chart.width*chart.height>20000000)throw Error('图过大，请先选择局部组织再导出 PNG，或使用 SVG');
          const url=URL.createObjectURL(blob);try{const image=new Image();await new Promise((ok,fail)=>{image.onload=ok;image.onerror=()=>fail(Error('无法生成图片'));image.src=url;});const canvas=document.createElement('canvas');canvas.width=chart.width;canvas.height=chart.height;canvas.getContext('2d').drawImage(image,0,0);const result=await new Promise(ok=>canvas.toBlob(ok,'image/png'));if(!result)throw Error('导出失败');download(result,'组织架构.png');}finally{URL.revokeObjectURL(url);}}
        catch(e){container.querySelector('.chart-feedback').textContent=e.message;}return;
      }
      if(cmd==='horizontal')horizontal=true;if(cmd==='vertical')horizontal=false;if(cmd==='in')zoom=Math.min(2,zoom+.1);if(cmd==='out')zoom=Math.max(.3,zoom-.1);
      if(cmd==='reset'){zoom=1;collapsed.clear();search='';root='';}
      if(cmd==='fullscreen'){expanded=!expanded;container.classList.toggle('org-fullscreen',expanded);}render();
    };
  }
  function download(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  render();return ()=>{document.removeEventListener('keydown',onEscape);container.innerHTML='';container.classList.remove('org-fullscreen');};
}
