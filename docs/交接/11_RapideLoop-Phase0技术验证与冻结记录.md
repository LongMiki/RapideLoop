# RapideLoop Phase 0 · 技术验证与冻结记录

> 日期：2026-12-22  
> 定位：GitHub 公开演示项目的前置技术验证，不是生产系统验收。  
> 上游清单：[增量优化与进一步开发总清单](09_RapideLoop-增量优化与进一步开发总清单.md)  
> 技术栈：[GitHub 演示版技术栈与图档识别方案](10_RapideLoop-演示版技术栈与图档识别方案.md)  
> 后续：Phase 1–4 均已完成，见 [Phase 1](12_RapideLoop-Phase1实现与验收.md)、[Phase 2](13_RapideLoop-Phase2实现与验收.md)、[Phase 3](14_RapideLoop-Phase3几何与多层实现与验收.md)、[Phase 4](15_RapideLoop-Phase4通用识别Worker实现与验收.md)

本阶段只做冻结与两项技术验证，没有开始前端展示壳的大规模重写：

1. **真实、不规则的 PNG/扫描件跑通通用自动识别管线**（不依赖文件名/固定样例答案）。
2. **同一份 TwinFloor 几何在 Three.js 中完成平面 ↔ 立体平滑切换**。

结论先行：

- 两条技术验证均可运行，且有自动化证据：解析 9/9 断言通过（13 张输入），平面/立体 30/30 断言通过。
- **现有 1F/2F 没有 CAD/IFC/PDF 原始几何**，只有 Figma 导出的 SVG 图层与高保真 PNG；可以近似重建，但不能声称 CAD 级精度。
- 真实 PNG 的通用管线已经能输出墙体、房间候选、电梯候选、置信度和警告；它仍是“识别草稿 + 人工校对”，不是无人值守的生产解析器。
- 公开预训练的 Yytsi 4 类 U-Net 在这组真实扫描件上域偏移明显，**不能**作为任意 PNG 的验收后端；保留为可选、待微调的模型路线。
- 平面/立体使用同一个 WebGL 场景、同一组房间/墙/梯门几何和同一选中状态；切换不是跳页，也不重建场景。

## 1. 冻结结果

| 冻结项 | 结果 | 文件 |
| --- | --- | --- |
| TwinModel | 楼宇 / 楼层 / 墙 / 空间 / 门 / 井道 / 电梯 / 楼梯 / 标签 / 识别结果 / 设备与事件关系 | [`spikes/shared/twin-contracts.ts`](../../spikes/shared/twin-contracts.ts) |
| 坐标规则 | 楼层内归一化 `u,v`（左上原点）；3D 以 `u→X, v→Z`、楼高→`Y`；米制尺寸与 `scaleKnown` 同步输出 | [`twin-contracts.ts`](../../spikes/shared/twin-contracts.ts) |
| 聚焦 / 选中 / 悬停 / 楼层 / 图层 / URL | `focusEntity`、`selectEntity`、`hoverEntity`，URL 中保留 `building/floor/mode/focus/inspect/layers/time`，hover 不入 URL | [`twin-contracts.ts`](../../spikes/shared/twin-contracts.ts) |
| 设计令牌 | 浅/深色、文字、边框、地图材质、语义状态、间距、圆角、阴影、动效时长、z-index | [`design-tokens.json`](../../spikes/shared/design-tokens.json)、[`design-tokens.css`](../../spikes/shared/design-tokens.css) |
| 解析输出 | `ParserOutput` + `TwinFloor` 草稿；`status`、`overallConfidence`、警告码、`source.sha256`、`source.kind` | [`twin-contracts.ts`](../../spikes/shared/twin-contracts.ts) |
| 可重复样例集 | 真实公共领域/CC 图纸、派生低清/倾斜/低对比/缺图例、失败输入、项目固定样例、矢量 SVG、两页多层 PDF | [`spikes/parser/sample-manifest.json`](../../spikes/parser/sample-manifest.json)、[`SOURCES.md`](../../spikes/parser/samples/SOURCES.md) |
| 基准与回归 | 当前页面加载/切换/整页重绘/搜索行为；上一轮地图导入、权限审计、数据后台、产品壳回归 | [`baseline`](../../spikes/phase0/evidence/baseline-2026-12-22T04-38-20-271Z/report.json)、[`regression-record.json`](../../spikes/phase0/regression-record.json) |

