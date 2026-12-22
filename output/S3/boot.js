// File launches retain the original offline demo and its storage origin.
(async function boot() {
  const legacy = location.protocol === 'file:' || new URLSearchParams(location.search).has('legacy');
  const shared = '../stage-4/dist/';
  const styles = legacy ? [shared + 'tokens.css', shared + 'components.css', 'style.css'] : ['product/shell.css'];
  const scripts = legacy ? ['mock.js', 'domain.js', 'store.js', 'map.js', 'app.js', 'experience.js'] :
    ['product/cartography.js', 'product/data.js', 'product/shell.js', 'product/governance.js', 'product/admin.js', 'product/monitor.js', 'product/map-import.js', 'product/start.js'];
  if (!legacy) document.body.innerHTML = '<main id="app" aria-busy="true">正在读取模拟数据…</main><dialog id="panel" aria-labelledby="panel-title"></dialog>';
  for (const href of styles) {
    const link = document.createElement('link');
    Object.assign(link, {rel: 'stylesheet', href});
    document.head.append(link);
  }
  for (const src of [shared + 'ui.js', ...scripts]) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      Object.assign(script, {src, onload: resolve, onerror: reject});
      document.body.append(script);
    });
  }
})().catch(() => {
  document.body.textContent = '启动资源加载失败，请检查项目文件并刷新。';
});
