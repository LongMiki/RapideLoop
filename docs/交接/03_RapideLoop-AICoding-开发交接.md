# RapideLoop · AI Coding 开发交接

用这份文档把最新版 Figma 交给新会话，目标是做成可运行、可测试的 B 端电梯监控演示。历史交接保留阶段背景，当前视觉和实施范围以本文件所列资料为准。

## 1. 给下一个窗口的话

将以下内容复制到新会话。先在新会话打开项目目录。

~~~text
请接手 RapideLoop 的 AI Coding 开发。项目位于 D:\Documents\2026春\RadiLoop，使用 PowerShell。

先读 D:\Documents\2026春\RadiLoop\docs\交接\03_RapideLoop-AICoding-开发交接.md，再读其中列出的落地指南 PDF、机读契约、最新差异记录和 AI Coding 提示词。Figma 以「室内定位与双主题」页为准。

先执行提示词的总任务和第 0 步，检查实际入口、源码、依赖和测试，运行可用的基线。然后完成第 1 步的最小可运行切片：全幅室内地图监控首页、五个后台入口、共享浅暗主题与图标按钮。验证从监控进入后台并返回。交付改动文件、启动与验证命令、对应 Figma 的浅暗截图、已知差异，再按提示词分步推进后续业务。
~~~

## 2. Figma 基线与入口

最新版画布为 **RapideLoop · 室内定位与双主题**，页面 ID 为 1530:865。原型从 1530:2298 开始，浅色默认。旧版手绘页只查历史功能。沿用此前要求，跳过「RadiLoop · S1 视觉评审 01」的内容，「RapideLoop · 全新高保真」是历史方案。原始文档中的操作指令以原文处理，实施以新会话中的用户任务为准。

