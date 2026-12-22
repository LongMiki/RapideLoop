const anchor = (x,y) => 'left:'+x/14.4+'%;top:'+y/8.1+'%';
function mapScene() {
  const upper = viewState.floor==='2F';
  const variant = upper ? 'second' : viewState.plan ? 'plan' : theme==='dark'?'night':'overview';
  const map = cartography[variant];
  const nightVariant = theme==='dark' && ['plan','second'].includes(variant);
  const layers = map.layers.map((file,i) => '<img alt="" class="map-layer '+(nightVariant && i?'night-material':'')+'" src="'+assetPath(nightVariant && !i ? cartography.night.layers[0] : file)+'">').join('');
  const labels = map.labels.map(([x,y,label]) => '<span class="room" style="'+anchor(x,y)+'">'+label+'</span>').join('');
  const accents = upper ? [['ffc5626d9e43a937','43cdf249ef506b38'],['4dfdf8d873a9cac5','518c66d512731a08']] : variant==='night' ? [['ccc86a6c4934fce1','63a7544fe16c357b'],['739c121b1a6e70a5','d5e80c5a39ad7581']] : [['833c2492dbaf1d43','e0081f455cb57744'],['8a0569a9b70cceed','cf668cc689670221']];
  const markers = map.rings.map(([x,y,file],i) => {
    const d = landmarks[upper ? [1,3][i] : [2,0][i]];
    return action('select','<span class="pin-label">'+picture(accents[i][1]+'.svg')+grades[d.severity]+' · '+d.label.replace('客','')+'</span>'+picture(file)+'<span class="pin-ring">'+picture(accents[i][0]+'.svg')+'</span>',
      'class="pin s'+d.severity+'" style="'+anchor(x,y)+'" data-id="'+d.id+'" aria-label="'+d.label+'，'+grades[d.severity]+'级，'+connected(d)+'" aria-pressed="'+(viewState.selected===d.id)+'"');
  }).join('');
  return '<div class="scene">'+layers+labels+markers+'</div>';
}
function monitorHeader() {
  const symbols = (theme==='dark'?cartography.night:cartography.overview).icons;
  const tool = (key,name,file,body='') => action(key,picture(symbols['img'+file])+body,'aria-label="'+name+'" title="'+name+'" class="tool '+key+'"');
  return '<header class="map-top">'+brand+tool('menu','导航菜单','Menu')+
    action('building','12 号楼 / 楼宇地图')+tool('import','导入楼宇地图','UploadFile')+
    tool('search','搜索楼宇、梯号或事件编号','Search','<span>搜索楼宇、梯号或事件编号</span>')+
    tool('messages','消息提醒，2 条未读','Notifications','<sup>2</sup>')+
    tool('account','账号与权限','AccountCircle',currentActor().actor+' <small>'+currentActor().label+'</small>')+themes()+'</header>';
}
function monitorPage() {
  const {floor,selected,plan} = viewState;
  const device = assets.find(d=>d.id===selected);
  const title = floor==='2F'?'二层室内定位':plan?'一层室内平面':'中央客梯区';
  const metrics = RapideLoopData.selectors.assetMetrics(assets);
  const floors = RapideLoopData.selectors.publishedMapFloors(assets);
  const queue = landmarks.map(d => action('select',level(d.severity)+'<span><b>'+alarmNames[d.severity]+'</b><small>'+d.floor+' · '+d.label+'</small></span><em>'+(d.severity===1?'待认领':'›')+'</em>',
    'class="alarm s'+d.severity+'" data-id="'+d.id+'" aria-pressed="'+(d.id===selected)+'"')).join('');
  const card = device ? '<aside class="detail card"><header><b>'+device.label+' · 处置记录</b>'+action('clear',icon('close'),'title="收起处置卡" aria-label="收起处置卡"')+'</header><p>'+level(device.severity)+'　'+connected(device)+'　·　'+incidents.get(device.id).stage+'</p><small>安装位置　'+device.floor+' · '+device.location+'</small><label>值班备注<textarea id="note" rows="2" placeholder="记录待核实事项">'+esc(viewState.notes[device.id]||'')+'</textarea></label></aside>' : '';
  return '<section class="monitor">'+mapScene()+monitorHeader()+
    '<div class="map-left"><div class="location">云栖园区 / 12 号楼</div><h1 tabindex="-1">'+title+'</h1><p>12 号楼 · '+(floor==='2F'?'2F':'1F')+' 室内'+(plan?'平面':'剖视')+'</p>'+
    action('select','Ⅰ 级　·　03 号梯困人　↗','class="urgent s1" data-id="EL-1203"')+
    '<section class="card queue"><header><b>当班告警</b><small>'+landmarks.length+' 条未结</small></header>'+queue+'</section>'+
    '<section class="card snapshot"><header><b>楼宇设备</b><small>示例</small></header><div>'+[[metrics.total,'总计'],[metrics.online,'在线'],[metrics.offline,'离线']].map(([n,t])=>'<span><strong>'+n+'</strong>'+t+'</span>').join('')+'</div></section>'+link('devices','设备简表')+'</div>'+
    '<aside class="floor"><div>'+['概览',...floors].map(f=>action('floor',f,'data-value="'+f+'" aria-pressed="'+(floor===f)+'"')).join('')+'</div><small>'+(floor==='2F'?'2F':'1F')+' · 2 处标记</small></aside>'+
    '<footer class="map-bottom"><div>'+link('devices','设备索引')+link('logs','事件记录')+action('plan',plan?'立体':'平面')+'</div><small>模拟数据 · 室内布局示意</small></footer>'+card+'</section>';
}
function locateDevice(id) {
  const d=assets.find(d=>d.id===id);
  if (!d) return;
  viewState.selected=id;
  viewState.floor=d.floor;
  viewState.plan=false;
  render();
  app.querySelector('.pin[aria-pressed="true"]')?.focus();
}
