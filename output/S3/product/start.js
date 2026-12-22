function searchResults(value) {
  const q=value.trim().toLowerCase();
  const match=(...fields)=>fields.join(' ').toLowerCase().includes(q);
  const devicesFound=assets.filter(d=>match(d.id,d.label,d.floor,d.location,'12 号楼')).map(d=>action('device',d.label+' · '+d.id,'data-id="'+d.id+'"'));
  const eventsFound=fixtures.eventRows.filter(e=>match(e.id,e.title)).map(e=>action('event',e.id+' · '+e.title,'data-id="'+e.key+'"'));
  return [...devicesFound,...eventsFound].join('')||'<p>没有匹配记录，可更换关键词。</p>';
}
const handlers = {
  theme: b=>changeTheme(b.dataset.value),
  menu: ()=>showPanel('园区管理',navigation()),
  dismiss: ()=>panel.close(),
  select: b=>locateDevice(b.dataset.id),
  floor: b=>{ viewState.floor=b.dataset.value; viewState.plan=false; render(); },
  plan: ()=>{ viewState.plan=!viewState.plan; viewState.floor='1F'; render(); },
  clear: ()=>{ viewState.selected=null; render(); app.querySelector('.pin')?.focus(); },
  filter: b=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.filter=b.dataset.value;
    state.page=1;
    loadRoute(route,{focusSelector:'[data-act="filter"][aria-pressed="true"]'});
  },
  page: b=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.page=Math.max(1,Number(b.dataset.page)||1);
    loadRoute(route,{focusSelector:'[data-act="page"]'});
  },
  period: b=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.filter=b.dataset.value;
    loadRoute(route,{focusSelector:'[data-act="period"][aria-pressed="true"]'});
  },
  'open-search': ()=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.searchOpen=true;
    render();
    document.querySelector('#'+route+'-query')?.focus();
  },
  'close-search': ()=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.searchOpen=false;
    render();
    app.querySelector('[data-act="open-search"]')?.focus({preventScroll:true});
  },
  'clear-search': ()=>{
    const route=currentRoute(), state=pageState[route];
    if (!state) return;
    state.query='';
    state.searchOpen=false;
    state.page=1;
    loadRoute(route,{focusSelector:'[data-act="open-search"]'});
  },
  'retry-data': ()=>{
    const route=currentRoute();
    if (pageState[route]) loadRoute(route,{focusSelector:'h1'});
  },
  account: ()=>{ const actor=currentActor(); showPanel('账号与权限','<p>'+esc(actor.actor)+' · 云栖园区'+esc(actor.label)+'</p><p>当前可见范围：'+esc(actor.scope)+'</p>'+link('permissions','查看角色权限矩阵')); },
  messages: ()=>showPanel('消息提醒','<p>2 条模拟消息</p>'+fixtures.eventRows.slice(0,2).map(e=>action('event',e.time+' · '+e.title,'data-id="'+e.key+'"')).join(' ')),
  building: ()=>MapImport.open(),
  import: ()=>MapImport.open(),
  drill: ()=>Governance.openDrillPanel(),
  'demo-role': b=>{
    setDemoRole(b.dataset.value);
    render();
    app.querySelector('[data-act="demo-role"][data-value="'+demoRole+'"]')?.focus({preventScroll:true});
  },
  search: ()=>{ showPanel('搜索园区记录','<label>楼宇、梯号或事件编号<input id="query" type="search" autocomplete="off"></label><div id="results">'+searchResults('')+'</div>'); panel.querySelector('input').focus(); },
  device: b=>{ const d=assets.find(d=>d.id===b.dataset.id); showPanel(d.label,summary(d)); },
  event: b=>{ const e=fixtures.eventRows.find(e=>e.key===b.dataset.id); showPanel(e.id+' · '+e.title,'<p>'+e.time+'　'+e.deviceId+'　'+e.status+'</p>'+level(e.severity)); },
  retry: ()=>start()
};
Object.assign(handlers, MapImport.actions);
Object.assign(handlers, Governance.actions);
document.addEventListener('input',e=>{
  if (e.target.id==='query') document.querySelector('#results').innerHTML=searchResults(e.target.value);
  if (e.target.id==='note' && viewState.selected) viewState.notes[viewState.selected]=e.target.value;
  Governance.handleInput(e);
});
document.addEventListener('change',e=>{
  Governance.handleChange(e);
  MapImport.handleChange(e);
});
panel.addEventListener('close',()=>MapImport.onClose());
document.addEventListener('submit',e=>{
  const form=e.target.closest('form[data-query-route]');
  if (!form) return;
  e.preventDefault();
  const route=form.dataset.queryRoute, state=pageState[route];
  if (!state) return;
  state.query=String(new FormData(form).get('q')||'').trim();
  state.searchOpen=true;
  state.page=1;
  loadRoute(route,{focusSelector:'h1'});
});
document.addEventListener('click',e=>{
  const a=e.target.closest('a');
  if (a && panel.open && !a.hasAttribute('download') && (a.getAttribute('href')||'').startsWith('#/')) panel.close();
  const b=e.target.closest('[data-act]');
  if (!b) return;
  handlers[b.dataset.act]?.(b,e);
  if (!b.isConnected && !panel.open && document.activeElement===document.body) {
    const replacement=[...app.querySelectorAll('[data-act]')].find(n=>n.dataset.act===b.dataset.act && n.dataset.value===b.dataset.value);
    replacement?.focus({preventScroll:true});
  }
});
window.addEventListener('hashchange',()=>{
  if (panel.open) panel.close();
  presentRoute(currentRoute(),true);
});
async function start() {
  app.setAttribute('aria-busy','true');
  RapideLoopData.activeSource = null;
  try {
    const contract=await RapideLoopData.loadContract();
    applyThemeTokens(contract.themes.tokens);
    fixtures=contract.fixtures;
    assets=RapideLoopData.selectors.normalizeDevices(fixtures.devices);
    dataSource=RapideLoopData.createSource(fixtures);
    RapideLoopData.activeSource=dataSource;
    // The four open incidents in the design scenario are separate from the
    // other assets with a severity value (EL-1208 is already recorded).
    landmarks=['EL-1203','EL-1207','EL-1201','EL-1206'].map(id=>assets.find(d=>d.id===id)).filter(Boolean);
    incidents=new Map(landmarks.map(d=>[d.id,{stage:'待认领',owner:null}]));
    for (const state of Object.values(pageState)) {
      state.status='idle'; state.data=null; state.error=null;
    }
    try { theme=localStorage.getItem('rapideloop-theme')==='dark'?'dark':'light'; } catch {}
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    if (!Object.hasOwn(routes,location.hash.slice(2))) history.replaceState(null,'','#/monitor');
    await Governance.load();
    presentRoute(currentRoute(),true);
  } catch {
    app.setAttribute('aria-busy','false');
    app.innerHTML='<section class="section card"><h1>模拟数据加载失败</h1><p>请检查交付契约文件后重试。</p>'+action('retry','重新加载')+'</section>';
  }
}
start();
