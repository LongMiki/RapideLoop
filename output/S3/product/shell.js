const routes = {
  monitor: ['室内监控','8786a0a1004277cc'], devices: ['设备管理','e850042857527272'],
  logs: ['日志管理','0551fb46c0fde192'], analysis: ['数据分析','e850042857527272'],
  permissions: ['权限管理','d0189966253a3168'], settings: ['系统设置','3512471c693fec84']
};
const dataRoutes = new Set(['devices','logs','analysis']);
const roleProfiles = [
  {id:'viewer', label:'只读访客', actor:'林可', scope:'监控、设备、日志、分析 · 已发布图档 · 配置只读'},
  {id:'duty', label:'值班调度', actor:'许知夏', scope:'监控、设备、日志、分析 · 图档草稿与导入 · 配置保存 · 告警演练'},
  {id:'map-admin', label:'地图管理员', actor:'周屿', scope:'全部页面 · 审批与发布 · 版本复核 · 配置审计与演练'}
];
let demoRole = 'duty';
const currentActor = () => roleProfiles.find(role => role.id === demoRole) || roleProfiles[1];
const profileForRole = id => roleProfiles.find(role => role.id === id) || roleProfiles[1];
function setDemoRole(role) {
  if (roleProfiles.some(profile => profile.id === role)) demoRole = role;
}
const canEditSettings = () => demoRole !== 'viewer';
const canDrill = () => demoRole !== 'viewer';
const canEditMaps = () => demoRole === 'duty' || demoRole === 'map-admin';
const canApproveMaps = () => demoRole === 'map-admin';
const grades = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
const alarmNames = ['', '电梯困人', '夹人风险', '电源异常', '维保过期'];
const app = document.querySelector('#app');
const panel = document.querySelector('#panel');
const viewState = {floor:'概览', plan:false, selected:null, notes:{}};
const pageState = {
  devices: {query:'', filter:'all', page:1, searchOpen:false, status:'idle', data:null, error:null},
  logs: {query:'', filter:'all', page:1, searchOpen:false, status:'idle', data:null, error:null},
  analysis: {query:'', filter:'current', page:1, searchOpen:false, status:'idle', data:null, error:null}
};
let fixtures, assets, landmarks, incidents, theme = 'light';
let dataSource = null;
let dataLoadVersion = 0;
const assetPath = name => 'product/assets/' + name;
const picture = file => '<img alt="" src="' + assetPath(file) + '">';
const brand = '<span class="brand"><img src="../../logo.svg" alt="">RapideLoop</span>';
const link = (route, label=routes[route][0]) => '<a href="#/' + route + '">' + label + '</a>';
const action = (name,label,attrs='') => '<button type="button" data-act="' + name + '" ' + attrs + '>' + label + '</button>';
const level = n => n ? '<span class="level s' + n + '">' + grades[n] + '级</span>' : '—';
const currentRoute = () => Object.hasOwn(routes, location.hash.slice(2)) ? location.hash.slice(2) : 'monitor';
const connected = d => d.connectivity === 'online' ? '在线' : '离线';
function themes() {
  return '<div class="switch" aria-label="显示主题">' + ['light','dark'].map((mode,i) =>
    action('theme', ['浅色','深色'][i], 'data-value="'+mode+'" aria-pressed="'+(mode===theme)+'"')).join('') + '</div>';
}
function navigation() {
  const activeIcons={devices:'14f406396eb7b69a',logs:'6e46dde97a0ca76f',analysis:'14f406396eb7b69a',permissions:'6da2a02861b8974e',settings:'c2fbfb9c27ac30cf'};
  return '<nav aria-label="园区管理">' + Object.entries(routes).map(([key,[name,file]]) =>
    '<a href="#/'+key+'" '+(currentRoute()===key?'aria-current="page"':'')+'>'+picture(((currentRoute()===key && activeIcons[key]) || file)+'.svg')+name+'</a>').join('') + '</nav>';
}
function showPanel(title, html, className='') {
  panel.className = className;
  panel.innerHTML = '<header><h2 id="panel-title">'+title+'</h2>'+action('dismiss',icon('close'),'aria-label="关闭" title="关闭"')+'</header>'+html;
  if (!panel.open) panel.showModal();
}
function adminState(route) {
  if (!dataRoutes.has(route)) return 'ready';
  const state = pageState[route].status;
  return state === 'ready' ? 'ready' : state === 'error' ? 'error' : 'loading';
}
function render(focusPage=false) {
  const route = currentRoute();
  app.innerHTML = route === 'monitor' ? monitorPage() : adminPage(route);
  document.title = routes[route][0]+' · RapideLoop';
  app.setAttribute('aria-busy', adminState(route) === 'loading' ? 'true' : 'false');
  if (focusPage) app.querySelector('h1')?.focus({preventScroll:true});
}
async function loadRoute(route, {focusPage=false, focusSelector=''}={}) {
  if (!dataRoutes.has(route) || !dataSource) { render(focusPage); return; }
  const version = ++dataLoadVersion;
  const state = pageState[route];
  state.status = 'loading';
  state.error = null;
  render(focusPage);
  try {
    const data = route === 'devices'
      ? await dataSource.devices({query:state.query, connectivity:state.filter, page:state.page})
      : route === 'logs'
        ? await dataSource.logs({query:state.query, handover:state.filter==='handover', page:state.page})
        : await dataSource.analysis({period:state.filter});
    if (version !== dataLoadVersion || currentRoute() !== route) return;
    state.data = data;
    state.status = 'ready';
    if (route !== 'analysis') state.page = data.page;
    render();
    if (focusSelector) app.querySelector(focusSelector)?.focus({preventScroll:true});
    else if (focusPage) app.querySelector('h1')?.focus({preventScroll:true});
  } catch (error) {
    if (version !== dataLoadVersion || currentRoute() !== route) return;
    state.status = 'error';
    state.error = error?.message || '读取失败';
    render();
    app.querySelector('[data-state="error"] h2')?.focus({preventScroll:true});
  }
}
function cancelDataLoad() {
  dataLoadVersion += 1;
}
function presentRoute(route=currentRoute(), focusPage=true) {
  if (dataRoutes.has(route) && dataSource) loadRoute(route, {focusPage});
  else { cancelDataLoad(); render(focusPage); }
}
function changeTheme(mode) {
  theme = mode;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try { localStorage.setItem('rapideloop-theme',theme); } catch {}
  render();
  app.querySelector('[data-act="theme"][aria-pressed="true"]')?.focus();
}
function summary(d) {
  return '<dl>'+[['编号',d.id],['安装位置',d.floor+' · '+d.location],['当前轿厢楼层',d.carFloor ?? '未回传'],['连接',connected(d)],['告警',level(d.severity)],['方向',d.direction ?? '未回传'],['载重',d.loadKg == null ? '未回传' : d.loadKg+' kg']].map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>';
}
function applyThemeTokens(tokens) {
  for (const [key,values] of Object.entries(tokens)) {
    for (const mode of ['light','dark']) document.documentElement.style.setProperty('--'+key+'-'+mode,values[mode]);
  }
}
