let actor='许知夏';
const rules={
 claim:['待认领','协调中'],contact:['协调中','协调中'],dispatch:['协调中','待接单'],
 receipt:['待接单','已接单'],decline:['待接单','协调中'],arrival:['已接单','已到场'],
 verify:['已到场','待核验'],close:['待核验','已归档'],handoff:[],accept:[],reject:[],falseAlarm:[],correct:[]
};
function transition(state,req){
 const {id,action,values:v,key,rev}=req;
 if(state.receipts[key]){
   if(JSON.stringify(state.receipts[key].request)!==JSON.stringify(req))throw Error('请求编号冲突');
   return state;
 }
 const e=state.events[id];
 const who=req.actor||'许知夏';
 let rule=action==='contact'&&e&&['协调中','待接单','已接单','已到场','待核验'].includes(e.stage)?[e.stage,e.stage]:rules[action];
 if(e&&['handoff','accept','reject','falseAlarm'].includes(action)&&e.owner&&!e.result)rule=[e.stage,action==='falseAlarm'?'已归档':e.stage];
 if(e&&action==='correct'&&e.result)rule=[e.stage,e.stage];
 if(!e||!rule||e.stage!==rule[0]||e.rev!==rev)throw Error('事件已变化，请核对最新阶段');
 if(['accept','reject'].includes(action)){if(e.handoff?.person!==who)throw Error('仅指定接收人可确认交接')}
 else if(action!=='claim'&&e.owner!==who)throw Error('当前值班员未认领');
 const required={contact:['source','note'],dispatch:['person','source'],receipt:['source','actual'],decline:['source'],arrival:['source','actual'],verify:['personnel','source'],close:['device','handoff','source']};
 Object.assign(required,{handoff:['person','reason'],accept:['source'],reject:['source'],falseAlarm:['personnel','reason','source'],correct:['reference','reason','note']});
 for(const k of required[action]||[])if(!String(v[k]||'').trim())throw Error('请补全必填信息');
 if(action==='handoff'&&(e.handoff||v.person===who||!['许知夏','林予安'].includes(v.person)))throw Error('请选择另一位值班员，已有交接须先处理');
 if(action==='falseAlarm'&&v.personnel!=='已核实无困人')throw Error('须核实无困人后才能误报关闭');
 if(action==='correct'&&!e.logs.some(l=>l.request===v.reference))throw Error('请选择有效原记录');
 if(v.actual&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.actual))throw Error('实际时间请输入 HH:MM');
 if(action==='arrival'&&v.actual<e.logs.filter(l=>l.action==='receipt').at(-1)?.values.actual)throw Error('到场时间不能早于明确接单');
 if(action==='close'&&(!e.personnel||e.personnel==='尚未核实'))throw Error('人员结果未明确，不能归档');
 if(action==='verify'&&v.personnel==='尚未核实')throw Error('人员结果待核实，继续保留现场任务');
 const next=structuredClone(state),ev=next.events[id];
 next.seq++; ev.rev++;ev.stage=rule[1];
 if(action==='claim')ev.owner=who;
 if(action==='handoff')ev.handoff={person:v.person,from:who,reason:v.reason};
 if(action==='accept'){ev.owner=who;delete ev.handoff}
 if(action==='reject')delete ev.handoff;
 if(action==='falseAlarm'){ev.personnel=v.personnel;ev.closureType='falseAlarm';ev.result={...v,device:'状态未知',handoff:who+' · 后续设备核查'}}
 if(action==='dispatch')ev.person=v.person;
 if(action==='verify')ev.personnel=v.personnel;
 if(action==='close')ev.result={...v,personnel:ev.personnel};
 const last=ev.logs.at(-1)?.at,actual=v.actual?Date.parse('2026-11-04T'+v.actual+':00+08:00'):0;
 const at=new Date(Math.max(Date.parse(clock(next.seq)),last?Date.parse(last)+60000:0,actual)).toISOString();
 ev.logs.push({action,actor:who,at,values:{...v},from:e.stage,to:ev.stage,request:key});
 next.receipts[key]={request:structuredClone(req),at};
 delete next.drafts[who+'/'+id+'/'+action];
 return next;
}
const draftKey=(id,action)=>actor+'/'+id+'/'+action;
