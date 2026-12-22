# RapideLoop Phase 1 实现与验收

> 日期：2026-12-22  
> 定位：GitHub 高保真演示项目的展示壳与 3D 舞台，不是生产系统  
> 上游清单：[09 增量优化与进一步开发总清单](09_RapideLoop-增量优化与进一步开发总清单.md)  
> 后续阶段：[Phase 2](13_RapideLoop-Phase2实现与验收.md)、[Phase 3](14_RapideLoop-Phase3几何与多层实现与验收.md)、[Phase 4](15_RapideLoop-Phase4通用识别Worker实现与验收.md)  
> 冻结契约：[`spikes/shared/twin-contracts.ts`](../../spikes/shared/twin-contracts.ts)  
> 证据：[Phase 1 验收报告](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/report.json)、[截图目录](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/)（阶段 1 快照）

## 1. 结果

Phase 1 已完成，并保留旧版演示：

- 新建 Vite + React + TypeScript 前端，Three.js / R3F 场景，Zustand 状态，TanStack Query 数据层；构建产物由现有 Node 服务托管在 `/app/`。
- 新运营台壳：顶栏命令/搜索/范围、左侧导航、常驻地图舞台、右侧检查器、底部时间透镜。
- 同一份 1F/2F 几何同时支撑 Plan 与 3D；相机、墙体挤出、标签连续过渡，且可被交互打断。
- 搜索、当班队列、设备索引、事件记录、分析、地图点击共享一个 `focusEntity` 选中/聚焦链路。
- 1F 来源、2F 同源复用、近似精度和“比例未确认”均在界面显示；3F/4F 显示明确空态。
- 新前端自动化 **103 项通过，0 页面异常**；旧版四组回归全部继续通过。

![Phase 1 首屏](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/01-initial-1440.png)

## 2. 入口与运行

仓库根目录：

```powershell
cd frontend
npm install
npm run build
cd ..
node output/S3/product/map-server.cjs
```

