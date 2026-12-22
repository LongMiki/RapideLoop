// S4 views reuse the same domain, drafts and submission service as the map.
Object.assign(fields,{
 handoff:[['person','指定接收人',['许知夏','林予安']],['reason','交接原因与未结事项']],
 accept:[['source','确认接管依据']],reject:[['source','拒绝原因']],
 falseAlarm:[['personnel','人员核实',['尚未核实','已核实无困人']],['reason','误报原因'],['source','核验人及来源']],
 correct:[['reference','原记录请求编号'],['reason','更正理由'],['note','更正内容']]
});
function progress(){
 const e=ev();
 show('处置进展与责任交接','<p>'+e.id+' · '+e.stage+' · 当前责任人 '+esc(e.owner||'待认领')+'</p>'+
 (e.handoff?'<div class="notice">待 '+esc(e.handoff.person)+' 确认；原责任人仍为 '+esc(e.owner)+'<p>'+esc(e.handoff.reason)+'</p></div>':'')+
 '<ol>'+timeline()+'</ol><footer>'+
 (!e.result&&e.owner===actor?button('提出责任交接','handoff')+button('核实误报关闭','falseAlarm'):'')+
 (e.handoff?.person===actor?button('接受交接','accept','primary')+button('拒绝交接','reject'):'')+
 button('返回地图','done')+'</footer>');
}
function summary(){
 const e=ev();if(!e.result)return progress();
 show('结果摘要 · '+e.id,'<p>关闭类型：'+(e.closureType==='falseAlarm'?'误报关闭':'正常归档')+'</p><p>人员：'+esc(e.personnel)+'</p><p>设备：'+esc(e.result.device)+'；接管：'+esc(e.result.handoff)+'</p><p>事件关闭不代表设备恢复。</p><ol>'+timeline()+'</ol><p>更正须引用原记录编号：</p><ul>'+e.logs.map(l=>'<li><code>'+esc(l.request)+'</code> · '+labels[l.action]+'</li>').join('')+'</ul>'+button('追加更正','correct')+button('返回地图','done'));
}
let historyFilter={query:'',stage:'',date:''};
function historyView(){
 show('历史查询','<div class="history-filters"><label>设备或事件<input id="history-query" value="'+esc(historyFilter.query)+'"></label><label>状态<select id="history-stage"><option value="">全部</option>'+['待认领','协调中','待接单','已接单','已到场','待核验','已归档'].map(s=>'<option '+(s===historyFilter.stage?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>记录日期<input id="history-date" type="date" value="'+historyFilter.date+'"></label></div><div id="history-results"></div>'+button('返回地图','done'));historyResults();
}
function historyResults(){
 const rows=Object.values(db.events).filter(e=>(e.id+' E12-05-'+e.device).includes(historyFilter.query)&&(!historyFilter.stage||e.stage===historyFilter.stage)&&(!historyFilter.date||e.logs.some(l=>l.at.slice(0,10)===historyFilter.date)));
 document.querySelector('#history-results').innerHTML=rows.map(e=>'<button class="history-row" data-action="'+(e.result?'archive-':'record-')+e.device+'">'+e.id+' · E12-05-'+e.device+'<small>'+e.stage+' / '+(e.owner||'待认领')+' / '+e.logs.length+' 条记录</small></button>').join('')||'<p role="status">当前条件无结果，请调整筛选。</p>';
}
for(const type of ['input','change'])document.addEventListener(type,e=>{
 const key={'history-query':'query','history-stage':'stage','history-date':'date'}[e.target.id];if(key){historyFilter[key]=e.target.value;historyResults()}
});
function guide(){show('方案导览 · 使用当前业务状态','<p>导览只解释操作，不生成接单、到场或救援结果。</p><ol><li>空间总览：全楼四级标记，选择设备或通过索引定位。</li><li>事件确认：核对来源，再认领当前事件。</li><li>联系记录：记录对象、渠道与结果，失败可保存草稿。</li><li>进展与交接：明确接单、到场各自填写反馈；指定接收人确认才转移责任。</li><li>结果核验：核实人员结果，补全设备后续接管。</li><li>结果摘要：查看关闭类型、设备未恢复与追加更正。</li><li>历史查询：按事件、设备、日期和状态检索。</li></ol><p>当前 '+ev().id+'：'+ev().stage+'。返回地图后继续同一事件。</p>'+button('继续自由操作','done','primary'))}
document.addEventListener('click',e=>{
 const a=e.target.closest('button')?.dataset.action;
 if(a?.startsWith('record-')){view.id=a.slice(7);render();progress()}
 if(a?.startsWith('archive-'))summary();

});
// Keyboard equivalent of camera drag; device index remains the precise selection path.
canvas.tabIndex=0;
canvas.addEventListener('keydown',e=>{
 if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||view.mode!=='立体')return;
 e.preventDefault();view.yaw+=(e.key==='ArrowRight'?.12:e.key==='ArrowLeft'?-.12:0);
 view.pitch=Math.max(.16,Math.min(1.4,view.pitch+(e.key==='ArrowDown'?.08:e.key==='ArrowUp'?-.08:0)));drawMap();
});
let focusReturn=null;
document.addEventListener('click',e=>{if(!modal.open&&e.target.closest('button'))focusReturn=e.target.closest('button')},true);
modal.addEventListener('close',()=>{if(!modal.open){if(focusReturn?.isConnected)focusReturn.focus();else document.querySelector('.panel .primary')?.focus()}});
