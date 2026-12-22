# RapideLoop Phase 5B：设计基准与 UI/UX 重构

## 结论

Phase 5B 已完成。项目已安装并启用项目级 Impeccable UI/UX Skill，并沉淀了单一设计基准：

- 产品真相：[`PRODUCT.md`](../../PRODUCT.md)
- 设计系统：[`DESIGN.md`](../../DESIGN.md)
- 诊断、信息架构减法、多方案与实施记录：[`Phase 5B 诊断与重构提案`](../设计/Phase5B-诊断与重构提案.md)
- 检测证据：[`docs/设计/evidence/`](../设计/evidence/)

本轮采用的设计世界是 **The Quiet Atlas**：暖纸地图台、冷棕墨文字、群青仪器色、克制的边界与层级。保留 Figma/建筑图纸的暖纸底板，同时清理 UI 的微型标签、迷你功能文字、卡片套卡片和单侧色条。

## 设计流程与人工门槛

1. 运行 `impeccable context`，确认项目缺少 PRODUCT.md，并用本会话的明确 brief 与仓库证据补齐产品真相；在 PRODUCT.md 中标注推断项。
2. 对源码和运行中的 1440×900 页面运行 `impeccable detect`，形成改造前基线（监控页 92 条：67 处过小功能文字、10 处低对比、1 处标签遮挡、4 处单侧色条、3 处 tiny-text、1 处 kicker、1 处奶油色底；源码 1 条单侧色条）。
3. 按既有视觉代码、Figma 地图来源和产品边界写设计诊断与三套核心工作区变体：Source Tray / Source Drawer / Split Source。
4. **确认门槛与本次执行**：本轮没有开启新的人工选项卡；用户已明确要求实施 5B/5C，并按“自主重构落地”授权执行。本记录将推荐的 **Source Tray** 方案作为默认落地，Source Drawer / Split Source 保留为后续可切换方向；没有引入生产认证、数据库或改变业务契约。若需要严格先确认再落地，可在下一轮基于[诊断与重构提案](../设计/Phase5B-诊断与重构提案.md)重新选择。
5. 将规则收敛写入 [`DESIGN.md`](../../DESIGN.md)；设计基准与实现同一轮迭代收敛，实施后重跑 detect、Playwright、Vitest、持久化和 API 回归。

## 信息架构减法

- **导入来源**：固定回归样例的 5 个图标按钮、真实图档下拉、worker 状态、上传按钮，收敛为 `通用识别 在线` + `回归样例…` + `真实图档…` + `上传图档`。真实上传是唯一填充色主按钮；固定样例仍可完整访问。
- **检查器去重复**：删除标题上方的 `FLOOR / DEVICE / SPACE / EVENT / INSPECTOR` 微型英文标签；设备/事件编号移到标题下方的元信息行；导入面板删除“原图与候选 / 三维预览 / 检查器”重复眉标。
- **队列与列表**：队列从“面板内卡片”变为用 1px 分隔线组织的平铺列表；移除单侧色条；保持选中/悬停的底色变化和状态数字。
- **标签碰撞**：设备标签优先；房间标签在屏幕空间与设备或其他房间重叠时临时隐藏，离开后恢复；没有改变标签图层开关语义。
- **嵌套容器**：导入图像框去边框/圆角；检查器统计带、数据来源、导入候选绑定、worker 警告改为带状/分隔线内容，而不是第二层卡片。

## 视觉基线

- 功能文字下限 **11px**；正文 12–13px；唯一 11px 用作标签、按钮、地图标签等紧凑 UI。
- 深色/浅色对比度重新校对；浅色 `--rl-ink-subtle` 从 `#7D879B` 调整为 `#5F6B80`，`--rl-ink-muted` 调整为 `#4A566A`。
- 移除装饰性大写、字距与“技术风”等宽标题；等宽只用于编号、坐标、版本与事件码。
- 保留奶油色纸底作为 **The Map-Paper Rule**；这是地图来源语境，不是通用落地页的“奶油+衬线”套路。最终 detect 只剩这一条有意保留的 warning。

## 最终检测结果

- 源码：**0 findings**。
- 监控页：**92 → 1**；唯一 warning 为有意保留的 `cream-palette`。
- 导入页：**1**；同样只有奶油色底。
- 原始证据：
  - [`detect-monitor-before.json`](../设计/evidence/detect-monitor-before.json)
  - [`detect-monitor-final.json`](../设计/evidence/detect-monitor-final.json)
  - [`detect-import-final.json`](../设计/evidence/detect-import-final.json)
  - [`detect-source-before.json`](../设计/evidence/detect-source-before.json)
  - [`detect-source-final.json`](../设计/evidence/detect-source-final.json)

## 验收

最终的 5C 视觉/交互走查、性能、Playwright、Vitest、持久化、API 回归与 GitHub 交付检查见 [Phase 5C 视觉走查与交付验收](18_RapideLoop-Phase5C视觉走查与交付验收.md)。
