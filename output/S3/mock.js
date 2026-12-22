const devices=[
 {id:'03',level:1,type:'电梯困人',floor:1,x:-.20,z:0},
 {id:'07',level:2,type:'夹人风险',floor:2,x:.56,z:-.42},
 {id:'01',level:3,type:'电源异常',floor:1,x:-.66,z:.30},
 {id:'06',level:4,type:'维保过期',floor:2,x:.70,z:.49}
];
const seed=()=>({schema:1,seq:0,events:Object.fromEntries(devices.map(d=>[d.id,{id:'RL-0'+(28+d.level+2),device:d.id,stage:'待认领',owner:'',rev:0,logs:[],result:null}])),drafts:{},receipts:{},pending:{}});
const mock={mode:'normal',available:true,loading:false,delay:220};
const clock=n=>new Date(Date.parse('2026-11-04T09:32:00+08:00')+n*60000).toISOString();
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false});