### 1.1 资产清点

完整机读记录：[`spikes/phase0/asset-inventory.json`](../../spikes/phase0/asset-inventory.json)。

- **地图图层**：`output/S3/product/cartography.js` 有 overview / night / second / plan 四个模式，每模式 4 层；去重后 **13 个地图图层 SVG**。资产目录共 55 个 SVG（其中 13 层、6 个环、10 个图标，其余为其他 UI 图形）。
- **高保真参考图**：`高保真/` 共 **27 张 PNG**，主要为 1440×810。
- **3F 固定样例**：3 张 PNG、2 张 PDF、1 个不支持文件。  
  - 关键发现：`12-3F-normal.png` 与 `12-3F-recognition-failed.png` **字节完全相同**（SHA-256 均为 `6782c8ea...2bb`）。旧固定样例解析器按文件名返回“识别失败”，因此那不是内容识别结果。
- **1F/2F/多层源文件**：没有 DWG/DXF/IFC/CAD，也没有原始 PDF 平面；1F/2F 只有 Figma SVG 与截图，3F 是自建固定样例，4F 只有演示数据，没有平面几何。
- **解析样例集**：4 个真实/历史平面、4 个派生压力样例、UI/噪声负样例、3 个 3F 固定样例、1 个矢量 SVG、1 个两页 PDF。来源与许可见 `SOURCES.md`。
- **可选模型**：Yytsi/floorplan-to-3d 的 ResNet34-UNet 权重约 97.9 MB，MIT 许可；仅本地评估，解析 CLI 不使用。

### 1.2 当前基线与上一轮回归

当前基线（1440×810，无 CPU 降速）：

- 监控就绪 108 ms；路由切换 23–269 ms。
- 楼层切换 20.8 ms、平面/立体切换 22.8 ms、队列选中 EL-1207 约 130.6 ms。
- **所有楼层/平面立体/队列操作都替换 `#app` 根节点**，属于整页重绘。
- 当前“立体”只是图片/样式级快捷方式，没有几何旋转、平移、缩放。
- 搜索 EL-1207 只打开“07 号客梯”摘要面板：楼层仍为“概览”、选中为空、地图引脚未按下；`searchResultFocusesMap:false`。

上一轮功能回归仍通过（Phase 0 未修改 `output/S3` 运行时代码）：

- 地图导入/审批/发布/版本/幂等/导出：11 API + 13 浏览器断言，17 张截图，0 异常。
- 权限/配置审计/演练/重启恢复：9 API + 6 浏览器断言，11 张截图，0 异常。
- 数据后台：4 单元 + 11 浏览器断言，12 张截图，0 异常。
- 产品壳：六页 × 两尺寸 × 两主题，24 张截图，0 异常。

这些证据是后续“不重做 Node 后端、重写前端壳”的兼容性基线。完整链接见 `spikes/phase0/regression-record.json`。

## 2. 验证一：任意 PNG/扫描件通用识别管线

实现和说明：[`spikes/parser/README.md`](../../spikes/parser/README.md)  
证据（含报告、JSON、叠加图、重建平面和浏览页）：[`validation-2026-12-22T05-11-52Z`](../../spikes/parser/evidence/validation-2026-12-22T05-11-52Z/index.html)

### 2.1 管线

- RapidOCR：文字标签、房间种子、电梯/梯门标签。
- OpenCV LSD：长墙线；凸包作为当前低置信度楼层外轮廓/裁剪范围。
- 房间分割：有清晰色块的图纸走颜色区域；其余走 OCR 标记点分水岭。
- 电梯候选：X 形交叉斜线（真实 Jewelers 图纸中的电梯组）+ 大型深色梯门矩形（3F 固定样例）。X 区域再做局部 OCR，识别“ELKTOR”等模糊残留。
- 输出 `TwinFloor` 草稿：墙、房间、门、井道、电梯、标签、`status`、`overallConfidence`、警告和源文件哈希。
- 全程只用图像内容；文件名只用于溯源。

### 2.2 结果

执行 `python spikes/parser/run_validation.py`，13 张输入，9/9 断言通过，约 22 秒。最新明细表：

