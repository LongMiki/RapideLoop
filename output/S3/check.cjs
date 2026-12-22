const {chromium}=require('C:/Users/七海千秋/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const dir=path.join(__dirname,'evidence',new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:810}}),errors=[],passed=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const action=async s=>(await p.locator('#modal[open]').count()?p.locator('#modal'):p).locator('button[data-action="'+s+'"]:visible').first().click();
 const snap=s=>p.screenshot({path:path.join(dir,s+'.png')});
 const event=()=>p.evaluate(()=>structuredClone(ev()));
 const stage=async s=>{await p.waitForFunction(s=>ev().stage===s,s);assert.equal((await event()).stage,s)};
 const field=(k,v)=>p.locator('[name="'+k+'"]').fill(v);
 const submit=()=>p.locator('form button[type=submit]').click();
 const fill=async(a,v)=>{await action(a);for(const [k,s] of Object.entries(v))await field(k,s)};
 const cmd=async(a,v,s)=>{await fill(a,v);await submit();await stage(s)};
 await p.goto(pathToFileURL(path.join(__dirname,'index.html')).href);await snap('01-overview');await stage('待认领');
 await action('立体');let c=p.locator('canvas');let yaw=await p.evaluate(()=>view.yaw);await p.mouse.move(460,240);await p.mouse.down();await p.mouse.move(522,250,{steps:6});await p.mouse.up();assert.notEqual(await p.evaluate(()=>view.yaw),yaw);
 await p.locator('.index [data-device="07"]').click();assert.deepEqual(await p.evaluate(()=>[view.id,view.floor,view.isolate]),['07',2,true]);await p.selectOption('#floor','1');assert.equal(await p.evaluate(()=>view.id),'07');await action('locate');assert.equal(await p.evaluate(()=>view.floor),2);
 await p.locator('.index [data-device="03"]').click();let pickPoint=await p.evaluate(()=>points['03'].slice(0,2));await p.evaluate(()=>{view.id='01';render()});await p.mouse.click(...pickPoint);assert.equal(await p.evaluate(()=>view.id),'03');await snap('02-3d');passed.push('旋转后按像素拾取、索引隔离定位、跨层保持ID');await action('平面');
 await action('立体');
 const occlusion=await p.evaluate(()=>{
  view.yaw=.1;view.pitch=1.4;view.isolate=false;view.id='01';render();
  const [x,y]=points['03'];return {x,y,hit:pick.getContext('2d').getImageData(x,y,1,1).data[0]};
 });
 assert.equal(occlusion.hit,0);await p.mouse.click(occlusion.x,occlusion.y);assert.equal(await p.evaluate(()=>view.id),'01');
 await p.locator('.index [data-device="03"]').click();assert.equal(await p.evaluate(()=>view.isolate),true);
 assert.equal(await p.evaluate(()=>pick.getContext('2d').getImageData(...points['03'].slice(0,2),1,1).data[0]),1);
 await snap('02b-isolated');await action('平面');passed.push('前景遮挡面阻止穿透点击；隔离楼层后同一设备可拾取');
 await action('mapfiles');await p.locator('#mapfile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});await p.getByText(/保留原地图/).waitFor();await action('done');
 await action('claim');await stage('协调中');await fill('contact',{source:'轿厢对讲',note:'已核实乘客情况'});await action('leave');await action('draft');await p.locator('.index [data-device="01"]').click();assert.equal(await p.evaluate(()=>db.drafts[draftKey('01','contact')]),undefined);await p.locator('.index [data-device="03"]').click();await p.reload();await action('contact');assert.equal(await p.locator('[name=note]').inputValue(),'已核实乘客情况');await field('note','临时改动');await action('leave');await action('discard');await action('contact');assert.equal(await p.locator('[name=note]').inputValue(),'已核实乘客情况');await submit();await p.waitForFunction(()=>ev().logs.length===2);passed.push('草稿刷新恢复、离开保护、放弃本次不删除旧稿');
 await cmd('dispatch',{person:'林予安',source:'电话联系，待反馈'},'待接单');await cmd('receipt',{source:'林予安通过电话明确接单',actual:'09:39'},'已接单');await snap('03-processing');
 const bad=await p.evaluate(()=>{try{transition(db,{id:'03',key:'illegal',action:'close',rev:ev().rev,values:{}});return false}catch{return true}});assert.ok(bad);
 await action('settings');await action('mock-unknownAbsent');await fill('arrival',{source:'林予安已到十二号楼五单元，正在核对中央客梯编号',actual:'09:42'});await submit();await p.getByRole('heading',{name:'仍未知'}).waitFor();assert.equal((await event()).stage,'已接单');assert.equal(await p.locator('#modal').evaluate(el=>el.matches(':modal')),false);await snap('04-unknown');await action('check');await p.getByRole('heading',{name:'仍未知'}).waitFor();await action('restore');await p.getByRole('heading',{name:'确认未写入'}).waitFor();await snap('04b-confirmed-absent');await action('retry');await stage('已到场');assert.equal((await event()).logs.filter(l=>l.action==='arrival').length,1);passed.push('仍未知禁止重试，确认未写入后原请求重试仅写一次');
 await action('verify');await p.selectOption('[name=personnel]','尚未核实');await field('source','林予安');await submit();assert.match(await p.locator('#message').innerText(),/待核实/);await stage('已到场');await p.selectOption('[name=personnel]','人员已安全离开');await submit();await stage('待核验');
 await action('close');await p.selectOption('[name=device]','停用待检');await field('source','林予安');await submit();assert.equal(await p.locator('[name=handoff]').evaluate(el=>el.validity.valueMissing),true);await stage('待核验');await action('leave');await action('discard');passed.push('缺接管人时归档表单拒绝提交');await action('settings');await action('mock-unknown');await action('close');await p.selectOption('[name=device]','停用待检');await field('handoff','维保 A 组，检查单 WX-104');await field('source','现场反馈人林予安');await submit();await p.getByRole('heading',{name:'仍未知'}).waitFor();await p.reload();await action('check');await p.getByRole('heading',{name:'已写入'}).waitFor();await snap('04c-confirmed-written');await action('done');await stage('已归档');assert.equal((await event()).result.device,'停用待检');assert.equal((await event()).logs.filter(l=>l.action==='close').length,1);await snap('05-result');await action('history');await action('archive-03');assert.match(await p.locator('#modal').innerText(),/WX-104/);await action('done');passed.push('归档回执丢失、刷新核对已写入、历史可查，设备保持停用');
 await p.locator('.index [data-device="01"]').click();await action('settings');await action('offline');await action('claim');await p.getByRole('heading',{name:'无法认领'}).waitFor();await action('done');await stage('待认领');await action('settings');await action('restore');await action('claim');await stage('协调中');
 await action('settings');await action('mock-fail');await fill('contact',{source:'电话',note:'测试失败保留输入'});await submit();await p.getByRole('heading',{name:'确认未写入'}).waitFor();await action('editAgain');assert.equal(await p.locator('[name=note]').inputValue(),'测试失败保留输入');await p.setViewportSize({width:390,height:844});await snap('06-narrow-recovery');await submit();await p.waitForFunction(()=>ev().logs.length===2);passed.push('存储不可用拒绝业务写入，失败返回编辑保留输入，恢复可提交');
 await p.setViewportSize({width:1024,height:768});await p.locator('nav [data-action=devices]').click();await p.locator('#modal [data-device="03"]').click();await snap('07-medium');await action('devices');await p.locator('#modal [data-device="07"]').click();await action('settings');await action('slow');await action('claim');await p.getByText('正在提交…').waitFor();await stage('协调中');const duplicated=await p.evaluate(()=>{let receipt=Object.values(db.receipts).find(r=>r.request.id==='07');return transition(db,receipt.request).events['07'].logs.length});assert.equal(duplicated,1);passed.push('可控加载与相同请求重复提交保持一条日志');assert.deepEqual(errors,[]);const report={browser:browser.version(),passed,errors,dir};fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});




