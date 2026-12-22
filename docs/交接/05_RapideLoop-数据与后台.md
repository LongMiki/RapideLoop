# RapideLoop 数据与后台（第 2 步）

本轮完成提示词第 2 步：单一数据源、设备与日志查询/筛选/分页、分析周期切换与空态，并补齐加载、读取失败和恢复测试。基线仍在 Figma「室内定位与双主题」1530:865 和交付契约上。

## 运行与复验

从项目根目录启动本地地图服务并打开 [设备管理](http://127.0.0.1:4173/output/S3/#/devices)；监控首页为 [室内监控](http://127.0.0.1:4173/output/S3/#/monitor)。静态数据页仍不依赖地图接口，但当前完整演示使用 Node 服务承载图档 API。

```powershell
node output/S3/product/map-server.cjs
```

保持服务后，在另一终端复验：

```powershell
node output/S3/check-data.cjs
node output/S3/check-product.cjs
node output/S3/check.cjs
node output/S3/check-s4.cjs
```

检查使用 Edge 160.0.4443.27 和 Playwright；浏览器进程需要能启动本机 Edge。`check-data.cjs` 同时执行 Node selector 断言和浏览器断言。旧离线 Demo 的入口与命令不变。

## 改动文件

| 位置 | 本轮变化 |
| --- | --- |
| [product/data.js](../../output/S3/product/data.js) | 新增 selector 与本地异步数据适配器；读取契约、归一化设备、计算指标、筛选、分页、分析、发布楼层与一次性失败注入 |
| [product/shell.js](../../output/S3/product/shell.js) | 数据页状态、异步读取版本守卫、加载/恢复、路由与主题共用逻辑 |
| [product/admin.js](../../output/S3/product/admin.js) | 设备与日志列表、工具栏查询、筛选、分页、空态、加载和错误面板；分析周期与同源合计 |
| [product/monitor.js](../../output/S3/product/monitor.js) | 楼层入口从已发布地图集合生成；设备摘要使用 selector 指标 |
| [product/start.js](../../output/S3/product/start.js) | 接入适配器；页面级筛选、查询、分页、空态恢复与重试事件 |
| [product/shell.css](../../output/S3/product/shell.css) | 查询表单、状态面板、加载占位、主操作和空/错误态样式 |
| [boot.js](../../output/S3/boot.js) | 新入口先加载 `product/data.js` |
| [check-data.cjs](../../output/S3/check-data.cjs) | 新增 selector/适配器单元断言与浏览器加载、错误、空态、恢复回归 |
| [check-product.cjs](../../output/S3/check-product.cjs) | 适配异步后台：等待 `article[data-state=ready]` 后再截图和断言 |

## 数据口径

- 设备与日志仍来自 [RapideLoop-contract.json](../../output/rapide-handoff/RapideLoop-contract.json) 的 fixture，没有在页面中另造数据。
- selector 计算设备总数 16、在线 13、离线 3、在线率 81%。两个列表每页 8 项，两页合计各 16 条，全部可访问。
- 设备支持「全部 / 离线」与关键词查询；日志支持「全部记录 / 仅交接」与编号或事件关键词查询。交接筛选定位 WX-104；RL-031 查询覆盖 4 条同编号记录。
- 分析使用两周互不混用的 `analytics.current` 与 `analytics.previous`：本周 75、上周 59，构成小计与柱图合计一致；无数据范围为独立空样本。按 Figma 保留图表和周期筛选，不新增表格分页；查询与分页由设备、日志两类列表承担。
- 状态规则集中在 `data.js`：离线设备的方向与载重归 null；安装楼层不能充当轿厢楼层；缺失遥测保持空值，不转成 0。表格和详情中显示「—」「未回传」，测试断言 `EL-1202` 的方向为「—」、载重为「未回传」且无 `0 kg`。
- 只有 1F/2F 演示图进入发布地图：楼层入口由 `publishedMapFloors` 生成，地图标记也只取已发布楼层；3F/4F 设备仍可从设备列表按楼层或编号查到，地图状态为待发布。

## 加载、错误、空态与恢复

`createSource` 在内存中模拟本地异步读取，默认延迟 140ms。测试通过 `RapideLoopData.activeSource.setDelay(ms)` 放大加载窗口，再通过 `failNext('devices' | 'logs' | 'analysis')` 让下一次对应读取失败。失败是一次性的，用于验证重试；这不是生产后端或故障注入服务。

| 页面 | 查询/筛选 | 分页 | 成功空态 | 失败恢复 |
| --- | --- | --- | --- | --- |
| 设备 | 关键词、全部/离线 | 每页 8，16 条两页；筛选后重置第 1 页 | 无匹配设备时保留查询并清除恢复 | 保留查询、筛选与页码；重试或返回全部 |
| 日志 | 关键词、全部/交接 | 每页 8，16 条两页；筛选后重置第 1 页 | 无匹配记录时清除恢复 | 重试、返回全部或清除查询 |
| 分析 | 本周/上周/无数据范围 | 无表格分页 | 无数据范围可返回本周 | 周期保留并重试或返回本周 |

读取失败使用中性文字和容器，不使用一级告警红；重试使用品牌紫主操作。加载、错误和空态均显示在页面正文，页面标题和范围标签保留。失败后原查询、筛选与页码不丢；清除或重试后恢复。

## 实际检查结果

| 命令 | 结果 |
| --- | --- |
| `node output/S3/check-data.cjs` | 4 组 selector/适配器断言、11 组浏览器断言通过；12 张状态截图；0 页面异常 |
| `node output/S3/check-product.cjs` | 6 组通过；六页 × 两尺寸 × 两主题共 24 张截图；0 页面异常 |
| `node output/S3/check.cjs` | 原离线业务 Demo 8 组通过 |
| `node output/S3/check-s4.cjs` | 原 S4 11 项通过 |

本轮证据：

- [数据与后台断言报告](../../output/S3/evidence/data-admin-2026-12-21T14-40-42-163Z/report.json) · [状态截图目录](../../output/S3/evidence/data-admin-2026-12-21T14-40-42-163Z)
- [页面与主题回归报告](../../output/S3/evidence/product-shell/report.json) · [24 张浅暗截图目录](../../output/S3/evidence/product-shell)
- [原 S3 回归报告](../../output/S3/evidence/2026-12-21T14-40-56-349Z/report.json)
- [原 S4 回归报告](../../output/S3/evidence/S4-2026-12-21T14-41-05-860Z/report.json)

`check-data` 截图包含设备加载/失败/空态/离线/3F 查询，日志加载/失败/空态/交接，分析加载/失败/空态，可在上述目录复看。原有 `check-product` 的 24 张基线截图已按新状态重新生成，页面布局未见额外分栏或横向溢出。

## 已知边界

- 读取、查询、分页和失败注入都在浏览器本地适配器内，尚未接真实服务端；失败注入只供演示与测试。
- 分析按 Figma 保留周期筛选和图表，不新增无关表格分页；本周与上周是两个独立样本，不合并趋势。
- 3F/4F 仍是资产可查、地图待发布；图档导入、校对和发布在后续地图阶段接入。
- 告警自动到达、四级提示和处置闭环仍待第 3 步；服务端权限与版本并发仍待后续阶段。
