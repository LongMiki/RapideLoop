# 19 · RapideLoop Phase 5D：四级告警与救援可视化

## 结论

Phase 5D 已完成并在本机验收。目标不是继续做小尺寸样式修补，而是把监控第一屏改成**能回答“现在有什么告警、哪条最急、下一步做什么、路线在哪里”的响应工作面**。

全量验收结果：

| 验收 | 结果 |
|---|---|
| Phase 1 | 103 项通过 |
| Phase 2 | 59 项通过 |
| Phase 3 | 29 项通过 |
| Phase 4 | 52 项通过 |
| Phase 5 | 24 项通过 |
| Phase 5D 四级告警响应 | 17 项通过 |
| Vitest | 5 个文件 / 26 个测试通过 |
| Impeccable detect | 源码 0 findings；监控页 1 个有意保留的 `cream-palette` |
| 性能 | 3F 初始/滚动 fps 180，搜索到相机开始 22.6ms，聚焦 563ms，减少动态 0ms |
| 响应式 | 1440×900 / 1280×720 无横向溢出 |

证据：

- [Phase 5D 报告与截图](frontend/evidence/alert-response-2026-12-22T14-59-59-105Z/)
- [Phase 5 最终视觉/性能](frontend/evidence/phase5-2026-12-22T14-59-46-687Z/)
- [设计说明](../设计/Phase5D-告警响应与救援可视化设计说明.md)

## 这轮新增了什么

### 1. 四级响应带

`frontend/src/shell/SeverityCommandBar.tsx` + `src/styles/response.css`：

- 只出现在监控页、地图上方；
- 76px 墨色命令带，四段式等级；
- 每段：形状 + 罗马数字 + 中文 + 提醒方式 + 当班数量；
- 右侧最高优先级告警 + `定位并响应`；
- 当前选中等级有 tint 与底部选中线；
- 1280px 下隐藏次级位置/副标题，保留全部四个等级和主 CTA。

### 2. 形状、罗马数字、中文、颜色四通道

`src/lib/severity.ts` + `src/components/SeverityGlyph.tsx`：

- Ⅰ Diamond、Ⅱ Triangle、Ⅲ Square、Ⅳ Circle；
- 队列、检查器 status pill、地图标签、时间透镜、响应带共用；
- 3D 标记用八面体/三边锥/方块/球体；一级额外一圈外环；
- 仍保留原来的 Roman numeral 与文字，不让颜色承担唯一识别。

### 3. 流程一体化

`src/lib/response.ts` + `src/shell/RescueFlow.tsx`：

- 四级各有自己的阶段定义；
- Ⅰ 5 步：告警确认 → 记录派单 → 明确接单 → 到场反馈 → 核验闭环；
- Ⅱ 3 步：风险记录 → 现场核实 → 风险解除；
- Ⅲ 3 步：异常发现 → 巡检复核 → 记录闭环；
- Ⅳ 3 步：维保提示 → 安排维保 → 完成确认；
- 设备/事件检查器都显示当前流程、已完成阶段、下一步与后续接管；
- 当前数据：EL-1203 为 4/5、当前“核验闭环”；EL-1207 当前“现场核实”；EL-1201 当前“巡检复核”；EL-1206 当前“安排维保”。

### 4. 救援可视化

`src/lib/rescueRoute.ts` + `src/map/RescueRoute.tsx` + `src/map/RescueRouteChip.tsx`：

- 楼层门厅/入口标签 → 最近候梯厅/连廊/主廊 → 所选电梯门；
- 按等级颜色绘制 3D 虚线，带起点/终点圆环；
- 地图底部显示 `救援路线 · 入户门厅 → 03 号客梯` 与 `示意路线 · ETA 待核验`；
- 路线线 `raycast={() => null}`，不阻挡地图拾取；
- Ⅳ级维保记录不生成路线。

### 5. 队列与信息层级

- 队列行升级为 34px 形状徽标 + 响应动作 chip；
- 去掉队列、检查器、时间透镜的 kicker/eyebrow；
- 保留 flat list / 分隔线 / active wash，不引入卡片嵌套和侧边色条。

## 关键边界

- 流程来自冻结事件，不是实际派单/人员核验/实时进度；
- 路线是演示示意，不是导航图，不承诺可通行或 ETA；
- 没有按时间自动推进的救援进度；
- 没有真实语音安抚、电话、人员定位或设备恢复回执；
- `人员确认` 并不等同于 `设备恢复`，`已联系` 并不等同于 `已接单`；这两个概念在阶段定义和文案中保持分离。

## 主要改动文件

- 新增：`frontend/src/components/SeverityGlyph.tsx`
- 新增：`frontend/src/lib/response.ts`
- 新增：`frontend/src/lib/rescueRoute.ts`
- 新增：`frontend/src/lib/useSelectedAlarmDevice.ts`
- 新增：`frontend/src/shell/SeverityCommandBar.tsx`
- 新增：`frontend/src/shell/RescueFlow.tsx`
- 新增：`frontend/src/map/RescueRoute.tsx`
- 新增：`frontend/src/map/RescueRouteChip.tsx`
- 新增：`frontend/src/styles/response.css`
- 新增：`frontend/check-alert-response.cjs`
- 新增：`frontend/src/test/response.test.ts`
- 修改：`frontend/src/lib/severity.ts`
- 修改：`frontend/src/shell/AppShell.tsx`
- 修改：`frontend/src/shell/Inspector.tsx`
- 修改：`frontend/src/shell/panels/AlertQueuePanel.tsx`
- 修改：`frontend/src/shell/TimelineLens.tsx`
- 修改：`frontend/src/map/MapLabels.tsx`
- 修改：`frontend/src/map/MapStage.tsx`
- 修改：`frontend/src/map/TwinCanvas.tsx`
- 修改：`frontend/src/map/FloorMeshes.tsx`
- 修改：`frontend/src/main.tsx`、`frontend/package.json`
- 修改：`frontend/check-phase1.cjs`（safe-focus 阻挡物加入 route chip）
- 文档：`DESIGN.md`、`PRODUCT.md`、`README.md`、`frontend/README.md`、`docs/设计/Phase5D-告警响应与救援可视化设计说明.md`

## 备注

- 当前本地 demo 服务仍在 `http://127.0.0.1:4173/app/`，worker 端口 8790；
- `frontend/dist/` 已重新构建，GitHub checkout 的预构建演示路径可用；
- 本轮没有改动服务端 API、worker 识别管线或持久化 schema；`governance.json` 中 3F 已发布状态保留；
- 设计检测证据：`docs/设计/evidence/detect-response-source.json`、`docs/设计/evidence/detect-response-monitor.json`；
- 所有新 UI 的 `aria-label`、键盘焦点与 1280×720 响应式都已进入新的浏览器验收脚本。