| 输入 | 状态 | 房间/空间 | 墙 | 电梯候选 |
| --- | --- | ---: | ---: | ---: |
| liwan-house.png | points_missing | 8 | 168 | 0 |
| liwan-house-skew-lowres.png | points_missing | 8 | 148 | 0 |
| wh2-floor-plan.png | points_missing | 19 | 493 | 0 |
| wh2-floor-plan-lowres.png | points_missing | 19 | 164 | 0 |
| jewelers-building.png | needs_review | 3 | 500 | 4 |
| jewelers-building-lowcontrast.png | needs_review | 3 | 500 | 4 |
| floor-plan-5.png | points_missing | 0 | 468 | 0 |
| floor-plan-5-no-legend.png | points_missing | 2 | 301 | 0 |
| 12-3F-normal.png | ok | 6 | 162 | 2 |
| 12-3F-missing-points.png | points_missing | 6 | 132 | 0 |
| 12-3F-recognition-failed.png | ok | 6 | 162 | 2 |
| not-a-floorplan-ui.png | needs_review | 3 | 367 | 3 |
| invalid-noise.png | recognition_failed | 0 | 0 | 0 |

关键验证点：

- **内容优先，不用文件名**：正常/伪造失败两张 3F 文件哈希相同，输出同为 `ok`、6 个空间、2 个电梯候选。
- **真实不规则扫描件的电梯组**：Jewelers Building 识别出 4 个带 X 符号的电梯候选；其中一个局部 OCR 得到 `ELKTOR`，其余保留为低置信度待确认。
- **无电梯的真实平面**：Liwan House 与 White House 2F 返回 `points_missing`，没有伪造点位。
- **3F 固定样例**：颜色区域得到 6 个干净空间，两个深色梯门矩形匹配“梯门 A/B”，状态为 `ok`。
- **失败可解释**：噪声返回 `recognition_failed`；UI 截图只到 `needs_review`，没有被当成可直接发布的地图。

示例证据：

![3F 识别叠加](../../spikes/parser/evidence/validation-2026-12-22T05-11-52Z/overlay/12-3F-normal-overlay.png)

![Jewelers 真实扫描件的电梯候选](../../spikes/parser/evidence/validation-2026-12-22T05-11-52Z/overlay/jewelers-building-overlay.png)

### 2.3 已知边界

- 房间轮廓是候选多边形，分水岭会从门洞/墙缝漏出；墙线会包含家具、剖面线和文字余线。必须人工校对。
- `floor-plan-5` 这类数字/图例为主的平面得不到稳定房间种子，当前为 0/2 个空间。
- UI 截图被判定为 `needs_review`，并产生 3 个假电梯候选；通用“非平面图分类器”尚未实现。
- 未检测比例；输出 `scaleKnown=false`。
- 这轮只验证 PNG/JPG 等栅格输入；矢量 PDF/SVG/DXF/IFC、多页 PDF 尚未进入解析 CLI。

### 2.4 预训练 U-Net 评估

对 Yytsi ResNet34-UNet 做了不做微调的推理检查：Jewelers 有部分墙体/门窗响应，但 Liwan、White House 2F、3F 自建图基本被归为地面/窗，属于明显域偏移。结果表和预览图：[`model-evaluation.md`](../../spikes/parser/evidence/model-evaluation.md)、[`model-preview/`](../../spikes/parser/evidence/model-preview/)。结论：保持为**可选**后端，需在混合数据上微调；Phase 0 的验收基于确定性 CV/OCR 管线。

## 3. 验证二：同一几何的平面 ↔ 立体切换

实现和运行说明：[`spikes/plan3d/README.md`](../../spikes/plan3d/README.md)  
证据：[`plan3d-report.json`](../../spikes/plan3d/evidence/plan3d-2026-12-22T05-06-13-242Z/report.json)  
本地页面：`npm run start` → `http://127.0.0.1:4182/plan3d/`

