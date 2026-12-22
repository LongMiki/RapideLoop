const subtitles = {
  devices: () => assets.length + ' 台模拟设备 · 3F、4F 有资产记录，楼层图待发布',
  logs: () => fixtures.eventRows.length + ' 条模拟审计记录 · 按发生时间倒序',
  analysis: () => '按事件发生时间聚合 · 演示周期与当班设备快照独立',
  permissions: () => '查看角色可见范围、演示身份与服务端发布守卫',
  settings: () => '管理显示模式、告警演练、园区配置与图档入口'
};
const searchLabels = {devices:'查找设备', logs:'查找事件或交接编号'};
const tableNames = {devices:'设备列表', logs:'事件与操作记录'};
const nounNames = {devices:'台', logs:'条'};
const card = (title,body) => '<section class="card section"><h2>'+title+'</h2>'+body+'</section>';
const stat = (label,value,note) => '<div class="card stat">'+label+'<strong>'+value+'</strong><small>'+note+'</small></div>';
function table(title,headers,rows) {
  return '<section class="card table-card"><h2>'+title+'</h2><div class="scroller" role="region" aria-label="'+title+'" tabindex="0"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></section>';
}
function strip(counts) {
  return '<div class="strip" aria-hidden="true">'+counts.map((n,i)=>'<i class="s'+(i+1)+'" style="flex:'+n+'"></i>').join('')+'</div>';
}
function searchForm(route) {
  const state = pageState[route];
  const label = searchLabels[route];
  if (!state.searchOpen && !state.query) return action('open-search',label,'class="end"');
  return '<form class="search-form" role="search" data-query-route="'+route+'" aria-label="'+label+'">'+
    '<input id="'+route+'-query" name="q" type="search" value="'+esc(state.query)+'" placeholder="'+label+'" aria-label="'+label+'" autocomplete="off">'+
    '<button type="submit">查找</button>'+
    (state.query ? action('clear-search','清除') : action('close-search','取消'))+
    '</form>';
}
function pager(data, noun) {
  const previous = data.page > 1 ? action('page','‹ 第 '+(data.page-1)+' 页','data-page="'+(data.page-1)+'"') : '';
  const next = data.page < data.pages ? action('page','第 '+(data.page+1)+' 页 ›','data-page="'+(data.page+1)+'"') : '';
  return '<footer class="pager" data-pager>共 '+data.total+' '+noun+' · 每页 '+data.pageSize+' '+noun+'　<span>'+data.page+'</span>'+previous+next+'</footer>';
}
function statePanel(kind, title, description, actions='') {
  const status = kind === 'loading' ? ' role="status" aria-live="polite"' : kind === 'error' ? ' role="alert"' : ' role="status"';
  const heading = kind === 'error' ? '<h2 tabindex="-1">'+title+'</h2>' : '<h2>'+title+'</h2>';
  const body = kind === 'loading'
    ? '<div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>'
    : '';
  return '<section class="card state-panel '+kind+'-state" data-state="'+kind+'"'+status+'>'+
    '<span class="state-mark" aria-hidden="true">'+(kind==='loading'?'…':kind==='error'?'!':'∅')+'</span>'+heading+
    '<p>'+description+'</p>'+body+(actions?'<div class="state-actions">'+actions+'</div>':'')+'</section>';
}
function loadingPanel(route) {
  return statePanel('loading','正在读取模拟数据…',route==='devices'?'设备列表将从交付契约读取。':route==='logs'?'事件记录将从交付契约读取。':'两周统计样本将从交付契约读取。');
}
function recoveryActions(route) {
  const state = pageState[route];
  if (route === 'analysis') {
    return state.filter === 'current' ? '' : action('period','返回本周','data-value="current"');
  }
  if (state.query) return action('clear-search','清除查找');
  return state.filter === 'all' ? '' : action('filter','返回全部','data-value="all"');
}
function errorPanel(route) {
  return statePanel('error','无法读取模拟数据','本地适配器暂时不可用；当前查询、筛选与页码已保留，可重试或返回默认范围。',
    action('retry-data','重试读取','class="primary"')+recoveryActions(route));
}
function emptyPanel(route, data) {
  const devicesPage = route === 'devices';
  return statePanel('empty',
    devicesPage?'没有匹配的模拟设备':'没有匹配的模拟记录',
    '当前查询与筛选范围内共 0 '+(devicesPage?'台设备':'条记录')+'。可调整关键词，或清除筛选回到全部样本。',
    recoveryActions(route) || action('filter','查看全部','data-value="all"')
  ) + pager(data, devicesPage?'台':'条');
}
function deviceMetrics(data) {
  const counts = data.severityCounts;
  return '<div class="metrics">'+stat('设备总数',data.metrics.total,'12 号楼')+
    stat('在线 / 离线',data.metrics.online+' / '+data.metrics.offline,'在线率 '+data.metrics.onlineRate+'%')+
    card('按告警等级',strip(counts)+'<div class="legend">'+counts.map((n,i)=>'<span class="s'+(i+1)+'">'+grades[i+1]+'级 '+n+' 台</span>').join('')+'</div>')+'</div>';
}
function records(route, data) {
  const devicesPage = route === 'devices';
  const state = pageState[route];
  const metrics = devicesPage ? deviceMetrics(data) : '';
  const bar = '<div class="toolbar card">'+
    action('filter',devicesPage?'全部 · '+data.metrics.total:'全部记录','data-value="all" aria-pressed="'+(state.filter==='all')+'"')+
    action('filter',devicesPage?'离线 · '+data.metrics.offline:'仅交接','data-value="'+(devicesPage?'offline':'handover')+'" aria-pressed="'+(state.filter===(devicesPage?'offline':'handover'))+'"')+
    (devicesPage?action('building','楼宇 · 12 号楼'):'')+searchForm(route)+'</div>';
  if (!data.total) return metrics+bar+emptyPanel(route,data);
  const columns = devicesPage?['设备','编号','安装位置','地图状态','连接','告警','方向','载重','操作']:['发生时间','记录编号','操作类型','告警等级','记录状态','操作'];
  const rows = data.items.map(d=>(devicesPage?[d.label,d.id,d.floor+' · '+d.location,d.mapPublished?'已发布':'待发布',connected(d),level(d.severity),d.direction??'—',d.loadKg==null?'未回传':d.loadKg+' kg']:[d.time,d.id,d.title,level(d.severity),d.status]).concat(action(devicesPage?'device':'event','详情','data-id="'+(d.key||d.id)+'" aria-label="查看 '+(d.label||d.id+' '+d.title)+' 详情"')));
  const timeline = devicesPage?'':card('RL-031 · 处置时间轴','<small>12 号楼 / 03 号梯 · 固定演示样本</small><ol class="timeline">'+fixtures.eventRows.filter(d=>d.deviceId==='EL-1203').slice().reverse().map(d=>'<li><small>'+d.time+'</small><b>'+d.title+'</b></li>').join('')+'</ol>');
  return metrics+bar+'<div class="'+(devicesPage?'':'log-grid')+'"><div>'+table(tableNames[route],columns,rows)+pager(data,nounNames[route])+'</div>'+timeline+'</div>';
}
function analysisPage(data) {
  const state = pageState.analysis;
  const total = data.total;
  const chart = '<div class="legend">'+grades.slice(1).map((g,i)=>'<span class="s'+(i+1)+'">'+g+'级</span>').join('')+'</div><div class="bars">'+data.days.map((day,index)=>{
    const sum = day.reduce((a,b)=>a+b,0);
    return '<div class="column" aria-label="周'+'一二三四五六日'[index]+'，各级 '+day.join('、')+'"><b>'+sum+'</b><div class="stack" style="height:'+sum/16*82+'%">'+day.map((n,i)=>'<i class="s'+(i+1)+'" style="flex:'+n+'"></i>').join('')+'</div><small>周'+'一二三四五六日'[index]+'</small></div>';
  }).join('')+'</div>';
  return '<div class="toolbar">'+[['current','本周'],['previous','上周'],['empty','无数据范围']].map(([v,t])=>action('period',t,'data-value="'+v+'" aria-pressed="'+(v===state.filter)+'"')).join('')+'</div>'+
    (total?'<div class="chart-grid">'+card('每日告警量','<small>累计 '+total+' 条 / 模拟样本</small>'+chart)+card('等级构成','<small>总数与左图同口径</small>'+strip(data.counts)+data.counts.map((n,i)=>'<p class="breakdown">'+level(i+1)+'<span>'+n+' 条</span><span>'+Math.round(n/total*100)+'%</span></p>').join(''))+'</div>'
      :statePanel('empty','当前范围暂无模拟记录','模拟样本只包含本周与上周；可返回本周或重新读取。',action('period','返回本周','data-value="current"')))+
    '<p class="card section">统计样本仅用于演示，告警等级分布与实时资产快照分别统计。</p>';
}
function permissionsPage() {
  const actor=currentActor();
  const rows=[
    ['查看监控、设备、日志、分析',1,1,1],
    ['查看已发布图档、发布记录与导出',1,1,1],
    ['导入图档、人工校对、绑定与草稿',0,1,1],
    ['提交图档审批',0,1,1],
    ['审批、发布与版本复核',0,0,1],
    ['保存园区配置',0,1,1],
    ['查看配置变更记录',1,1,1],
    ['启动、结束告警演练',0,1,1]
  ];
  return '<div class="three">'+stat('当前演示角色',actor.actor,actor.label)+
    stat('角色数量',String(roleProfiles.length).padStart(2,'0'),'只读 / 值班 / 管理员')+
    stat('服务端守卫','已启用','越权请求不写入')+'</div>'+
    '<section class="card section role-switch-card"><h2>演示身份</h2>'+
    '<p>切换身份用于验证可见范围与服务器动作守卫，不代表真实登录。</p>'+
    '<div class="switch role-switch" role="group" aria-label="演示身份">'+
    roleProfiles.map(role=>action('demo-role',role.label,'data-value="'+role.id+'" aria-pressed="'+(role.id===demoRole)+'"')).join('')+
    '</div><p class="role-current" role="status">当前：'+esc(actor.actor)+' · '+esc(actor.label)+'　可见范围：'+esc(actor.scope)+'</p></section>'+
    '<div class="role-scopes">'+roleProfiles.map(role=>'<article class="card role-scope'+(role.id===demoRole?' active':'')+'"'+(role.id===demoRole?' aria-current="true"':'')+'>'+
      '<header><b>'+esc(role.label)+'</b>'+(role.id===demoRole?'<span class="import-tag">当前</span>':'')+'</header>'+
      '<small>操作人：'+esc(role.actor)+'</small><p>'+esc(role.scope)+'</p></article>').join('')+'</div>'+
    table('角色权限矩阵',['能力项','只读访客','值班调度','地图管理员'],rows.map(([label,...rules])=>[label,...rules.map(n=>n?'✓　允许':'受限')]))+
    '<section class="card section guard-card"><header><b>服务器端动作守卫</b><span class="import-tag">发布前置校验</span></header>'+
    '<p>未授权发布会由服务端返回当前身份、所需角色与“数据未改变”说明；草稿和已发布版本均保留。</p>'+
    '<div class="config-actions">'+action('permissions-publish-probe','验证发布守卫','class="primary"')+action('account','查看当前账号权限')+link('logs','日志')+'</div></section>'+
    '<p class="import-note neutral">演示身份由页面通过 X-Demo-Role 请求头传递，仅用于本地演示；生产环境须替换为真实服务端会话与授权。</p>';
}
function settingsPage() {
  return card('显示与主题','<p>主题设置在监控首页与后台页面共享</p>'+themes())+
    card('通知与交接','<p>用于区分紧急告警、一般提醒和账号权限</p><div class="toolbar">'+level(1)+' 高优先级'+action('drill','四级告警演练','class="end"')+action('messages','查看消息示例')+'</div>')+
    card('楼宇地图与导入','<p>维护楼宇图档、设备绑定和发布范围</p>'+action('building','楼宇与楼层')+' '+action('import','导入图档'))+
    Governance.settingsSections();
}
function pageBody(route) {
  if (route === 'settings') return settingsPage();
  if (route === 'permissions') return permissionsPage();
  const state = pageState[route];
  if (state.status === 'error') return errorPanel(route);
  if (state.status !== 'ready' || !state.data) return loadingPanel(route);
  return route === 'analysis' ? analysisPage(state.data) : records(route,state.data);
}
function adminPage(route) {
  const actor=currentActor();
  return '<div class="admin"><aside class="sidebar">'+brand+'<small>园区管理</small>'+navigation()+action('account',picture('de44f16d8211a28d.svg')+'<span><b>'+esc(actor.actor)+'</b><small>'+esc(actor.label)+' · 云栖园区</small></span>','class="who"')+'</aside><section class="workspace"><header class="bar">云栖园区 / 后台管理'+link('monitor','返回室内监控')+'</header><article class="content" data-page="'+route+'" data-state="'+adminState(route)+'"><header class="page-title"><div><h1 tabindex="-1">'+routes[route][0]+'</h1><p>'+subtitles[route]()+'</p></div><small>模拟数据</small></header>'+pageBody(route)+'</article></section></div>';
}
