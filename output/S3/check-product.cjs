const {chromium} = require(process.env.PLAYWRIGHT_PATH || require('node:path').join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.RAPIDELOOP_URL || 'http://127.0.0.1:4173/output/S3/';
const names = ['monitor','devices','logs','analysis','permissions','settings'];
const titles = ['中央客梯区','设备管理','日志管理','数据分析','权限管理','系统设置'];
const evidence = path.join(__dirname,'evidence','product-shell');
(async () => {
  fs.mkdirSync(evidence,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  const page = await browser.newPage({viewport:{width:1440,height:810}});
  const errors=[], shots=[], passed=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button = (name) => page.getByRole('button',{name,exact:true});
  const waitReady = async (route) => {
    if (route === 'monitor') return;
    await page.locator('article[data-page="'+route+'"][data-state="ready"]').waitFor();
  };
  const theme = async mode => {
    await page.goto(base+'#/settings');
    await waitReady('settings');
    await button(mode==='dark'?'深色':'浅色').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),mode);
  };
  try {
    await page.goto(base);
    await page.locator('.scene').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    for (const width of [1440,1280]) {
      const height=width===1440?810:720;
      await page.setViewportSize({width,height});
      for (const mode of ['light','dark']) {
        await theme(mode);
        for (const route of names) {
          await page.goto(base+'#/'+route);
          await page.getByRole('heading',{name:titles[names.indexOf(route)],level:1}).waitFor();
          await waitReady(route);
          await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
          const snapshot=await page.evaluate(()=>{
            const rect=e=>e.getBoundingClientRect();
            const collision=(a,b)=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
            const floating=[...document.querySelectorAll('.map-top,.map-left,.map-bottom,.floor,.pin')];
            const boxes=floating.map(rect);
            const blocked=[...document.querySelectorAll('.pin, .map-top button,nav a')].filter(el=>{
              const r=rect(el); return !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }).map(el=>el.outerHTML.slice(0,60));
            return {overflow:document.documentElement.scrollWidth>innerWidth,
              collisions:boxes.some((a,i)=>boxes.slice(i+1).some(b=>collision(a,b))),blocked,
              unnamed:[...document.querySelectorAll('button')].some(b=>!(b.textContent.trim()||b.getAttribute('aria-label'))),
              images:[...document.images].every(i=>i.naturalWidth>0)};
          });
          assert.deepEqual(snapshot,{overflow:false,collisions:false,blocked:[],unnamed:false,images:true},route+' '+width+' '+mode);
          if (width===1280 && mode==='light') {
            const targets=page.locator('#app :is(button,a[href],input,select,textarea,[tabindex="0"]):visible');
            const total=await targets.count();
            await targets.first().focus();
            for (let index=0;index<total;index++) {
              assert.ok(await targets.nth(index).evaluate(el=>el===document.activeElement),route+' Tab '+index);
              await page.keyboard.press('Tab');
            }
            await page.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0);});
          }
          const filename=width+'x'+height+'-'+mode+'-'+route+'.png';
          await page.screenshot({path:path.join(evidence,filename)});
          shots.push(filename);
        }
      }
    }
    passed.push('六页 × 两尺寸 × 两主题，图层与图标加载、地图控件碰撞和命中、控件名称、页面宽度；1280×720 浅色逐控件 Tab');
    await page.goto(base+'#/monitor');
    await page.locator('.scene').waitFor();
    const menu=button('导航菜单');
    await page.locator('h1').focus();
    await menu.focus(); await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.ok(await menu.evaluate(b=>b===document.activeElement));
    await page.locator('.alarm[data-id="EL-1207"]').click();
    await page.locator('#note').fill('等待现场核实');
    await menu.focus(); await page.keyboard.press('Enter');
    await page.keyboard.press('Tab'); // close -> monitor
    await page.keyboard.press('Tab'); // monitor -> devices
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),'#/devices');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/#/devices');
    await page.getByRole('heading',{name:'设备列表'}).waitFor();
    await waitReady('devices');
    assert.equal(await page.locator('tbody tr').count(),8);
    await button('第 2 页 ›').click();
    await waitReady('devices');
    assert.match(await page.locator('tbody').innerText(),/EL-1216/);
    await page.getByRole('link',{name:'返回室内监控'}).click();
    assert.equal(await page.locator('#note').inputValue(),'等待现场核实');
    assert.equal(await page.locator('.floor [aria-pressed=true]').innerText(),'2F');
    assert.match(await page.locator('.detail').innerText(),/Ⅱ级.*在线/);
    assert.equal(await page.locator('.pin[aria-pressed=true]').getAttribute('data-id'),'EL-1207');
    passed.push('键盘打开导航、Escape 取消并还焦、Tab/Enter 进入设备；分页；返回恢复楼层、设备及输入');
    for (const route of names.slice(1)) {
      await menu.click();
      await page.locator('dialog a[href="#/'+route+'"]').click();
      await page.getByRole('heading',{name:titles[names.indexOf(route)],level:1}).waitFor();
      await waitReady(route);
      await page.getByRole('link',{name:'返回室内监控'}).click();
      assert.equal(await page.locator('#note').inputValue(),'等待现场核实');
    }
    passed.push('从地图菜单进入全部五条后台路由，每次返回保留 2F 设备备注');
    await page.goto(base+'#/devices');
    await waitReady('devices');
    await page.setViewportSize({width:960,height:720});
    const independentScroll=await page.locator('.scroller').evaluate(el=>{
      el.scrollLeft=120;
      return el.scrollLeft>0 && document.documentElement.scrollWidth===innerWidth;
    });
    assert.ok(independentScroll);
    await page.setViewportSize({width:1280,height:720});
    passed.push('设备表在受限宽度内独立横向滚动');
    await page.goto(base+'#/permissions');
    await button('验证发布守卫').click();
    await page.locator('#panel').getByText(/无权发布地图/).waitFor();
    assert.match(await page.locator('dialog').innerText(),/当前身份（值班调度）无权发布地图/);
    assert.match(await page.locator('dialog').innerText(),/数据/);
    await page.keyboard.press('Escape');
    await page.goto(base+'#/logs');
    await waitReady('logs');
    await button('仅交接').click();
    await waitReady('logs');
    assert.match(await page.locator('tbody').innerText(),/WX-104/);
    await page.goto(base+'#/analysis');
    await waitReady('analysis');
    await button('无数据范围').click();
    await waitReady('analysis');
    await button('返回本周').click();
    await waitReady('analysis');
    assert.equal(await page.locator('.column').count(),7);
    passed.push('权限不足有反馈、筛选交接、统计空态返回');
    await page.route('**/RapideLoop-contract.json',r=>r.fulfill({status:503,body:'unavailable'}));
    await page.reload();
    await button('重新加载').waitFor();
    await page.unroute('**/RapideLoop-contract.json');
    await button('重新加载').click();
    await page.locator('.bars').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    passed.push('契约读取失败、重试恢复、刷新保留主题');
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(evidence,'report.json'),JSON.stringify({browser:browser.version(),passed,shots,errors},null,2));
    console.log(JSON.stringify({passed,screenshots:shots.length,errors}));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
