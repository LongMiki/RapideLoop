const {chromium}=require(process.env.PLAYWRIGHT_PATH || require('node:path').join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createMapServer}=require('./product/map-server.cjs');
const contract=require('../rapide-handoff/RapideLoop-contract.json');
const normalPng=fs.readFileSync(path.join(__dirname,'product/samples/12-3F-normal.png'));
const evidence=path.join(__dirname,'evidence','governance-'+new Date().toISOString().replace(/[:.]/g,'-'));
const report={browser:'',api:[],passed:[],shots:[],errors:[]};

function devicesFor(floorId) {
  return contract.fixtures.devices.filter(device=>String(device.building)==='12' && device.floor===floorId).map(device=>device.id);
}

async function startServer(stateFile) {
  const server=createMapServer({stateFile});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,base:'http://127.0.0.1:'+server.address().port};
}

async function closeServer(server) {
  if (server) await new Promise(resolve=>server.close(resolve));
}

(async()=>{
  let server1=null, server2=null, browser=null, base1='', base2='', tempDir=null;
  try {
    fs.mkdirSync(evidence,{recursive:true});
    tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rapideloop-governance-'));
    const stateFile=path.join(tempDir,'governance.json');

    const callFor=async(base,apiPath,{method='GET',role='duty',body,raw,headers={}}={})=>{
      const finalHeaders={...headers,'X-Demo-Role':role};
      let payload;
      if(raw!==undefined) payload=raw;
      else if(body!==undefined){ finalHeaders['Content-Type']='application/json'; payload=JSON.stringify(body); }
      const response=await fetch(base+'/api'+apiPath,{method,headers:finalHeaders,body:payload});
      let data=null;
      try{data=await response.json();}catch{}
      return {status:response.status,data};
    };
    const uploadFile=async(base,floorId,role,key,fileName='12-3F-normal.png',bytes=normalPng,mime='image/png')=>
      callFor(base,'/maps/12/'+floorId+'/imports',{method:'POST',role,raw:bytes,headers:{'Content-Type':mime,'X-File-Name':encodeURIComponent(fileName),'Idempotency-Key':key}});
    const analyzeImport=async(base,importId,role='duty')=>
      callFor(base,'/maps/imports/'+importId+'/analyze',{method:'POST',role});
    const mapDoors=(analysis,floorId)=>analysis.points.map((point,index)=>({...point,deviceId:devicesFor(floorId)[index]}));
    const saveDraft=async(base,floorId,{baseVersion=0,importId,imageVersion,coordinateSystem,shapes,doors,role='duty'})=>
      callFor(base,'/maps/12/'+floorId+'/draft',{method:'PUT',role,body:{baseVersion,importId,imageVersion,coordinateSystem,shapes,doors}});
    const coreState=async base=>{
      const registry=await callFor(base,'/maps/registry',{role:'map-admin'});
      const settings=await callFor(base,'/settings',{role:'map-admin'});
      return {
        buildings:registry.data.buildings.map(building=>({
          id:building.id,
          floors:building.floors.map(floor=>({id:floor.id,publishedVersion:floor.publishedVersion,published:floor.published,draft:floor.draft}))
        })),
        config:settings.data.config,
        audit:settings.data.audit
      };
    };
    const prepareDraft=async(base,floorId,keyPrefix)=>{
      const upload=await uploadFile(base,floorId,'duty',keyPrefix+'-upload');
      assert.equal(upload.status,201);
      const analysis=await analyzeImport(base,upload.data.importId);
      assert.equal(analysis.status,200);
      const saved=await saveDraft(base,floorId,{
        importId:upload.data.importId,
        imageVersion:upload.data.imageVersion,
        coordinateSystem:analysis.data.analysis.coordinateSystem,
        shapes:analysis.data.analysis.shapes,
        doors:mapDoors(analysis.data.analysis,floorId)
      });
      assert.equal(saved.status,200);
      return {upload:upload.data,analysis:analysis.data,saved:saved.data};
    };

    ({server:server1,base:base1}=await startServer(stateFile));
    const baseline=await callFor(base1,'/settings',{role:'viewer'});
    assert.equal(baseline.status,200);
    assert.deepEqual(baseline.data.config,{defaultFloor:'1F',soundEnabled:true,reduceMotion:false,autoArchiveHours:24});
    assert.deepEqual(baseline.data.audit,[]);
    assert.equal(baseline.data.drill.active,false);
    report.api.push('重启前基线：配置为默认值，审计为空，演练未开始，只读访客可读取配置');

    let before=await coreState(base1);
    const viewerSave=await callFor(base1,'/settings',{method:'PUT',role:'viewer',body:{values:{defaultFloor:'2F'}}});
    assert.equal(viewerSave.status,403);
    assert.equal(viewerSave.data.error.code,'FORBIDDEN');
    assert.equal(viewerSave.data.error.details.currentRole,'viewer');
    assert.equal(viewerSave.data.error.details.changed,false);
    assert.deepEqual(await coreState(base1),before);
    const viewerDrill=await callFor(base1,'/drill/start',{method:'POST',role:'viewer',body:{}});
    assert.equal(viewerDrill.status,403);
    report.api.push('只读访客无法保存配置或启动演练，403 明确返回身份与 changed:false，数据保持不变');

    const dutyValues={defaultFloor:'2F',soundEnabled:false,reduceMotion:true,autoArchiveHours:48};
    const dutySaveKey='settings-duty-save';
    const dutySave=await callFor(base1,'/settings',{method:'PUT',role:'duty',body:{values:dutyValues},headers:{'Idempotency-Key':dutySaveKey}});
    assert.equal(dutySave.status,200);
    assert.equal(dutySave.data.changed,true);
    const dutyAudit=dutySave.data.auditEntry;
    assert.equal(dutyAudit.actorName,'许知夏');
    assert.equal(dutyAudit.actorRole,'duty');
    assert.equal(dutyAudit.parkName,'云栖园区');
    assert.equal(dutyAudit.parkId,'yunqi');
    assert.deepEqual(dutyAudit.before,{defaultFloor:'1F',soundEnabled:true,reduceMotion:false,autoArchiveHours:24});
    assert.deepEqual(dutyAudit.after,dutyValues);
    assert.deepEqual(dutyAudit.changedKeys,['defaultFloor','soundEnabled','reduceMotion','autoArchiveHours']);
    assert.ok(Number.isFinite(Date.parse(dutyAudit.at)));
    const auditCountAfterDuty=dutySave.data.audit.length;
    assert.equal(auditCountAfterDuty,1);
    const dutyReplay=await callFor(base1,'/settings',{method:'PUT',role:'duty',body:{values:dutyValues},headers:{'Idempotency-Key':dutySaveKey}});
    assert.equal(dutyReplay.status,200);
    assert.equal(dutyReplay.data.replayed,true);
    assert.equal(dutyReplay.data.audit.length,auditCountAfterDuty);
    const dutyConflict=await callFor(base1,'/settings',{method:'PUT',role:'duty',body:{values:{...dutyValues,defaultFloor:'4F'}},headers:{'Idempotency-Key':dutySaveKey}});
    assert.equal(dutyConflict.status,409);
    assert.equal(dutyConflict.data.error.code,'IDEMPOTENCY_CONFLICT');
    const invalidSave=await callFor(base1,'/settings',{method:'PUT',role:'duty',body:{values:{defaultFloor:'9F'}}});
    assert.equal(invalidSave.status,422);
    assert.equal(invalidSave.data.error.code,'INVALID_SETTINGS');
    report.api.push('保存配置记录操作人、园区、前后值与时间；相同幂等键重放不重复记录，非法值不写入');

    const adminValues={defaultFloor:'3F',soundEnabled:true,reduceMotion:false,autoArchiveHours:24};
    const adminSave=await callFor(base1,'/settings',{method:'PUT',role:'map-admin',body:{values:adminValues},headers:{'Idempotency-Key':'settings-admin-save'}});
    assert.equal(adminSave.status,200);
    assert.equal(adminSave.data.auditEntry.actorName,'周屿');
    assert.equal(adminSave.data.auditEntry.actorRole,'map-admin');
    assert.equal(adminSave.data.audit.length,2);
    report.api.push('地图管理员保存同样写入审计，操作人按服务端角色映射记录');

    const drillBefore=await coreState(base1);
    const drillStart=await callFor(base1,'/drill/start',{method:'POST',role:'duty',body:{}});
    assert.equal(drillStart.status,200);
    assert.equal(drillStart.data.drill.active,true);
    const afterDrill=await callFor(base1,'/settings',{role:'duty'});
    assert.equal(afterDrill.data.drill.active,true);
    assert.deepEqual(await coreState(base1),drillBefore);
    const drillStop=await callFor(base1,'/drill/stop',{method:'POST',role:'duty',body:{}});
    assert.equal(drillStop.status,200);
    assert.equal(drillStop.data.drill.active,false);
    assert.deepEqual(await coreState(base1),drillBefore);
    report.api.push('告警演练独立于配置、审计与图档，开始/结束不改变三者');

    const guardDraft=await prepareDraft(base1,'4F','guard');
    const viewerRegistry=await callFor(base1,'/maps/registry',{role:'viewer'});
    const dutyRegistry=await callFor(base1,'/maps/registry',{role:'duty'});
    assert.equal(viewerRegistry.status,200);
    assert.equal(viewerRegistry.data.buildings[0].floors.find(floor=>floor.id==='4F').draft,null);
    assert.ok(dutyRegistry.data.buildings[0].floors.find(floor=>floor.id==='4F').draft);
    report.api.push('只读访客的图档可见范围不含草稿，值班与管理员可见草稿');

    const guardBefore=await coreState(base1);
    const viewerUpload=await uploadFile(base1,'4F','viewer','viewer-upload','12-3F-normal.png');
    assert.equal(viewerUpload.status,403);
    assert.equal(viewerUpload.data.error.code,'FORBIDDEN');
    assert.equal(viewerUpload.data.error.details.requiredRoles.includes('值班调度'),true);
    const viewerAnalyze=await analyzeImport(base1,guardDraft.upload.importId,'viewer');
    assert.equal(viewerAnalyze.status,403);
    const viewerDraft=await saveDraft(base1,'4F',{
      importId:guardDraft.upload.importId,imageVersion:guardDraft.upload.imageVersion,
      coordinateSystem:guardDraft.analysis.analysis.coordinateSystem,shapes:guardDraft.analysis.analysis.shapes,
      doors:mapDoors(guardDraft.analysis.analysis,'4F'),role:'viewer'
    });
    assert.equal(viewerDraft.status,403);
    const viewerSubmit=await callFor(base1,'/maps/12/4F/draft/submit',{method:'POST',role:'viewer',body:{}});
    assert.equal(viewerSubmit.status,403);
    const viewerApprove=await callFor(base1,'/maps/12/4F/draft/approve',{method:'POST',role:'viewer',body:{}});
    assert.equal(viewerApprove.status,403);
    const dutyApprove=await callFor(base1,'/maps/12/4F/draft/approve',{method:'POST',role:'duty',body:{}});
    assert.equal(dutyApprove.status,403);
    const dutySubmit=await callFor(base1,'/maps/12/4F/draft/submit',{method:'POST',role:'duty',body:{}});
    assert.equal(dutySubmit.status,200);
    const approved=await callFor(base1,'/maps/12/4F/draft/approve',{method:'POST',role:'map-admin',body:{}});
    assert.equal(approved.status,200);
    const publishBefore=await coreState(base1);
    const viewerPublish=await callFor(base1,'/maps/12/4F/publish',{method:'POST',role:'viewer',body:{baseVersion:0},headers:{'Idempotency-Key':'viewer-publish'}});
    assert.equal(viewerPublish.status,403);
    const dutyPublish=await callFor(base1,'/maps/12/4F/publish',{method:'POST',role:'duty',body:{baseVersion:0},headers:{'Idempotency-Key':'duty-publish'}});
    assert.equal(dutyPublish.status,403);
    assert.equal(dutyPublish.data.error.code,'FORBIDDEN');
    assert.deepEqual(dutyPublish.data.error.details.requiredRoles,['地图管理员']);
    assert.equal(dutyPublish.data.error.details.changed,false);
    assert.equal(dutyPublish.data.error.details.preserved,true);
    assert.deepEqual(await coreState(base1),publishBefore);
    const dutyCheck=await callFor(base1,'/maps/12/4F/publish/check',{method:'POST',role:'duty',body:{}});
    assert.equal(dutyCheck.status,403);
    const viewerCheck=await callFor(base1,'/maps/12/4F/publish/check',{method:'POST',role:'viewer',body:{}});
    assert.equal(viewerCheck.status,403);
    assert.equal(viewerCheck.data.error.code,'FORBIDDEN');
    const adminCheck=await callFor(base1,'/maps/12/4F/publish/check',{method:'POST',role:'map-admin',body:{}});
    assert.equal(adminCheck.status,200);
    assert.equal(adminCheck.data.allowed,true);
    assert.equal(adminCheck.data.changed,false);
    assert.deepEqual(await coreState(base1),publishBefore);
    report.api.push('值班/访客的上传、分析、草稿、提交、审批和发布均被服务端拒绝；已审批草稿与发布版本不变');

    const persistedConfig=adminValues;
    const persistedAuditCount=2;
    const beforeRestart=await callFor(base1,'/settings',{role:'duty'});
    assert.equal(beforeRestart.data.config.defaultFloor,'3F');
    assert.equal(beforeRestart.data.audit.length,persistedAuditCount);
    await closeServer(server1);
    server1=null;
    ({server:server2,base:base2}=await startServer(stateFile));
    const afterRestart=await callFor(base2,'/settings',{role:'viewer'});
    assert.deepEqual(afterRestart.data.config,persistedConfig);
    assert.equal(afterRestart.data.audit.length,persistedAuditCount);
    assert.equal(afterRestart.data.drill.active,false);
    const restartRegistry=await callFor(base2,'/maps/registry',{role:'map-admin'});
    assert.deepEqual(restartRegistry.data.buildings[0].floors.map(floor=>floor.publishedVersion),[1,1,0,0]);
    const restoredGuardDraft=restartRegistry.data.buildings[0].floors.find(floor=>floor.id==='4F').draft;
    assert.ok(restoredGuardDraft);
    assert.equal(restoredGuardDraft.approvalStatus,'approved');
    const restoredImage=await fetch(base2+'/api/maps/imports/'+guardDraft.upload.importId+'/image',{headers:{'X-Demo-Role':'map-admin'}});
    assert.equal(restoredImage.status,200);
    assert.equal(restoredImage.headers.get('content-type'),'image/png');
    assert.ok(Buffer.from(await restoredImage.arrayBuffer()).length>0);
    const replayAfterRestart=await uploadFile(base2,'4F','duty','guard-upload');
    assert.equal(replayAfterRestart.status,201);
    assert.equal(replayAfterRestart.data.replayed,true);
    assert.equal(replayAfterRestart.data.importId,guardDraft.upload.importId);
    report.api.push('重启后配置与审计保留；已审批草稿、导入记录、发布版本与幂等重放恢复；演练状态不持久化');

    const restartUpload=await uploadFile(base2,'3F','duty','restart-demo-upload');
    assert.equal(restartUpload.status,201);
    const restartAnalyze=await analyzeImport(base2,restartUpload.data.importId);
    assert.equal(restartAnalyze.status,200);
    const restartDraft=await saveDraft(base2,'3F',{
      importId:restartUpload.data.importId,imageVersion:restartUpload.data.imageVersion,
      coordinateSystem:restartAnalyze.data.analysis.coordinateSystem,shapes:restartAnalyze.data.analysis.shapes,
      doors:mapDoors(restartAnalyze.data.analysis,'3F')
    });
    assert.equal(restartDraft.status,200);
    const restartSubmit=await callFor(base2,'/maps/12/3F/draft/submit',{method:'POST',role:'duty',body:{}});
    assert.equal(restartSubmit.status,200);
    const restartApprove=await callFor(base2,'/maps/12/3F/draft/approve',{method:'POST',role:'map-admin',body:{}});
    assert.equal(restartApprove.status,200);
    const restartPublish=await callFor(base2,'/maps/12/3F/publish',{method:'POST',role:'map-admin',body:{baseVersion:0},headers:{'Idempotency-Key':'restart-demo-publish'}});
    assert.equal(restartPublish.status,200);
    assert.equal(restartPublish.data.publishedVersion,1);
    const restartExport=await callFor(base2,'/maps/12/3F/export');
    assert.equal(restartExport.status,200);
    assert.equal(restartExport.data.version,1);
    assert.equal(restartExport.data.navigation.etaMinutes,null);
    report.api.push('重启后重新走通上传、分析、草稿、提交、审批、发布与导出，3F 发布 v1');

    browser=await chromium.launch({executablePath:process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
    report.browser=browser.version();
    const context=await browser.newContext({viewport:{width:1440,height:810}});
    const page=await context.newPage();
    page.setDefaultTimeout(30000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const shot=async name=>{await page.screenshot({path:path.join(evidence,name+'.png')});report.shots.push(name+'.png');};
    const waitPanelText=text=>page.locator('#panel').getByText(text).waitFor();
    const roleButton=name=>page.getByRole('button',{name,exact:true});
    const switchRole=async name=>{await roleButton(name).click();await page.waitForTimeout(150);};
    const go=async hash=>{await page.goto(base2+'/output/S3/#/'+hash);};

    await go('permissions');
    await page.getByRole('heading',{name:'权限管理',level:1}).waitFor();
    assert.match(await page.locator('.role-current').innerText(),/许知夏 · 值班调度/);
    assert.equal(await page.locator('.role-scope').count(),3);
    assert.equal(await page.locator('.role-switch-card .switch button').count(),3);
    await shot('permissions-duty');
    await roleButton('验证发布守卫').click();
    await waitPanelText(/无权发布地图/);
    assert.match(await page.locator('#panel').innerText(),/当前身份（值班调度）无权发布地图/);
    assert.match(await page.locator('#panel').innerText(),/没有改变地图、草稿或发布数据/);
    await shot('publish-guard-denied');
    await page.keyboard.press('Escape');

    await switchRole('只读访客');
    assert.match(await page.locator('.role-current').innerText(),/林可 · 只读访客/);
    assert.match(await page.locator('.who').innerText(),/林可/);
    await shot('permissions-viewer');
    await roleButton('验证发布守卫').click();
    await waitPanelText(/无权发布地图/);
    assert.match(await page.locator('#panel').innerText(),/只读访客/);
    await page.keyboard.press('Escape');
    await go('settings');
    await page.getByRole('heading',{name:'系统设置',level:1}).waitFor();
    assert.equal(await page.locator('[data-act="settings-save"]').count(),0);
    assert.equal(await page.locator('[data-setting]').evaluateAll(items=>items.every(item=>item.disabled)),true);
    await shot('settings-viewer-readonly');

    await go('permissions');
    await page.getByRole('heading',{name:'权限管理',level:1}).waitFor();
    await switchRole('地图管理员');
    assert.match(await page.locator('.role-current').innerText(),/周屿 · 地图管理员/);
    await shot('permissions-admin');
    await roleButton('验证发布守卫').click();
    await waitPanelText(/具备发布权限/);
    assert.match(await page.locator('#panel').innerText(),/没有执行发布，也没有改变任何数据/);
    await shot('publish-guard-allowed');
    await page.keyboard.press('Escape');
    report.passed.push('权限页支持三种演示身份与可见范围；发布守卫按角色返回可解释结果');

    await go('settings');
    await page.reload();
    await page.getByRole('heading',{name:'系统设置',level:1}).waitFor();
    const settingsBefore=(await callFor(base2,'/settings',{role:'duty'})).data;
    assert.equal(await page.locator('[data-setting="defaultFloor"]').inputValue(),settingsBefore.config.defaultFloor);
    assert.equal(await page.locator('.config-audit-item').count(),settingsBefore.audit.length);
    const auditCountBefore=settingsBefore.audit.length;
    await shot('settings-audit');
    const cancelFloor=settingsBefore.config.defaultFloor==='2F'?'1F':'2F';
    await page.locator('[data-setting="defaultFloor"]').selectOption(cancelFloor);
    await page.getByRole('button',{name:'取消',exact:true}).click();
    await page.getByText('已取消未保存的修改，已生效配置保持不变。').waitFor();
    assert.equal(await page.locator('[data-setting="defaultFloor"]').inputValue(),settingsBefore.config.defaultFloor);
    assert.equal((await callFor(base2,'/settings',{role:'duty'})).data.audit.length,auditCountBefore);
    report.passed.push('取消编辑不写入配置审计，已生效值恢复');

    const target={
      defaultFloor:settingsBefore.config.defaultFloor==='4F'?'2F':'4F',
      soundEnabled:!settingsBefore.config.soundEnabled,
      reduceMotion:!settingsBefore.config.reduceMotion,
      autoArchiveHours:settingsBefore.config.autoArchiveHours===12?36:12
    };
    let failSave=true;
    await page.route('**/api/settings',async route=>{
      if(route.request().method()==='PUT'&&failSave){failSave=false;await route.abort();}
      else await route.continue();
    });
    await page.locator('[data-setting="defaultFloor"]').selectOption(target.defaultFloor);
    await page.locator('[data-setting="soundEnabled"]').setChecked(target.soundEnabled);
    await page.locator('[data-setting="reduceMotion"]').setChecked(target.reduceMotion);
    await page.locator('[data-setting="autoArchiveHours"]').fill(String(target.autoArchiveHours));
    await page.getByRole('button',{name:'保存配置'}).click();
    await page.locator('[data-settings-error]').waitFor();
    assert.equal(await page.locator('[data-setting="defaultFloor"]').inputValue(),target.defaultFloor);
    assert.equal(await page.locator('[data-setting="soundEnabled"]').isChecked(),target.soundEnabled);
    assert.equal(await page.locator('[data-setting="autoArchiveHours"]').inputValue(),String(target.autoArchiveHours));
    const afterFailure=(await callFor(base2,'/settings',{role:'duty'})).data;
    assert.deepEqual(afterFailure.config,settingsBefore.config);
    assert.equal(afterFailure.audit.length,auditCountBefore);
    await shot('settings-save-failure');
    await page.unroute('**/api/settings');
    await page.getByRole('button',{name:'重试保存'}).click();
    await page.getByText('配置已保存，变更记录已写入。').waitFor({timeout:15000});
    const afterSave=(await callFor(base2,'/settings',{role:'duty'})).data;
    assert.deepEqual(afterSave.config,target);
    assert.equal(afterSave.audit.length,auditCountBefore+1);
    const lastAudit=afterSave.audit[0];
    assert.equal(lastAudit.actorName,'许知夏');
    assert.equal(lastAudit.parkName,'云栖园区');
    assert.deepEqual(lastAudit.before,settingsBefore.config);
    assert.deepEqual(lastAudit.after,target);
    assert.ok(lastAudit.at);
    assert.match(await page.locator('.config-audit-card').innerText(),/许知夏 · 值班调度/);
    assert.match(await page.locator('.config-audit-card').innerText(),/云栖园区/);
    await shot('settings-audit-saved');
    report.passed.push('保存失败保留表单与生效配置，重试成功后才写入，审计记录操作人、园区、前后值与时间');

    const beforeDrill=await coreState(base2);
    await page.getByRole('button',{name:'四级告警演练'}).click();
    await page.locator('#panel').getByText('四级告警演练').first().waitFor();
    await page.locator('#panel').getByRole('button',{name:'开始演练'}).click();
    await page.locator('#panel').getByText(/演练中（开始于/).waitFor();
    const duringDrill=(await callFor(base2,'/settings',{role:'duty'})).data;
    assert.equal(duringDrill.drill.active,true);
    assert.deepEqual(await coreState(base2),beforeDrill);
    await shot('drill-active');
    await page.locator('#panel').getByRole('button',{name:'结束演练'}).click();
    await page.waitForFunction(()=>document.querySelector('#panel')?.innerText.includes('当前状态：未开始'));
    assert.equal((await callFor(base2,'/settings',{role:'duty'})).data.drill.active,false);
    assert.deepEqual(await coreState(base2),beforeDrill);
    await page.keyboard.press('Escape');
    report.passed.push('告警演练在服务端独立保存，开始/结束不写入配置、审计或图档');

    await go('permissions');
    await page.getByRole('heading',{name:'权限管理',level:1}).waitFor();
    await switchRole('只读访客');
    await go('monitor');
    await page.locator('.scene').waitFor();
    await page.getByRole('button',{name:'导入楼宇地图'}).click();
    await page.getByText('选择楼宇与楼层').waitFor();
    await page.locator('#import-floor').selectOption('3F');
    await page.getByRole('button',{name:'查看已发布'}).waitFor();
    assert.equal(await page.getByRole('button',{name:/下一步：选择图档|新建导入|继续已有草稿/}).count(),0);
    assert.match(await page.locator('.import-card').filter({hasText:'只读访客'}).first().innerText(),/不能上传、保存草稿、审批、发布或启动演练/);
    await shot('viewer-map-readonly');
    await page.keyboard.press('Escape');
    report.passed.push('只读访客在楼宇地图入口只能查看已发布内容，不能开始或继续编辑');

    assert.deepEqual(errors,[]);
    report.errors=errors;
    report.passed.push('权限、配置、审计与演练的浏览器断言期间未捕获页面异常');
    console.log(JSON.stringify({api:report.api,passed:report.passed,screenshots:report.shots.length,errors},null,2));
  } catch (error) {
    report.errors.push(error.stack||String(error));
    throw error;
  } finally {
    if(browser) await browser.close();
    if(server1) await closeServer(server1);
    if(server2) await closeServer(server2);
    if(tempDir) fs.rmSync(tempDir,{recursive:true,force:true});
    fs.mkdirSync(evidence,{recursive:true});
    fs.writeFileSync(path.join(evidence,'report.json'),JSON.stringify(report,null,2));
  }
})().catch(error=>{console.error(error);process.exitCode=1});
