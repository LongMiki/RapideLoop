# RapideLoop · 前端

这是 RapideLoop GitHub 高保真演示的新运营台前端：Vite + React 19 + TypeScript + R3F/Three.js + Zustand + TanStack Query。它在同一个壳内完成地图、设备、事件、分析、权限、设置，以及从原图到 3F 发布的导入工作区。

> 这是演示工程，不是生产部署。没有登录、数据库或多租户；展示数据来自冻结契约，识别来自本地 Python worker，业务状态由本地 Node 地图服务提供。地图、草稿、发布版本、导入记录、幂等、配置和审计会写入本地 JSON；演练状态不持久化。

## 先决条件

- Node.js 20.19+ 或 22.12+（本机验收使用 Node 24）
- 通用图档识别需要 Python 3.13 与 `worker/requirements.txt` / `worker/requirements-vector.txt`
- 只重新生成 `public/data/twin-building.json` 时才需要 Python + `scripts/requirements.txt`

## 启动新界面

仓库已包含**预构建前端** `frontend/dist/`（约 2 MB），日常演示只需安装 Python worker 依赖并启动：

```powershell
python -m pip install -r worker/requirements.txt
python -m pip install -r worker/requirements-vector.txt
.\start-demo.ps1
# 或：node start-demo.cjs
```

