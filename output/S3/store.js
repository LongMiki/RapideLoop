const STORAGE='radi-loop-s3-v1';
let db=seed(),readable=true;
function read(){
 if(!mock.available)throw Error('本地存储不可用');
 const raw=localStorage.getItem(STORAGE);
 if(raw===null)return seed();
 const s=JSON.parse(raw);
 if(s.schema!==1||!s.events||!s.receipts||!s.pending||!s.drafts)throw Error('无法读取本地记录');
 return s;
}
try{db=read()}catch{readable=false}
function persist(next){
 if(!readable||!mock.available)throw Error('本地记录不可写，输入仍在当前页面');
 localStorage.setItem(STORAGE,JSON.stringify(next));db=next;
}
function draft(id,action,v){const n=structuredClone(db);n.drafts[draftKey(id,action)]={...v};persist(n)}
function prepare(id,action,v){
 const old=db.pending[id];if(old)throw Error('请先核对上次提交');
 const e=db.events[id],req={id,action,actor,values:v,rev:e.rev,key:e.id+'/'+e.rev+'/'+action};
 transition(db,req); // validate before recording intent
 const n=structuredClone(db);n.pending[id]=req;persist(n);return req;
}
async function transmit(req){
 await new Promise(resolve=>setTimeout(resolve,mock.delay));
 const m=mock.mode;mock.mode='normal';
 if(m==='fail')throw Error('模拟写入失败，请核对最近记录');
 if(m!=='unknownAbsent')persist(transition(db,req));
 if(m==='unknown'||m==='unknownAbsent'){mock.available=false;throw Error('回执不可用，提交结果仍未知')}
 resolveRequest(req);
}
function resolveRequest(req){
 const latest=read();db=latest;readable=true;
 if(!latest.receipts[req.key])return false;
 const n=structuredClone(latest);delete n.pending[req.id];persist(n);return true;
}
function releaseAbsent(req){
 const n=read();if(n.receipts[req.key])throw Error('记录已经写入');
 delete n.pending[req.id];persist(n);
}
