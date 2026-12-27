# RapideLoop · 数字孪生运营台演示

GitHub 仓库：[LongMiki/RapideLoop](https://github.com/LongMiki/RapideLoop) · 许可证：[MIT](LICENSE)

RapideLoop 是一个已完成、可直接运行的本地优先数字孪生运营台演示：从任意 PNG / 扫描件 / PDF / SVG 识别、人工校对、电梯绑定、审批发布，到 3D 多楼层、平面 / 立体切换、设备、事件、分析、权限、设置、四级告警响应、救援流程与示意路线，覆盖完整的运营台链路。

**项目状态：已完成，当前版本 v1.0.0。** 这是方案演示工程，不是生产系统；不包含生产认证、真实实时设备、真实派单或真实 ETA。

![四级告警响应带、救援流程与示意路线](docs/readme/four-level-rescue.png)

![3F 通用识别结果进入主场景](docs/readme/monitor-3f.png)

![通用识别导入工作区](docs/readme/worker-review.png)

## 下载与分发

- **精简运行包**：[GitHub Releases](https://github.com/LongMiki/RapideLoop/releases/latest) 中的 `RapideLoop-v1.0.0-demo.zip`。它包含预构建前端、Node 服务、worker 代码、启动脚本、文档和 MIT 许可证，适合直接发给别人运行；不包含 `frontend/evidence`、`output/S3/evidence`、`worker/evidence` 等历史验收证据。
- **产品介绍片**：[v1.0.0 Release](https://github.com/LongMiki/RapideLoop/releases/tag/v1.0.0) 中的 `RapideLoop-60s-4K.mp4`（4K 主片）、`RapideLoop-60s-1080p.mp4`（预览）和 `RapideLoop-60s-poster.jpg`（封面）。60 秒、16:9、无旁白；全部 UI 为动效重建，不使用产品部署截图。
- **完整仓库**：`git clone https://github.com/LongMiki/RapideLoop.git`。完整仓库保留全部验收截图、测试报告、设计证据和原始测试素材；也可以在 GitHub 页面选择 **Code → Download ZIP**。
- 精简包的启动方式与完整仓库相同，见下方“直接体验”；验收证据链接指向 GitHub 仓库。

## 直接体验

需要 Node.js 20.19+ / 22.12+ 和 Python 3.13（本次验证：Node 24、Python 3.13.5）。**仓库已带预构建前端** `frontend/dist/`，日常演示不需要安装 Node 依赖或重新构建前端。

```powershell
# 推荐：创建项目级 .venv 并安装 worker 依赖
.\setup-demo.ps1

# 一键启动 worker（如未运行）+ Node 服务；默认启用本地持久化
.\start-demo.ps1
# 或：node start-demo.cjs
```

也可以手动安装（不使用脚本）：

```powershell
python -m pip install -r worker/requirements.txt
python -m pip install -r worker/requirements-vector.txt
.\start-demo.ps1
```

打开 [http://127.0.0.1:4173/app/](http://127.0.0.1:4173/app/)。

- 新前端：`/app/`
- 地图导入工作区：`/app/#/import`
- 旧版前端：`/legacy` 或 `/output/S3/`
- 旧 API：`/api/maps/*`、`/api/settings`、`/api/drill/*` 保持兼容

`start-demo` 默认把演示状态写入 `output/S3/.runtime/governance.json`；`node start-demo.cjs --no-persist` 可关闭持久化，用于干净演示或测试。需要分开启动时，使用 `.\\worker\\start.ps1` 与 `node output\\S3\\product\\map-server.cjs`。如果修改了前端源码：

```powershell
cd frontend
npm install
npm run build
cd ..
```

`.venv` 方案由 [`setup-demo.ps1`](setup-demo.ps1) / [`setup-demo.sh`](setup-demo.sh) 提供；`start-demo.cjs`、`worker/start.ps1` 与 `worker/start.sh` 会优先使用 `.venv`。Docker Compose 方案也保留在 [`docker-compose.yml`](docker-compose.yml)（worker + web，web 使用相同的持久化配置）；本机没有 Docker，因此 Compose 未在本次环境实际运行。

## 功能一览

### 通用识别与导入

- **任意图片进入同一个通用管线**：本地 PNG / JPG / WebP / BMP / TIFF / PDF / SVG / DXF / IFC 上传后走 worker 入口；按内容而非文件名识别。DXF/IFC 只做明确的支持门控，当前返回 415。
- **预处理**：方向、去噪、对比度、缩放、去斜、可用的透视校正；结果映射回原图归一化坐标。
- **输出完整草稿**：墙、房间、门、井道、电梯、楼梯候选、标签，带置信度、来源、警告和失败分类。
- **失败可解释**：点位缺失、电梯候选缺失、识别失败、结构缺失、比例未确认、不支持；保留原图和手工校对入口。
- **人工绑定**：候选井道/梯门按 OCR 编号/名称与设备台账生成待确认绑定；不确认不写入，不能直接发布。
- **导入工作区**：原图、叠加候选、3D 预览（含墙体/井道）、检查器和流程动作同屏。顶栏收敛为 worker 状态 + `回归样例…` + `真实图档…` + `上传图档`（Source Tray）。
- **3F 端到端**：3F 正常图 → 人工绑定 09/10 号客梯 → 保存草稿 → 提交 → 管理员审批 → 发布 → 主场景显示 3F。
- **SVG/PDF**：SVG 直接矢量解析；PDF 优先矢量 drawings、否则逐页回退；多页返回多个草稿。
- **固定样例回归**：旧固定样例适配器保留，作为与通用 worker 并行的回归兼容入口，不按文件名特判通用管线。

### 几何、3D 与多楼层

- 楼层几何拆成墙、空间、门、楼梯、井道、电梯、设备点位；平面和立体共用。
- 平面采用 FOV 12 的近正俯视，墙体压低，保留标签与设备点；立体采用 38° 透视和墙体拉伸。
- 同一场景 620ms 档相机/墙体插值切换；可中断，支持减少动态；保留选中、楼层和备注。
- 单层隔离、全楼堆叠、多楼层切换；3F worker 发布后进入全楼视图。
- 1F/2F 共用 1F 基准；worker 3F 没有共享参照，明确显示“坐标需确认”。
- 来源标注覆盖 `figma` / `raster` / `vector`，并兼容 `cad` / `manual`。
- 地图标签优先显示设备，房间标签在屏幕空间重叠时临时让位；相机/缩放变化后可恢复。
- 值班备注按实体保存在 TwinStore 和 localStorage，跨模式/楼层/刷新保留。

### 跨组件联动

- 统一 TwinStore：设备、事件、空间、楼层共 60+ 实体；地图、列表、搜索、图表、检查器共享选中。
- 搜索设备/事件/楼层后保留来源与聚焦历史，可返回上一个上下文。
- 设备密集表格、日志/地图双向反查、可刷选分析筛选。
- 三角色切换；权限页对真实 Node 服务做发布/保存守卫请求；设置页有前后差异、审计时间线和演练。
- 深浅主题、加载骨架、空态、失败重试、无权限、选中与聚焦状态。

### 本地持久化与重启恢复

- 地图、草稿、发布版本、导入记录、导入原图/预览 sidecar、幂等记录、配置和配置审计保存在本地 JSON，重启后恢复。
- 状态文件默认 `output/S3/.runtime/governance.json`，schema 2；旧 schema 1 只读兼容。
- 导入二进制在 `<state 目录>/imports/<importId>.bin` / `.preview`，重启后 `/api/maps/imports/:id/image` 仍可访问。
- **演练状态仍为进程内**，不写入状态文件，重启回到未开始；`persistence.drill: false` 是显式声明。
- Node 仍是权限、版本、审批、发布、导出、幂等和服务端拒绝的权威；没有生产登录、数据库、多租户或真实实时设备。

### 设计与可读性

- 项目级 Impeccable UI/UX Skill 已安装并启用；单一设计基准为 [`PRODUCT.md`](PRODUCT.md) + [`DESIGN.md`](DESIGN.md)。
- 视觉方向 **The Quiet Atlas**：保留 Figma 平面图的暖纸地图台，清理 8–10px 功能文字、低对比、标题上的英文眉标、单侧色条、嵌套卡片和标签碰撞。
- 功能文字下限 11px，正文 12–13px；等宽字体只用于编号、坐标、版本与事件码。
- 核心工作区对比了 Source Tray / Source Drawer / Split Source 三个方案；最终采用 Source Tray，详细取舍见 [设计诊断与重构提案](docs/设计/Phase5B-诊断与重构提案.md)。
- 设计检测最终结果：源码 0 findings；监控页 1 finding，仅为有意保留的 `cream-palette`（暖纸地图底板，理由见 DESIGN.md）。

### 四级告警与救援可视化

- **首屏四级响应带**：监控页地图上方增加 76px 墨色命令带；每级同屏给出形状、罗马数字、中文、提醒方式与数量，右侧是最优先告警与 `定位并响应`。
- **不是颜色唯一识别**：Ⅰ～Ⅳ 固定使用 Diamond / Triangle / Square / Circle，队列徽标、检查器、地图标签、时间透镜和 3D 标记均复用；颜色只是强化。
- **提醒语义**：Ⅰ 强制提醒（关闭需二次确认）、Ⅱ 弹窗可收起、Ⅲ 应用内不抢焦点、Ⅳ 静默记录；文案位于决策点，不伪造通知发送记录。
- **流程一体化**：设备/事件检查器展示当前等级自己的处置链（困人救援 5 步、风险核实 / 异常巡检 / 维保跟进 3 步），标出已完成、当前、下一步与后续接管；阶段来自冻结事件。
- **救援可视化**：选中可路由告警后，地图绘制门厅 → 候梯厅/连廊 → 电梯门的 3D 虚线、起终点圆环与底部路线 chip，明确标注 `示意路线 · ETA 待核验`；Ⅳ 级不画救援路线。
- **快速响应**：最高优先级 CTA 一键进入设备检查器并同步地图聚焦、流程和路线；当前选中等级同时反映在响应带、队列、地图与检查器。
- **不做假进度**：无按时间自动推进的救援进度，`人员确认` 不等于 `设备恢复`，`已联系` 不等于 `已接单`；所有流程标注为 `演示响应口径`。

## 测试与验收

- **告警响应与救援可视化：17 项通过**（四级响应带、形状/提醒方式、最高优先级 CTA、四套处置流程、三条示意路线、Ⅳ级无路线、1280×720 与深色主题）。
- **界面、视觉与性能：24 项通过**（1440×900 / 1280×720、浅/深色、键盘、无横向溢出、3D 帧率、搜索聚焦性能、减少动态、无整页重绘）。
- **持久化与重启恢复：25 项通过**（worker 导入、绑定、发布、重启恢复、sidecar、幂等重放、演练不持久化）；**重启实测**：停止并重新执行 `start-demo` 后，3F 仍为 v1、来源「通用识别导入」、162 面墙、无草稿。
- **Vitest：5 个文件 / 26 个测试通过**（相机数学与安全区、TwinStore、坐标/URL、worker 结果适配接口、四级响应/路线）。
- **识别、导入与发布：52 项通过**（worker 识别/失败、人工绑定、发布、3F 主场景、3D/平面/全楼）。
- **基础交互、跨组件联动与多楼层：103 / 59 / 29 项通过**。
- **Worker：27 个 pytest 通过；黄金验证 37,899 项检查通过、0 失败**（45.26s，FastAPI TestClient 的 HTTP 契约）。
- **旧 API / 浏览器回归**：`check-map`、`check-governance`、`check-data`、`check-product` 全部通过。
- **性能测量**：3F 初始/滚动 fps 180；搜索到相机开始 22.6ms；聚焦 563ms；减少动态下直接落位（0ms）；1440×900 与 1280×720 无横向溢出。

证据：

- **告警响应与救援可视化**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/alert-response-2026-12-22T14-59-59-105Z/report.json) · [5 张截图](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/alert-response-2026-12-22T14-59-59-105Z/)
- **界面、视觉与性能**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase5-2026-12-22T14-59-46-687Z/report.json) · [5 张截图](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase5-2026-12-22T14-59-46-687Z/)
- **识别、导入与发布**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase4-2026-12-22T14-59-14-298Z/report.json) · [7 张截图](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase4-2026-12-22T14-59-14-298Z/)
- **多楼层与几何**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase3-2026-12-22T14-59-01-014Z/report.json) · [3 张截图](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase3-2026-12-22T14-59-01-014Z/)
- **跨组件联动**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase2-2026-12-22T14-58-12-054Z/report.json)
- **基础地图交互**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase1-2026-12-22T14-57-27-893Z/report.json)
- **持久化与重启恢复**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/report.json) · [重启后 3F 截图](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/01-after-restart-3f.png)
- **权限/配置/演练回归**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/governance-2026-12-22T10-45-50-482Z/report.json)
- **旧图档导入回归**：[report.json](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/map-import-2026-12-22T10-26-31-136Z/report.json)
- **数据与管理台回归**：[data-admin report](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/data-admin-2026-12-22T10-26-50-404Z/report.json) · [product-shell report](https://github.com/LongMiki/RapideLoop/blob/main/output/S3/evidence/product-shell/report.json)
- **Worker**：[check-report.json](https://github.com/LongMiki/RapideLoop/blob/main/worker/evidence/check-report.json) · [golden_cases.json](https://github.com/LongMiki/RapideLoop/blob/main/worker/golden_cases.json)
- **设计审计**：[before](docs/设计/evidence/detect-monitor-before.json) → [final](docs/设计/evidence/detect-response-monitor.json)

## 数据与边界

- 1F/2F 来自 Figma 平面图层的近似重建；2F 复用 1F 几何。不是 CAD/测绘精度，比例未确认。
- 主场景 3F 几何来自已发布的 worker 草稿，必须经过人工绑定、审批和发布；没有发布或固定样例发布只有注册表版本。
- 当前 worker 以 RapidOCR + OpenCV/scikit-image 传统 CV/OCR 为默认后端；不接通用大模型，不使用未微调的预训练 U-Net。
- DXF/IFC 语义解析未实现；PDF/SVG 已有直接/回退路径；多页 PDF 的交互当前只绑定首屏，其余页面保留在 worker 报告中。
- **低质量扫描件、普通房间门洞、复杂家具/图例语义、混合标注模型仍需要人工校对**；不能承诺任意图档无需人工。
- 演示身份通过 `X-Demo-Role` 传递，默认只读访客，不是生产认证；没有数据库、多租户或真实设备接入。
- 地图/草稿/发布/导入/幂等/配置/审计持久化；演练状态不持久化。
- 预构建前端是 `frontend/dist/`（约 2 MB，已随仓库交付）；重建后仍由 Node 服务在 `/app/` 托管。
- 设计检测的 `cream-palette` 是唯一有意保留的 warning；如未来改为冷色控制台，需要同步移动地图/3D 墙体色，理由见 [DESIGN.md](DESIGN.md)。

## 文档

- [四级告警与救援可视化实现与验收](docs/交接/19_RapideLoop-Phase5D四级告警与救援可视化.md)
- [告警响应与救援可视化设计说明](docs/设计/Phase5D-告警响应与救援可视化设计说明.md)
- [视觉走查与交付验收](docs/交接/18_RapideLoop-Phase5C视觉走查与交付验收.md)
- [设计基准与 UI 重构](docs/交接/17_RapideLoop-Phase5B设计基准与UI重构.md)
- [设计诊断与重构提案](docs/设计/Phase5B-诊断与重构提案.md)
- [持久化实现与验收](docs/交接/16_RapideLoop-Phase5A持久化实现与验收.md)
- [通用识别 Worker 实现与验收](docs/交接/15_RapideLoop-Phase4通用识别Worker实现与验收.md)
- [几何与多层实现与验收](docs/交接/14_RapideLoop-Phase3几何与多层实现与验收.md)
- [跨组件交互实现与验收](docs/交接/13_RapideLoop-Phase2实现与验收.md)
- [基础地图交互实现与验收](docs/交接/12_RapideLoop-Phase1实现与验收.md)
- [技术验证与冻结记录](docs/交接/11_RapideLoop-Phase0技术验证与冻结记录.md)
- [项目总清单](docs/交接/09_RapideLoop-增量优化与进一步开发总清单.md)
- [60s 产品介绍片制作文件（v1 展示型成片记录）](docs/宣发/RapideLoop-60s产品介绍片制作文件.md)
- [60s 产品介绍片 v2 动效重制交接](docs/宣发/RapideLoop-60s产品介绍片-动效重制交接.md)
- [60s 产品介绍片动效源工程](video/README.md)
- [Worker 运行、接口、黄金样例说明](worker/README.md)
- [前端开发与自动化说明](frontend/README.md)
- [产品真相](PRODUCT.md) · [设计基准](DESIGN.md)

## 许可证

项目自有代码与文档采用 [MIT License](LICENSE)。第三方示例图档、图层与其他来源素材保留其原始归属和许可说明；再分发时请保留对应的来源与许可提示。