- 使用 `floor-3f.json`：6 个空间、30 段墙、2 个梯门/井道；尺寸约 39.6 × 22.28 m（按图中 5 m 标尺估算）。
- 同一 Three.js 场景、同一 `wallGroup`、同一房间网格；切换时只改变相机 pose/FOV、墙体和井道的高度、标签高度。
- 平面：近正俯视透视相机，墙体压缩至约 1.5%，保留房间色块、标签、选中高亮。
- 立体：斜俯视透视相机，墙体 3 m，井道体积显示，支持 OrbitControls 旋转/平移/缩放；平面模式支持拖拽平移、滚轮缩放。
- 选中：点击平面标签或 HUD 选择梯门，切换后保持同一选中对象。
- 过渡：620 ms 目标时长，`requestAnimationFrame` 驱动，相机位置/四元数/FOV 与墙体高度同时插值；点击/拖拽可中断当前过渡。
- 减少动态：`prefers-reduced-motion: reduce` 下直接切换（0 ms），仍启用 3D 控件。
- 没有重建场景：切换前后 `scene.uuid`、墙组 sentinel、`geometryHash` 均一致。

### 3.1 实测（headless Edge 160，1440×900）

30/30 断言通过，无 page/console error：

- 首次平面→立体：**623 ms**，114 帧，平均帧间隔 **5.51 ms**，最大 **5.7 ms**；此 headless 环境观察到的 rAF 频率为 **181 fps**（不是对具体显示器刷新率的承诺）。
- 暖启动平面→立体：**625 ms**，114 帧，最大 **5.7 ms**。
- 3D 左键拖动改变了相机；平面拖动和滚轮也改变了相机；复位可用。
- 过渡中收到 pointer 操作后立即收敛到目标模式，并记录 `interrupted:true`。
- 减少动态的 3D 切换为 **0 ms**，`transitioning` 结束，控件可用。
- 选择、几何哈希和场景对象在往返切换中保持不变。

![平面模式](../../spikes/plan3d/evidence/plan3d-2026-12-22T05-06-13-242Z/01-plan.png)

![立体模式](../../spikes/plan3d/evidence/plan3d-2026-12-22T05-06-13-242Z/03-3d.png)

![过渡中段](../../spikes/plan3d/evidence/plan3d-2026-12-22T05-06-13-242Z/09-transition-mid.png)

### 3.2 边界

- 这是单层、干净 3F 夹具的相机/几何验证，**不是** 1F/2F 真 3D 验收，也没有多楼层堆叠、楼层切换、核心筒对齐。
- 夹具是为隔离相机行为而清理的几何，不是 Phase 0 PNG 解析输出的直接 3D 渲染；完整链路将在后续把解析草稿接入同一 TwinFloor 后再验。
- 本轮用原生 Three.js 验证；产品最终用 React + R3F，但核心几何/相机策略一致。
- 未生成视频：本机 Playwright 缺少 ffmpeg 辅助程序；可运行页面和截图是证据。

## 4. 本阶段对技术方案的修正

1. **RapidOCR 进入演示版基线**：已在真实/压力样例上可用；保持小型 ONNX 模型，不引入通用大模型。
2. **不把预训练 U-Net 当作通用后端**：Yytsi 权重在本轮样例上域偏移明显；继续使用可解释的 CV/OCR 基线，模型训练后置到有混合标注集之后。
3. **解析器必须内容驱动**：`12-3F-recognition-failed.png` 与正常图字节相同，证明旧的按文件名返回“识别失败”必须移除。
4. **1F/2F 只能近似重建**：现有资产没有 CAD/IFC；在 GitHub 展示中必须标注几何来源和精度，不能把近似几何描述成原始测绘。
5. **地图切换不应整页重绘**：新前端采用单场景 + 轻状态更新；当前 `render()` 全量替换根节点作为反例保留在基准中。

## 5. 下一步（等待继续确认后开始）

按 09 的 Phase 1 顺序推进，而不是继续在旧静态页面上增量修补：

1. 建 Vite + React + TS + R3F 展示壳，保留旧入口为 `?legacy`。
2. 把 `TwinFloor`、2D/3D 相机、选中/聚焦总线接入搜索、设备、日志、分析。
3. 将 1F/2F 的 Figma SVG 做成近似几何，同时明确“无 CAD 源”的来源标记。
4. 在新的导入工作区中，把 Phase 0 解析草稿作为候选结果，接入现有 Node 上传/审批/发布/版本链路。

未在 Phase 0 关闭的事项：1F/2F 和多层的真实 CAD/IFC 来源、复杂平面的语义分割模型、DXF/IFC/矢量 PDF 解析、非平面图分类器、完整多楼层对齐与真 3D 验收。