`start-demo` 会复用已运行的 worker，否则启动 worker，再启动 Node 服务。打开 [http://127.0.0.1:4173/app/](http://127.0.0.1:4173/app/)。

如果修改了前端源码，需要重新构建：

```powershell
cd frontend
npm install
npm run build
cd ..
```

`npm run build` 会先清理旧的 `dist`，关闭 sourcemap，并通过项目内临时目录调用 TypeScript/Vite；这样提交的预构建产物只包含当前构建。

默认演示状态写入 `output/S3/.runtime/governance.json`；`node start-demo.cjs --no-persist` 可临时关闭持久化，便于干净演示。演练状态始终仅进程内。

同一服务保留：

- `/legacy` → 重定向到旧版
- `/output/S3/` → 旧版 S4 页面（原有功能与原回归测试继续可用）

旧版入口仍然使用自己的 `#/monitor` 等 hash 路由；新版入口使用 `/app/#/monitor`。新版的楼层、实体、模式、图层和时间参数会同步到 URL 查询串。

`npm run build` 通过 `scripts/build.mjs` 调用本地 TypeScript/Vite，并为构建进程设置项目内临时目录，避免 Windows 上 `USERPROFILE` 临时目录清理不稳定导致的 esbuild `Access is denied`。

## 开发模式

先启动 worker 与 Node 地图服务（默认 4173），再启动 Vite：

```powershell
# 终端 A，仓库根目录
.\worker\start.ps1

# 终端 B，仓库根目录
node output/S3/product/map-server.cjs

# 终端 C，frontend
npm run dev
```

打开 [http://127.0.0.1:5173/app/](http://127.0.0.1:5173/app/)。Vite 的 `/api` 和 `/output` 请求通过代理转到 4173；契约、几何和 worker 桥接仍来自同一个 Node 服务。

## 代码结构

- `src/map/TwinCanvas.tsx`：单个 WebGL 场景、灯光、OrbitControls、相机与标签投影器。
- `src/map/CameraDirector.tsx`：rAF 相机导演、共享墙高 `elevationT`、安全区适配、相机交互、可中断过渡和 Telemetry。
- `src/map/FloorMeshes.tsx`：楼板、房间、墙、楼梯、井道、电梯轿厢、门、家具、设备标记和命中区域。
- `src/map/MapLabels.tsx`：DOM 标注层；由场景内投影器每帧只写 `transform`，避免相机动画触发 React 渲染。设备标签优先；房间标签在屏幕空间与设备/其他房间重叠时临时让位，离开后恢复。
- `src/map/MapChrome.tsx`：楼层轨、模式切换、地图工具、图层、筛选提示与来源芯片；`src/map/mapPalette.ts` 负责深浅主题几何颜色。
- `src/map/RescueRoute.tsx` / `RescueRouteChip.tsx`：选中可路由告警后的门厅 → 候梯厅/连廊 → 电梯门示意路线、起终点圆环与路线 chip；`src/lib/rescueRoute.ts` 为纯几何生成。
- `src/shell/SeverityCommandBar.tsx`：监控页 76px 四级响应带；每级形状/罗马数字/中文/提醒方式/数量，以及最高优先级告警的 `定位并响应` 主操作。
- `src/shell/RescueFlow.tsx`：设备/事件检查器内的等级专属处置流程；`src/lib/response.ts` 从冻结事件推导阶段、下一步与后续接管，`src/lib/severity.ts` 集中四级的语义与提醒口径。
- `src/components/SeverityGlyph.tsx`：Phosphor Diamond/Triangle/Square/Circle 形状图标；四级颜色、标签、检查器与时间透镜共用。
- `src/shell/`：顶栏身份切换、侧栏、检查器（含值班备注）、时间透镜、搜索命令框、各模块上下文面板、URL 桥与 `FilterSummary`。
- `src/shell/panels/DeviceTableDialog.tsx`：设备密集表格次级视图。
- `src/stores/useTwinStore.ts`：模式、楼层、图层、选中/聚焦、聚焦历史、共享筛选、角色、主题、备注与相机请求 token。
- `src/data/DataProvider.tsx`：TanStack Query 读取契约、地图注册表和生成几何；把 worker 发布楼层与设备点位合并进场景和实体索引。
- `src/import/ImportWorkspace.tsx` / `ImportPreview.tsx`：原图、候选、墙体/井道 3D 预览、候选检查器、人工绑定与服务端流转。导入顶栏收敛为一个来源区：worker 状态、`回归样例…`、`真实图档…`、`上传图档`。本地文件与真实样例走 worker；固定回归样例保留旧 `/analyze` 路径。
- `src/lib/url.ts`、`src/lib/cameraMath.ts`、`src/lib/telemetry.ts`：URL 契约、2D/3D 取景、帧间隔与聚焦遥测。
- `src/lib/filters.ts`、`src/lib/focus.ts`、`src/lib/roles.ts`、`src/lib/api.ts`、`src/lib/provenance.ts`：共享筛选、聚焦来源、演示身份/能力、带角色的 API 错误和来源标签。
- `src/test/`：Vitest 覆盖相机数学/安全区、TwinStore 焦点历史与筛选、坐标/URL 契约、Node worker 结果适配接口、四级响应/路线。

Zustand 保存声明式相机意图（楼层、模式、聚焦、`cameraNonce`）；实时插值由场景内的 `CameraDirector` 负责。地图、列表、搜索、图表和检查器共享同一个实体索引与选中/聚焦状态；事件聚焦时相机落在关联设备，检查器展示事件本身。备注按实体存入 TwinStore 与 localStorage。

## 几何、识别与数据

`public/data/twin-building.json` 由 `scripts/build_twin_geometry.py` 从现有 Figma 平面图层和 `cartography.js` 点位生成：

```powershell
python -m pip install -r frontend/scripts/requirements.txt
python frontend/scripts/build_twin_geometry.py
```

- 1F：Figma 1F 室内平面图层近似重建（56 墙段、13 空间、5 门、5 井道、5 电梯、2 楼梯）。
- 2F：Figma 2F 没有独立平面图层；复用 1F 室内几何并替换 2F 标签，标记为近似并对齐 1F。
- 1F/2F 没有 CAD/IFC/原始 PDF 源；界面显示来源、近似精度、“比例未确认”和共用基准。
- 3F：通用 worker 发布后由 `DataProvider` 合并进主场景；平面/立体共享 3F 几何，坐标对齐标记为需人工确认。4F 仍未接入主场景。
- 本地图档经 Node 受控接口调用 Python worker（`/api/maps/imports/{id}/recognize`）；浏览器不做识别。旧固定样例适配器保留作为回归兼容。
- 通用 worker 以 RapidOCR + OpenCV/scikit-image 为基础，输出带置信度的墙/房间/门/井道/电梯/楼梯候选与失败分类；当前未接入分割模型。

## 自动化验收

Node 服务与 worker 启动后，从 `frontend` 运行：

```powershell
npm run check:phase1
npm run check:phase2
npm run check:phase3
npm run check:phase4
npm run check:phase5
npm run check:alert
# 或运行全部浏览器验收 + Vitest（需要 worker 在线）
npm run check:all
# 前端单元测试
npm test
# 持久化/重启恢复
npm run check:persistence
# 旧版 Node API + 浏览器回归
npm run check:api
# worker 自己的 pytest/黄金验证
npm run check:worker
```

- `check:phase1`：1440×810 与 1280×720、真实 3D 拾取、相机、跨层、平面/立体、URL 深链、无整页重绘、触屏/键盘、减少动态与旧版入口。
- `check:phase2`：统一实体/筛选/聚焦历史、循环队列、日志地图反查、设备密集表、分析刷选、权限守卫、设置审计、主题和固定样例导入回归（固定样例入口已改为来源下拉）。
- `check:phase3`：几何拆分、来源/对齐、近正俯视、620ms 切换、多楼层、备注、1F/2F 相机交互。
- `check:phase4`：worker 识别/失败分类、改名不变性、真实扫描/矢量/多页 PDF、人工绑定、发布、3F 主场景、3F 相机/模式/全楼与失败 UI。
- `check:phase5`：1440×900 / 1280×720、浅/深色、键盘焦点、无横向溢出、3D 帧率、搜索到相机开始 <100ms、聚焦完成 <800ms、减少动态与无整页重绘。
- `check:alert`：四级响应带、形状/提醒方式、最高优先级 CTA、四套处置流程、三条示意路线、Ⅳ级无路线、1280×720 与深色主题。
- `test`：Vitest 覆盖相机数学、TwinStore、坐标/URL、worker 结果适配接口、四级响应/路线。
- `check:persistence`：独立临时状态文件，验证 worker 导入 → 绑定 → 发布 → 重启恢复（地图/草稿/发布/导入/幂等/配置/审计）与演练不持久化。
- `check:api`：旧版图档 API/浏览器、权限/配置/演练、数据与产品壳回归。
- `check:all` 需要 worker 在线；`check:persistence` 也需要 worker。脚本通过 Playwright 启动本机 Edge；如环境不同，用 `BROWSER_PATH` 和 `PLAYWRIGHT_PATH` 覆盖。

最近一次前端证据：

- [告警响应与救援可视化报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/alert-response-2026-12-22T14-59-59-105Z/report.json) · [截图目录](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/alert-response-2026-12-22T14-59-59-105Z/)
- [界面、视觉与性能报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase5-2026-12-22T14-59-46-687Z/report.json) · [截图目录](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase5-2026-12-22T14-59-46-687Z/)
- [识别、导入与发布报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase4-2026-12-22T14-59-14-298Z/report.json) · [截图目录](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase4-2026-12-22T14-59-14-298Z/)
- [多楼层与几何验收报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase3-2026-12-22T14-59-01-014Z/report.json) · [截图目录](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/phase3-2026-12-22T14-59-01-014Z/)
- [跨组件联动验收报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase2-2026-12-22T14-58-12-054Z/report.json)
- [基础地图交互验收报告](https://github.com/LongMiki/RapideLoop/blob/main/frontend/evidence/phase1-2026-12-22T14-57-27-893Z/report.json)
- Worker：[check-report.json](https://github.com/LongMiki/RapideLoop/blob/main/worker/evidence/check-report.json)

完整实现说明与边界见 [四级告警与救援可视化](../docs/交接/19_RapideLoop-Phase5D四级告警与救援可视化.md)、[告警响应设计说明](../docs/设计/Phase5D-告警响应与救援可视化设计说明.md)、[视觉走查与交付验收](../docs/交接/18_RapideLoop-Phase5C视觉走查与交付验收.md)、[设计基准与 UI 重构](../docs/交接/17_RapideLoop-Phase5B设计基准与UI重构.md)、[持久化与重启恢复](../docs/交接/16_RapideLoop-Phase5A持久化实现与验收.md)、[通用识别 Worker](../docs/交接/15_RapideLoop-Phase4通用识别Worker实现与验收.md)、[几何与多层](../docs/交接/14_RapideLoop-Phase3几何与多层实现与验收.md)、[Worker README](../worker/README.md)、[产品真相](../PRODUCT.md)、[设计基准](../DESIGN.md) 和 [前端主 README](../README.md)。
