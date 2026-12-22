const {chromium}=require('C:/Users/七海千秋/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const dir=path.join(__dirname,'evidence','S4-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(dir,{recursive:true});
 const b=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
 const p=await b.newPage({viewport:{width:1440,height:810}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(pathToFileURL(path.join(__dirname,'index.html')).href);
 assert.equal(await p.locator('.marker').count(),4);
 const shot=async n=>p.screenshot({path:path.join(dir,n+'.png')});
 const click=async a=>{const scope=await p.locator('#modal[open]').count()?p.locator('#modal'):p;await scope.locator('[data-action="'+a+'"]').first().click()};
 await shot('P01-overview');await click('confirm');await shot('P02-confirm');await click('done');
 await click('claim');await p.waitForFunction(()=>ev().owner==='许知夏');
 await click('contact');await p.locator('[name=source]').fill('轿厢对讲');await p.locator('[name=note]').fill('乘客反馈：照明仍可用，已告知保持原位等待。现场人员需从十二号楼五单元东侧入口进入，避免误入相邻楼栋。'.repeat(3));await shot('P03-long-contact');await click('leave');await click('draft');
 await click('progress');await click('handoff');await p.selectOption('[name=person]','林予安');await p.locator('[name=reason]').fill('换班；乘客联系待继续，尚未派单');await p.locator('form button[type=submit]').click();await p.waitForFunction(()=>ev().handoff);
 assert.equal(await p.evaluate(()=>ev().owner),'许知夏');await click('progress');await shot('P04-handoff');await click('done');
 await click('settings');await click('switchActor');await click('progress');await click('accept');await p.locator('[name=source]').fill('已核对未结事项并接受');await p.locator('form button[type=submit]').click();await p.waitForFunction(()=>ev().owner==='林予安');
 await click('progress');await click('falseAlarm');await p.selectOption('[name=personnel]','已核实无困人');await p.locator('[name=source]').fill('现场林予安逐梯确认');await p.locator('[name=reason]').fill('检修测试触发，已核实轿厢无人');await shot('P05-false-alarm');await p.locator('form button[type=submit]').click();await p.waitForFunction(()=>ev().result);
 const old=await p.evaluate(()=>JSON.stringify(ev().logs));await click('summary');await shot('P06-summary');await click('correct');await p.locator('[name=reference]').fill(await p.evaluate(()=>ev().logs[0].request));await p.locator('[name=reason]').fill('补充来源说明');await p.locator('[name=note]').fill('检修测试工单 WX-105');await p.locator('form button[type=submit]').click();await p.waitForFunction(()=>ev().logs.at(-1).action==='correct');assert.equal(await p.evaluate(()=>JSON.stringify(ev().logs.slice(0,-1))),old);
 await click('history');await p.locator('#history-query').fill('不存在');assert.match(await p.locator('#history-results').innerText(),/无结果/);await p.locator('#history-query').fill('RL-031');await shot('P07-history');await click('done');
 const guards=await p.evaluate(()=>{
   const bad=(s,r)=>{try{transition(s,r);return false}catch{return true}};
   let s=seed();let r={id:'03',actor:'许知夏',action:'claim',values:{},key:'a',rev:0};s=transition(s,r);
   const missing=bad(s,{...r,key:'b',action:'falseAlarm',rev:1,values:{personnel:'尚未核实',source:'电话',reason:'测试'}});
   s=transition(s,{...r,key:'c',action:'handoff',rev:1,values:{person:'林予安',reason:'换班'}});
   const wrong=bad(s,{...r,key:'d',action:'accept',rev:2,values:{source:'确认'}});
   s=transition(s,{...r,actor:'林予安',key:'e',action:'reject',rev:2,values:{source:'未具备条件'}});
   return [missing,wrong,s.events['03'].owner,!s.events['03'].handoff];
 });assert.deepEqual(guards,[true,true,'许知夏',true]);
 await click('guide');const state=await p.evaluate(()=>JSON.stringify(db.events));await click('done');assert.equal(await p.evaluate(()=>JSON.stringify(db.events)),state);
 await click('立体');await p.locator('canvas').focus();const yaw=await p.evaluate(()=>view.yaw);await p.keyboard.press('ArrowRight');assert.notEqual(await p.evaluate(()=>view.yaw),yaw);
 for(const [w,h] of [[1024,768],[390,844]]){await p.setViewportSize({width:w,height:h});await shot('responsive-'+w);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
 await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await p.locator('nav button').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');

 const k=await b.newPage({viewport:{width:1440,height:810}});await k.goto(pathToFileURL(path.join(__dirname,'index.html')).href);
 const enter=async a=>{await k.locator('[data-action="'+a+'"]').first().focus();await k.keyboard.press('Enter')};
 await enter('claim');await k.waitForFunction(()=>ev().owner);
 for(const [action,values] of [['contact',{source:'对讲',note:'乘客已回应'}],['dispatch',{person:'林予安',source:'电话'}],['receipt',{source:'电话明确回复',actual:'09:40'}],['arrival',{source:'现场反馈',actual:'09:45'}],['verify',{personnel:'人员已安全离开',source:'现场核实'}],['close',{device:'停用待检',handoff:'维保组 WX-106',source:'核验记录'}]]){
   await enter(action);
   for(const [name,value] of Object.entries(values)){const el=k.locator('[name="'+name+'"]');await el.focus();if(await el.evaluate(e=>e.tagName)==='SELECT'){await k.keyboard.press('Home');await k.keyboard.press('ArrowDown');if(value==='人员已安全离开')await k.keyboard.press('ArrowDown');}else await k.keyboard.type(value);}
   await k.locator('form button[type=submit]').focus();await k.keyboard.press('Enter');await k.waitForFunction(()=>!modal.open);
 }
 assert.equal(await k.evaluate(()=>ev().stage),'已归档');await k.close();
 assert.deepEqual(errors,[]);const report={browser:b.version(),dir,passed:['全楼四级','P01–P07入口与长文','交接接受前责任保持','指定接收人守卫与拒绝恢复','误报核实守卫','更正追加不覆盖','历史查询无结果','导览不改变状态','键盘旋转及完整处置闭环','中窄屏无横向溢出','减少动态'],errors};fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
