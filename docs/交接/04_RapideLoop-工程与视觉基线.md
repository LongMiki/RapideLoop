# RapideLoop 工程与视觉基线

本轮交付第 0、1 步。以 Figma「室内定位与双主题」1530:865 页为画面依据，以机读契约及差异记录第 5 节为样本依据。测试使用 Edge 160.0.4443.27 和 Playwright。

交付注记：从第 4 步起完整演示使用 `node output/S3/product/map-server.cjs`（静态页面与图档 API，见[第 4 步地图导入与版本](06_RapideLoop-地图导入与版本.md)）；第 5 步的权限守卫、配置审计、演练和重启复验见[权限、配置审计与验收](07_RapideLoop-权限配置与验收.md)。本文下方的 `python -m http.server` 仍可用于本页第 0/1 步的纯静态复验，但没有图档 API。

## 运行和复验

从项目根目录运行以下命令。

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

打开 [新版监控](http://127.0.0.1:4173/output/S3/#/monitor)。点击 RapideLoop 右侧菜单进入后台，侧栏切换模块，右上角返回室内监控。点击梯门标记可查看连接与告警并填写值班备注；切换后台再返回可核对正在处理的对象。手机端尚未纳入本轮验收。

保持服务运行，从根目录在另一窗口复验。

```powershell
node output/S3/check-product.cjs
node output/S3/check.cjs
node output/S3/check-s4.cjs
```

直开原有 `output/S3/index.html` 继续运行离线业务 Demo，同一 HTTP 地址加 `?legacy` 也可运行旧界面。浏览器存储按来源隔离。新版直接从 HTTP 读取交付 JSON。应用无需构建或安装 npm 包；新检查可通过 PLAYWRIGHT_PATH、BROWSER_PATH 和 RAPIDELOOP_URL 指定运行环境。

## 仓库地图与改动

根目录未发现 AGENTS.md、package.json 或 Git 工作树。沿用 S3 的原生 HTML、CSS、JS 和现有 Edge 检查环境。此次改动以路径清单交付。

|位置|接管时的用途|本轮变化|
|---|---|---|
|根目录 logo.svg、output/rapide-handoff/|原始品牌、指南、主题变量、数据与验收契约|直接引用 logo 与 JSON|
|output/stage-3/|旧事件工作台、失败回退与交接|业务覆盖参照|
|output/stage-4/dist/、archive-fidelity/|旧空间 Demo、组件与图标、历史视觉|沿用 dist/ui.js 的图标与文本转义函数|
|output/S3/index.html、boot.js|原入口直接加载旧脚本，无独立后台路由|保留原离线启动与存储；HTTP 默认加载新版|
|output/S3/mock.js、domain.js、store.js|四个场景设备、纯状态转换、版本守卫、本地草稿和幂等回执|继续供旧入口和原测试运行。尚未迁移至新资产模型|
|output/S3/map.js、app.js、experience.js|Canvas 相机与拾取、空间操作、交接/更正与历史|保留旧 Demo。新版地图改用 Figma 分层底图和梯门坐标|
|output/S3/product/cartography.js、assets/、monitor.js|新增|本地 Figma 矢量层、坐标、楼层与地图浮层|
|output/S3/product/shell.css、shell.js、start.js|新增|共享主题、导航、渲染、契约读取/重试、路由与处置备注|
|output/S3/product/admin.js|新增|设备、日志、分析、权限、设置五个独立 hash 路由|
|output/S3/check-product.cjs、evidence/product-shell/|新增|浏览器断言、测试报告及 24 张实际页面截图|

## 契约核对

|验收项|可复用或本轮已实现|尚待验证或补齐|
|---|---|---|
|ASSET-01|16 台资产，离线筛选、两页各 8 台、连接与告警独立。安装楼层取 fixture，轿厢楼层保持未知，缺载重显示未回传|实时适配器、后台列表级加载及失败恢复|
|AUDIT-01|16 条日志、分页、交接筛选 WX-104；派单与明确接单为独立记录|运行时操作写入同一审计源、权限范围检索|
|ANA-01|切换两周样本、日堆叠和构成按同源求和、空态返回|分析请求独立加载/失败/重试|
|SEV-01|旧 Demo 有确认、认领与处置；设置页有分级规则预览|一级自动弹出、关闭二次确认及音效|
|SEV-02|地图队列可打开设备|二级自动弹出、直接收起且保留事件|
|SEV-03|地图切后台可恢复选中与备注。旧 stage-3 验证非阻断事件加入|新入口三级、四级到达时的输入与焦点、静音与触觉|
|DISP-01|旧 domain/store 验证派单后待接单、缺核验/接管阻止归档、丢回执后核对|新入口接入处置状态机、对讲和示意路线|
|MAP-01|1F/2F 有可见梯门标记，3F/4F 资产可查。旧 Demo 无效地图不替换原图|PDF/PNG 校验、中断重试、识别失败后人工校对|
|MAP-02|当前值班角色尝试修改发布权限会收到限制反馈|服务端按楼宇、楼层和基础版本校验，保留冲突草稿与现行版本|
|SYS-01|共享主题即时生效，刷新后保留；Esc 可取消浮层操作|偏好编辑事务、保存失败重试与审计|

## 冲突与采用的口径

- 旧 S3 mock 的 4 个空间对象以及差异记录早期的 6 台设备与最新 16 台资产口径不同。后台和摘要从契约计算 16 / 13 / 3，在线率 81%。当班告警队列保留 Figma 的 4 个示例事件，每个已发布示意楼层显示两个梯门标记。
- 旧 stage-4 README 和三个历史脚本描述更早的空间入口。当前 dist 页面支持 design-v2 的认领和派单选择器。以实际运行结果记录覆盖范围，保留历史脚本。
- Figma 设备节点的旧交互名称含“离线 · 1”，当前可见画板与契约均为 3。设备页从资产行计算各计数。告警等级、紫色选中描边、连接文字各自表达状态。
- 原 Figma 消息数用红色，按本次颜色要求，未读数采用中性标签。首页一级告警仍使用红色和等级文字。
- 监控浅暗总览使用各自原始地图素材。2F 和平面深色材质目前复用相应浅色几何并作色彩转换。后台布局采用响应式重排；尚未做逐像素差分。

## 运行结果与证据

|脚本|实际结果|
|---|---|
|S3/check.cjs|接管前后各通过 8 组，覆盖地图拾取、未写入重试、草稿、回执和归档|
|S3/check-s4.cjs|接管前后各通过 11 组，覆盖交接权限、键盘闭环、误报守卫与更正|
|stage-3/qa.cjs|在临时副本上通过 20 项|
|stage-4/design-v2-check.cjs|在临时副本上通过，进入认领、派单及窄屏截图|
|stage-4/check.cjs、state-check.cjs、visual-check.cjs|在临时副本上复跑，前两项等待“触发困人告警”超时，后一项等待 #explode 超时。原截图未被覆盖|
|S3/check-product.cjs|六页 × 两尺寸 × 两主题。所有页面无横向溢出，图像解码成功，图标按钮有名称，默认地图的浮层边界无互相遮挡；1280 浅色逐控件 Tab。另验证五路往返、备注恢复、表格独立滚动、权限不足、取消还焦和契约读取失败后重试。未捕获 JS 异常为 0|

[完整断言与截图文件清单](../../output/S3/evidence/product-shell/report.json)。截图位于同一目录，文件名为 尺寸-主题-路由.png。路由与对应画板如下。

|路由|Figma 节点|截图示例|
|---|---|---|
|monitor|1530:2298 / 深色 1530:3050|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-monitor.png) · [1280 深](../../output/S3/evidence/product-shell/1280x720-dark-monitor.png)|
|devices|1561:15048|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-devices.png)|
|logs|1561:15347|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-logs.png)|
|analysis|1561:15604|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-analysis.png)|
|permissions|1561:15891|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-permissions.png)|
|settings|1561:16041|[1440 浅](../../output/S3/evidence/product-shell/1440x810-light-settings.png)|

## 后续可执行顺序

1. **数据与后台**。用独立本地适配器覆盖列表、检索和分析的加载、空态、错误、重试，将 ASSET-01、AUDIT-01、ANA-01 逐条固化为回归。
2. **告警与救援**。对齐历史设备键与契约编号，接入 S3 状态机和草稿回执；以 RL-031 及受控告警源验证四级到达、确认、失败恢复和归档前置条件。
3. **地图导入与版本**。先用固定图档走完文件校验、楼层坐标、梯门绑定、草稿与批准发布，再验证中断及并发冲突保留两份数据。
4. **权限与设置**。在服务端实施动作守卫及审计；运行 MAP-02、SYS-01 和全部回归，复走重启后的演示。当前业务、地图与权限提示均为本地模拟，备注仅在本次页面会话内跨路由保留。