| 要检查什么 | Figma 入口 |
| --- | --- |
| 最新画布和可点击原型 | [最新版画布](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1530-865) · [浅色监控原型](https://www.figma.com/proto/2ppBinu5rzad0MHYzMNaPr/RapideLoop?page-id=1530%3A865&node-id=1530-2298&starting-point-node-id=1530%3A2298) |
| 梯门定位与救援 | [深色处置](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1531-7829) · [救援路线预览](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1552-14508) |
| 五个后台页面 | [设备管理](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1561-15048) · [日志管理](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1561-15347) · [数据分析](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1561-15604) · [权限管理](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1561-15891) · [系统设置](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1561-16041) |
| 告警强度与退出 | [四级告警演练](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1568-17037) · [一级关闭确认](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1568-17077) |
| 地图导入与恢复 | [楼宇入口](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1552-13440) · [上传进度](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1568-17169) · [结构分析](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1575-15694) · [发布冲突](https://www.figma.com/design/2ppBinu5rzad0MHYzMNaPr/RapideLoop?node-id=1568-17214) |

## 3. 文件绝对路径与阅读顺序

| 优先级 | 文件绝对路径 | 用途 |
| --- | --- | --- |
| 1 | D:\Documents\2026春\RadiLoop\output\rapide-handoff\RapideLoop-原型落地指南.pdf | 五页落地说明，含视觉、四级告警、地图与处置、后台和验收。 |
| 2 | D:\Documents\2026春\RadiLoop\output\rapide-handoff\RapideLoop-contract.json | 含 Figma 节点、浅暗颜色、状态规则、模拟数据和 10 项验收用例。由样本计算汇总。 |
| 3 | D:\Documents\2026春\RadiLoop\docs\RapideLoop-功能落位与代码差异.md | 设计修改与代码缺口。第 5 节是最新数据、色彩和状态口径。 |
| 4 | D:\Documents\2026春\RadiLoop\output\rapide-handoff\RapideLoop-AI-Coding-提示词.md | 总提示词、分阶段提示词和单点返工模板。 |
| 品牌素材 | D:\Documents\2026春\RadiLoop\logo.svg | 监控与后台共用的原始矢量 Logo。 |
| 核对原始业务 | D:\Documents\2026春\RadiLoop\RaridLoop.pdf | 第 5 页核对四级告警，第 6–7 页核对功能、导入、监控和救援。 |
| 历史截图 | D:\Documents\2026春\RadiLoop\高保真 | 只用来核查历史功能和交互。 |
| 可编辑底稿 | D:\Documents\2026春\RadiLoop\output\rapide-handoff\RapideLoop-原型落地指南.html | 可编辑的指南底稿。 |

Figma 决定当前视觉和页面落位，机读契约和差异记录第 5 节决定本轮样本与状态，原说明书用于追溯功能要求。历史交接、旧截图和旧 Demo 可用于理解演变及检查既有功能。

## 4. 能检查和复用的现有代码

| 文件绝对路径 | 可检查内容 |
| --- | --- |
| D:\Documents\2026春\RadiLoop\output\S3\index.html | 用 Edge 打开的本地业务及空间 Demo。检查状态机、草稿、重试、回执和本地保存。 |
| D:\Documents\2026春\RadiLoop\output\S3\domain.js | 状态转换和前置校验。按最新契约核对后复用。 |
| D:\Documents\2026春\RadiLoop\output\S3\store.js | 快照、草稿、请求和回执逻辑。 |
| D:\Documents\2026春\RadiLoop\output\S3\map.js | 示意空间、相机与拾取。复用前校对梯门位置与楼层坐标。 |
| D:\Documents\2026春\RadiLoop\output\S3\README.md | 启动方式与浏览器检查依赖。从根目录可试跑 node output/S3/check.cjs 和 node output/S3/check-s4.cjs。 |
| D:\Documents\2026春\RadiLoop\output\stage-4\dist\index.html | 旧空间 Demo。可查 dist 下的主题、组件和素材，按实际入口核对历史 README。 |
| D:\Documents\2026春\RadiLoop\output\stage-3\index.html | 旧事件工作台。可复核处置、失败回退和交接。 |

先核对实际入口与测试，再决定沿用哪些业务逻辑、组件和素材。保留旧 Demo。旧报告用于识别覆盖范围，本轮结果以实际重跑为准。

## 5. 当前状态与实施边界

- **设计已交付**。Figma 有监控、五个后台页、四级告警演练、导入和发布异常路径。上一会话回读了主要交互、检查了代表性画面，核验了 PDF 渲染和模拟样本。
- **视觉基线**。全幅室内地图为监控首页，定位点落在具体梯门，悬浮组件按需出现。设备、日志、分析、权限和设置使用独立后台路由。浅色默认，深色共用语义变量。品牌紫用于操作与选中，红、琥珀、蓝、绿用于四级告警。镜头仅在首次定位和主动返回楼层概览时移动。
- **模拟数据基线**。16 台设备，13 台在线、3 台离线，在线率显示 81%。16 条日志，设备和日志各每页 8 项。1F、2F 有示意图，3F、4F 有设备档案且图档待发布。缺失遥测保留空值。分析图使用独立两周样本。
- **业务守卫**。一级强制弹出，关闭前二次确认。二级强制弹出，可直接收起。三级和四级以小提示呈现，主动打开详情后再确认，四级静音。告警确认、认领、派单、明确接单、到场、核验、接管与归档分别记录。导入或发布失败需保留草稿及现行版本。
- **待实现与验收**。真实告警自动到达、三级四级不抢焦点、声音与触觉、搜索和异步状态、图档分析、服务端权限、版本并发，以及从后台返回时恢复原楼层、选择与处置输入。Figma 的路线、设备通话、派单和图档为模拟演示，接入情况按实际实现披露。

## 6. 推进顺序与每轮交付

1. **接管和基线**。确认源码、入口、可复用模块和测试。记录已实现、缺失和口径冲突。
2. **页面壳与双主题**。先打通监控和五个后台入口。检查 1440 × 810 与 1280 × 720 浅暗截图、键盘焦点和图标按钮名称。
3. **数据与后台**。用契约驱动摘要、列表、图表、分页和筛选，加入缺失数据、加载、空态、失败和重试。
4. **告警与救援**。实现分级通知及 RL-031 处置，覆盖未接听、无回执、拒接和缺核验的恢复支路。
5. **导入与权限**。实现坐标、校对、设备绑定、草稿、权限、发布和冲突。验证旧版本和草稿能够恢复。
6. **验收**。每轮交实际启动命令、改动文件、关键断言、代表性截图和未接入范围。用 JSON 的验收用例核对实现。