- 新前端：[http://127.0.0.1:4173/app/](http://127.0.0.1:4173/app/)
- 旧前端：[http://127.0.0.1:4173/legacy](http://127.0.0.1:4173/legacy) → `/output/S3/`
- 地图服务 API 未改路径；新增的 `/app` 路由只把 `/app/*` 映射到 `frontend/dist`，原 `/output/S3/*` 静态处理仍在。

开发模式和 Playwright 前置条件见 [frontend/README.md](../../frontend/README.md)。

## 3. 实现范围

### 3.1 展示壳

| 区域 | 内容 |
| --- | --- |
| 顶栏 | 楼栋范围弹出层、命令搜索触发、通知入口、只读演示身份入口 |
| 左栏 | 总览 / 设备 / 事件 / 分析 / 权限 / 设置；保留旧版入口 |
| 地图舞台 | 固定 Canvas、楼层轨、平面/立体切换、复位、俯视、适应楼层、图层弹层、来源标注 |
| 检查器 | 设备、空间、事件与范围概览；显示状态、位置、最近事件、来源和精度 |
| 底部 | 当班 / 今日 / 7 日时间透镜；当班事件按严重度分道，点可定位 |
| 上下文面板 | 当班队列、设备索引和本地筛选、事件筛选、7 日趋势、角色矩阵、只读服务端配置 |

搜索、队列、设备索引和事件记录现在都在同一个 SPA 壳内切换，地图 Canvas 和壳层不卸载。各类搜索/隐藏/删除节点由普通 React DOM 管理，地图标签使用自建 DOM 投影层，不由 Drei 手动增删节点。

### 3.2 相机与场景

- 单场景、单 Canvas；2D 和 3D 共用同一组楼层、墙、房间、井道、门、设备与家具几何。
- 相机导演在 `useFrame` 里按 rAF 插值位置、四元数、FOV 与 `elevationT`；不把相机姿态每帧写回 Zustand。
- 3D 使用 OrbitControls（左键旋转、右键平移、滚轮缩放）；Plan 使用同场景上的平面相机和自定义平移/缩放/触屏手势。
- 楼层切换、全部楼层堆叠、当前楼层隔离、选中保持；全楼堆叠保留 1F/2F 双楼板与双设备层，房间标签只挂当前楼层，减少遮挡。
- 安全区由左侧上下文面板、右侧楼层轨、底部工具条决定；`focusEntity` 把目标投影到安全区中心。
- 设备标记有扩大的透明命中盘，改善 3D 拾取；设备标签本身可点击和双击聚焦；房间地面可拾取。
- Double-click 聚焦、复位、俯视、适应楼层、键盘平移/旋转/缩放、CDP 触屏旋转和平面平移均有验收覆盖。
- 减少动态时聚焦和模式切换直接落位；有交互时自动过渡被中断并立即交还控制。

![2D 平面模式](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/05-plan-mode.png)

![1F/2F 多层堆叠](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/06-all-floors.png)

### 3.3 数据、状态与 URL

- **Zustand**：模式、楼层、堆叠范围、选中、聚焦、hover、图层、时间预设、检查器对象、`cameraNonce`、`focusNonce`。
- **TanStack Query**：契约夹具、`/api/maps/registry`、生成几何；设置页独立读取 `/api/settings`。
- **URL**：`building/floor/mode/focus/inspect/layers/time`。显式 focus/select 使用 history push；模式、楼层、图层、时间使用 replace；hover 不入 URL。
- 深链刷新后恢复 2F + Plan + EL-1207 + 关闭标签图层 + 7 日透镜；浏览器前进/后退可恢复上一段聚焦。
- URL 图层列表保持契约可读形式（逗号分隔）而不是 `%2C`。

### 3.4 数据来源与精度

- 1F 来自 `b54d75a69a61840f.svg` 平面图层、`b3c675f12ff3728f.svg` 墙体/家具、`c969a7b48684484a.svg` 客梯组，加 `cartography.js` 的 1F 设备环位置。
- 2F 没有独立平面图；复用 1F 室内地坪/墙体几何，替换 2F 标签和设备环位置。所有 2F 数据都带近似来源说明。
- 生成脚本在 [frontend/scripts/build_twin_geometry.py](../../frontend/scripts/build_twin_geometry.py)，数据在 [frontend/public/data/twin-building.json](../../frontend/public/data/twin-building.json)。
- 生成几何遵循冻结 `Point2` 结构（`{u, v}`），不是数组；与契约类型对齐。
- 设备楼层硬编码在契约夹具中（不是自动推断轿厢楼层）；例如 `EL-1203` 在健康数据中属于 1F，展示层没有把安装楼层和质量数据混为一谈。

## 4. 验收证据

最终验收命令：

```powershell
cd frontend
npm run check:phase1
```

最终结果：**103 checks passed, 0 page errors**，证据：

- [report.json](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/report.json)
- [13 张验收截图](../../frontend/evidence/phase1-2026-12-22T06-33-21-117Z/)

关键观测（1440×810，无头 Edge，Windows）：

| 项 | 结果 |
| --- | --- |
| 初始帧率 | 约 180fps（无头环境，不代表真实显示器） |
| 搜索结果到状态更新 | 约 33ms（自动化观测） |
| `focusEntity` 相机过渡 | 请求 560ms，实测 563ms，约 103 帧 |
| Plan ↔ 3D 切换 | 请求 620ms，实测 621ms，约 113 帧 |
| 中途滚轮打断聚焦 | 原始请求 560ms，120ms 落位并标记 interrupted |
| 减少动态 | 请求 0ms；相机直接落位 |
| 鼠标 | 左键旋转、右键平移、滚轮缩放 |
| 键盘 | 方向键平移、Shift+方向键旋转、+/- 缩放 |
| 触屏 | CDP 可信触摸：3D 旋转、Plan 平移 |
| 整页重绘 | SPA 交互前后 `#root`、`.ops-shell`、`.map-stage`、`canvas` 引用一致 |
| 旧版 | `/output/S3/` 可访问，`/legacy` 302；`check-map`、`check-governance`、`check-data`、`check-product` 通过 |

旧版回归产物（本轮生成）：`output/S3/evidence/map-import-2026-12-22T06-31-00-583Z`、`governance-2026-12-22T06-31-21-384Z`、`data-admin-2026-12-22T06-31-27-320Z` 与 `product-shell/`。旧版 `output/S3/index.html` 只新增了 favicon 引用，以避免旧页面在根路径产生 `/favicon.ico` 404；业务脚本和视觉基线未改。

## 5. 已知边界

- 1F/2F **没有 CAD/IFC/原始 PDF 源**，只能做图面近似；2F 更是复用 1F 室内几何。界面已明示“近似重建”“比例未确认”。
- 3F/4F 地图尚未发布，只有设备/日志数据；点击会显示空态。
- 新版尚未实现角色切换、配置写入、演练控制与权限拒绝结果可视化；权限页是只读角色矩阵，设置页是只读配置和审计。
- 新前端当前只启用浅色主题；旧版保留浅/深色切换。新版深色主题与完整响应式/无障碍走查留到后续阶段。
- Phase 0 的任意 PNG/PDF/DWG/DXF/IFC 解析 worker 尚未接入新版上传页面；本版仍保留旧版上传、样例分析、草稿、审批和发布演示。
- 地图平面标签在设备密集处仍可能互相覆盖；已经通过设备标签上抬和楼层筛选缓解。
- 本轮验收尺寸为 1440×810、1280×720；这不是完整的移动端产品验收。
- 构建使用本地 `npm` 与 Node；Playwright 验收依赖本机浏览器和 Playwright 包路径。GitHub 交付时可按 `frontend/README.md` 安装并设置环境变量。

## 6. 下一步

1. **Phase 2**：角色切换、设置写入/审计、演练、权限拒绝态；把设备、日志、分析、权限、设置从壳内只读层升级为完整可操作后台；保留现有 API 守卫。
2. 继续地图完成度：3F 候选图复核、楼层标签/剖切/更细家具和梯门符号、任务级图层、更多状态。
3. 接入 Phase 4 的图档 worker：新上传链路与同一 Twin 场景绑定；导入、候选校对、设备绑定、审批、发布和导出在同一壳内走通。
4. 补 Vitest 级单测（相机数学、URL、store、坐标）与稳定视觉快照；当前验收以 Playwright 为主。
