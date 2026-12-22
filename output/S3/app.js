const hud=document.querySelector('#hud'),modal=document.querySelector('#modal');
const labels={claim:'认领事件',contact:'记录联系',dispatch:'记录派单',receipt:'记录明确接单',decline:'记录拒接',arrival:'记录到场反馈',verify:'核验人员结果',close:'确认归档',handoff:'提出责任交接',accept:'接受交接',reject:'拒绝交接',falseAlarm:'核实误报关闭',correct:'追加更正'};
const nextAction={'待认领':'claim','协调中':'contact','待接单':'receipt','已接单':'arrival','已到场':'verify','待核验':'close'};
let route='space';
let editing=null,initial='',busy=false,error='',inspect='';const ev=()=>db.events[view.id];
const button=(name,a,v='')=>btn(name,a,v);
function render(){
 const e=ev(),d=devices.find(d=>d.id===view.id),req=db.pending[view.id],a=e.stage==='协调中'&&e.logs.some(l=>l.action==='contact')?'dispatch':nextAction[e.stage];
 hud.innerHTML=`<header class="brand glass"><i>◇</i><b>RapideLoop</b><span>云栖园区<br>电梯中控</span></header>
 <button class="search glass" data-action="search">⌕　搜索楼栋、电梯或事件</button><button class="notifications glass" data-action="notifications" aria-label="告警通知">${icon('alert')} 通知</button><button class="user glass" data-action="settings">${actor} · 当班　 /　演示设置</button>
 <nav class="glass">${button('空间总览','space','subtle')}${button('设备索引','devices')}${button('事件日志','history')}${button('方案导览','guide')}</nav>
 <div class="heading"><small>BUILDING 12　 /　 ${view.floor?'LEVEL 0'+view.floor:'ALL LEVELS'}</small><h1>12号楼 · 中央客梯区</h1><small>空间示意　 /　 本地模拟</small></div>
 <aside class="quick glass"><small>当前选中设备　E12-05-${e.device}</small><h3>5单元 / ${Number(e.device)}号客梯</h3>${button(e.owner&&!e.result?'联系乘客':'联系记录',e.owner&&!e.result?'contact':'timeline','subtle')} ${button('设备定位','locate','subtle')}</aside>
 <section class="panel glass" aria-live="polite"><small>${e.id}　 /　 ${e.stage}</small><h2>${req?'提交待核对':e.result?'处置结果已归档':d.type}</h2><p>协调责任人　<strong>${e.owner||'待认领'}</strong></p><p>${view.floor&&view.floor!==d.floor?'选中设备位于 '+d.floor+'F，当前浏览 '+view.floor+'F。':e.result?esc(e.personnel)+' · '+esc(e.result.device)+'，接管：'+esc(e.result.handoff):esc(e.logs.at(-1)?.values.note||e.logs.at(-1)?.values.source||'云栖花园东区十二号住宅楼五单元中央客梯')}</p>
 ${view.floor&&view.floor!==d.floor?button('返回设备楼层','locate','subtle'):''}${button(req?'核对最近记录':a?labels[a]:'查看事件记录',req?'check':a||'timeline','primary block')}
 ${e.stage==='待接单'?button(labels.decline,'decline','ghost'):''}<div class=panel-links>${button('事件确认','confirm','ghost')}${button(e.result?'结果摘要':'进展与交接',e.result?'summary':'progress','ghost')}</div></section>
 <div class="stats glass"><small>本班响应</small><strong>0${Object.values(db.events).filter(e=>!e.result).length}</strong> 个未结事件<p>Ⅰ ◆　Ⅱ ▲　Ⅲ ■　Ⅳ ●</p></div>
 <aside class="index glass"><h3>设备索引</h3>${deviceRows()}</aside>
 <div class="controls glass"><label>楼层 <select id="floor"><option value="0" ${view.floor===0?'selected':''}>全楼</option><option ${view.floor===1?'selected':''}>1</option><option ${view.floor===2?'selected':''}>2</option></select></label>${['平面','立体'].map(m=>button(m,m,view.mode===m?'subtle':'ghost')).join('')}${button('−','minus')}${button('＋','plus')}${button('复位','reset')}${view.mode==='立体'?button(view.isolate?'显示全楼':'隔离本层','isolate'):''}${button('图档','mapfiles','ghost')}</div>
 ${!readable?'<button class="problem" data-action="settings">存储不可用 · 检查恢复</button>':''}`;drawMap();document.querySelectorAll('nav button').forEach(b=>{const active=b.dataset.action===route;b.classList.toggle('subtle',active);if(active)b.setAttribute('aria-current','page')});
}
function deviceRows(){return devices.map(d=>`<button data-device="${d.id}" class="device ${d.id===view.id?'chosen':''}"><b>${d.id}</b>号梯　${d.floor}F　${d.type}</button>`).join('')}
function show(title,body){modal.classList.remove('receipt');modal.style.left='';modal.style.top='';if(modal.open)modal.close();modal.innerHTML='<h2>'+title+'</h2>'+body;if(!modal.open)modal.showModal()}
function end(){editing=null;error='';inspect='';modal.close();render()}
function timeline(){return ev().logs.map(l=>'<li>'+time(l.at)+'　'+labels[l.action]+' · '+l.actor+'<br><small>'+esc(Object.values(l.values).join(' / '))+'</small></li>').join('')||'<li>等待首次处理</li>'}
const fields={contact:[['source','联系渠道与对象'],['note','沟通记录']],dispatch:[['person','处置联系人'],['source','渠道与说明']],receipt:[['source','接单反馈人及渠道'],['actual','实际接单时间']],decline:[['source','拒接来源与说明']],arrival:[['source','到场反馈来源'],['actual','实际到场时间']],verify:[['personnel','人员结果',['尚未核实','人员已安全离开','人员已移交后续处置']],['source','核实来源']],close:[['device','设备后续',['停用待检','状态未知']],['handoff','后续接管人及依据'],['source','核验来源']]};
function form(a){
 if(db.pending[view.id])return check();
 editing=a;const v=db.drafts[draftKey(view.id,a)]||{};
 const html=(fields[a]||[]).map(([k,label,opts])=>'<label class="field">'+label+(opts?'<select required name="'+k+'"><option value="">请选择</option>'+opts.map(s=>'<option '+(v[k]===s?'selected':'')+'>'+s+'</option>').join('')+'</select>':'<textarea required name="'+k+'">'+esc(v[k]||'')+'</textarea>')+'</label>').join('');
 show(labels[a],'<form id="form">'+html+'<p id="message" role="alert"></p><footer>'+button('返回','leave')+button('保存草稿','draft')+'<button type="submit" class="btn primary">确认记录</button></footer></form>');modal.querySelectorAll('button[data-action]').forEach(b=>b.type='button');initial=JSON.stringify(values())
}
function values(){return Object.fromEntries(new FormData(modal.querySelector('form')))}
function message(s){modal.querySelector('#message').textContent=s}
async function send(req){
 if(busy)return;busy=true;modal.querySelectorAll('button').forEach(b=>b.disabled=true);
 const msg=modal.querySelector('#message');if(msg)msg.textContent='正在提交…';
 try{await transmit(req);end()}catch(e){error=e.message;editing=null;check(true)}finally{busy=false;render()}
}
function check(probe=true){
 const req=db.pending[view.id];if(!req)return;
 let status='仍未知';if(probe)try{status=resolveRequest(req)?'已写入':'确认未写入'}catch{}
 inspect=status;editing=null;
 show(status,'<p>'+({'已写入':'已找到相同请求的记录，已恢复事件状态。','确认未写入':'未找到该请求的回执，可用原请求重试。','仍未知':'尚未核实写入结果。保留输入，核对完成前禁止重试。'}[status])+'</p><blockquote>'+esc(Object.values(req.values).join(' / ')||labels[req.action])+'</blockquote><footer>'+button('返回地图','done')+(status==='仍未知'?button('核对最近记录','check','primary')+button('恢复本地读取','restore'):status==='确认未写入'?button('原请求重试','retry','primary')+button('返回编辑','editAgain'):button('查看事件记录','timeline','primary'))+'</footer>');modal.close();modal.classList.add('receipt');modal.show();render();const panel=document.querySelector('.panel');if(innerWidth>=900){modal.style.left=panel.style.left;modal.style.top=panel.style.top}modal.querySelector('button')?.focus()
}
function leave(){
 if(busy)return;if(!editing||JSON.stringify(values())===initial)return end();
 if(!modal.querySelector('#guard'))modal.querySelector('form').insertAdjacentHTML('beforeend','<div id="guard" class="notice warning">输入尚未提交。'+button('继续编辑','continue')+button('存草稿离开','draft')+button('放弃本次编辑','discard')+'</div>');modal.querySelectorAll('#guard button').forEach(b=>b.type='button')
}
modal.addEventListener('cancel',e=>{e.preventDefault();leave()});window.addEventListener('beforeunload',e=>{if(editing&&JSON.stringify(values())!==initial){e.preventDefault();e.returnValue=''}});
document.addEventListener('submit',e=>{e.preventDefault();if(busy||!editing)return;try{const req=prepare(view.id,editing,values());send(req)}catch(err){message(err.message)}});
function mapFiles(){
 show('本地地图文件','<p>导入或导出本楼层空间示意的设备位置。JSON v1 包含楼层、设备编号和坐标。</p><label class="field">导入地图<input id="mapfile" type="file" accept=".json,application/json"></label><p id="map-status" role="status"></p>'+button('导出 JSON','export')+button('返回','done'));
}
const mapSchema='radi-loop-map-v1';
function parseMap(raw){
 const m=JSON.parse(raw);
 if(m.schema!==mapSchema||!Array.isArray(m.devices)||m.devices.length!==devices.length)throw Error('文件版本或设备数量不符');
 return devices.map(d=>{
  const row=m.devices.find(x=>x.id===d.id);
  if(!row||![1,2].includes(row.floor)||![row.x,row.z].every(v=>Number.isFinite(v)&&Math.abs(v)<=1))throw Error('设备编号、楼层或坐标无效');
  return {id:d.id,x:row.x,z:row.z,floor:row.floor};
 });
}
function exportMap(){
 const contents=JSON.stringify({schema:mapSchema,devices:devices.map(({id,x,z,floor})=>({id,x,z,floor}))},null,2);
 const url=URL.createObjectURL(new Blob([contents],{type:'application/json'})),a=document.createElement('a');
 a.href=url;a.download='RadiLoop-12号楼.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('change',async e=>{
 if(e.target.id==='floor'){view.floor=Number(e.target.value);render()}
 if(e.target.id==='mapfile'&&e.target.files.length){
  try{const rows=parseMap(await e.target.files[0].text());const next=structuredClone(db);next.mapRows=rows;persist(next);rows.forEach((r,i)=>Object.assign(devices[i],r));render();document.querySelector('#map-status').textContent='地图已导入，选中设备已保留。'}
  catch(err){document.querySelector('#map-status').textContent='保留原地图：'+err.message}
 }
});
if(db.mapRows)db.mapRows.forEach((r,i)=>Object.assign(devices[i],r));
document.addEventListener('input',e=>{if(e.target.id==='query'){for(const b of modal.querySelectorAll('.device'))b.hidden=!b.textContent.includes(e.target.value)&&!('E12-05-'+b.dataset.device+' '+db.events[b.dataset.device].id).includes(e.target.value)}});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||busy)return;
 if(b.dataset.device){if(modal.open)end();selectDevice(b.dataset.device,true);return}
 const a=b.dataset.action;if(!a)return;if(['space','devices','history','guide'].includes(a))route=a;
 if(a in rules){if(a==='claim'){try{const r=prepare(view.id,a,{});show('认领事件','<p id="message"></p>');send(r)}catch(err){show('无法认领','<p>'+esc(err.message)+'</p>'+button('返回','done'))}}else form(a);return}
 if(a==='leave')return leave();if(a==='continue')return modal.querySelector('#guard').remove();if(a==='done'||a==='discard')return end();
 if(a==='draft'){try{draft(view.id,editing,values());end()}catch(err){message(err.message)}return}
 if(a==='check')return check();if(a==='retry'&&inspect==='确认未写入')return send(db.pending[view.id]);
 if(a==='editAgain'){const r=db.pending[view.id];try{draft(view.id,r.action,r.values);releaseAbsent(r);form(r.action)}catch(err){error=err.message;check()}return}
 if(a==='restore'){mock.available=true;try{db=read();readable=true}catch{readable=false}if(db.pending[view.id])return check();return end()}
 if(a==='settings')return show('本地演示场景','<p>本地顺序模拟角色：'+actor+'</p>'+button('切换值班员','switchActor')+button('方案导览','guide')+'<p>下一次提交结果</p>'+['normal','fail','unknown','unknownAbsent'].map((v,i)=>button(['正常','写入失败','已写入但回执丢失','未写入且回执丢失'][i],'mock-'+v)).join('')+button(mock.loading?'关闭慢速提交':'开启慢速提交','slow')+button('模拟存储不可用','offline')+button('恢复本地读取','restore')+button('返回','done'));
 if(a.startsWith('mock-')){mock.mode=a.slice(5);end();return}
 if(a==='slow'){mock.loading=!mock.loading;mock.delay=mock.loading?2500:220;end();return} if(a==='offline'){mock.available=false;readable=false;end();return}
 if(a==='switchActor'){actor=actor==='许知夏'?'林予安':'许知夏';end();return}
 if(a==='guide')return guide();
 if(a==='progress')return progress();
 if(a==='summary')return summary();
 if(a==='confirm')return show('事件确认 · '+ev().id,'<p>来源：固定本地告警样例；设备 E12-05-'+view.id+'</p><p>分级仅为视觉样例，专业响应规则尚待业务确认。</p>'+button('查看处置进展','progress')+button('返回地图','done'));
 if(a==='space'){end();return}
 if(a==='timeline')return show('事件记录 · '+ev().id,'<ol>'+timeline()+'</ol>'+button('返回地图','done'));
 if(a==='history')return historyView();
 if(a==='legacy-history')return show('已归档事件',Object.values(db.events).filter(x=>x.result).map(x=>button(x.id+' · '+x.result.personnel,'archive-'+x.device)).join('')||('<p>暂无归档事件</p>'+button('返回','done')));
 if(a.startsWith('archive-')){view.id=a.slice(8);render();return show('归档摘要','<p>'+esc(ev().result.personnel)+' · '+esc(ev().result.device)+'<br>接管：'+esc(ev().result.handoff)+'</p><ol>'+timeline()+'</ol>'+button('返回','done'))}
 if(a==='notifications')return show('本班告警通知',deviceRows()+button('返回','done')); if(a==='devices'||a==='search')return show('定位设备',(a==='search'?'<input id="query" aria-label="搜索设备" placeholder="设备编号或告警类型">':'')+deviceRows()+button('返回','done'));
 if(a==='mapfiles')return mapFiles(); if(a==='export')return exportMap(); if(a==='locate')return selectDevice(view.id,true);
 if(a==='平面'||a==='立体')view.mode=a;
 if(a==='reset'){view.yaw=.55;view.pitch=.65;view.zoom=1}
 if(a==='isolate')view.isolate=!view.isolate;
 if(a==='plus'||a==='minus')view.zoom=Math.max(.65,Math.min(1.6,view.zoom+(a==='plus'?.15:-.15)));
 render()
});render();


