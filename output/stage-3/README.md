# RadiLoop 第三阶段交付

**开始体验：**双击 `index.html`，使用 Edge 或 Chrome 打开。不需要安装或联网。

1. 默认进入待认领事件，点击“认领并开始协调”。
2. 记录外部联系结果，“明确接单”后才能进入对应进展。
3. 依次填写到场、人员结果和核验依据，完成归档。
4. 右上角“演示场景”可验证提交失败、待确认、草稿、交接等状态；场景切换会重置演示样本。
5. 左侧“设计与流程”访问架构、流程总览、设计文档和截图图集。

本地状态保存在当前浏览器。所有人员、告警和回执为模拟数据，不会拨打电话或触发真实派单。

## 文件

- `index.html`、`styles.css`、`app.js`：可交互原型。
- `设计说明与交互状态.md`：设计决策、组件规范、流程与完整状态矩阵。
- `assets/overview.png`、`overview.svg`：六阶段汇报总览。
- `assets/user-flow.svg`、`user-flow.mmd`：主流程与异常分支。
- `assets/information-architecture.svg`、同名 `.mmd`：信息架构。
- `assets/gallery.html`：七个核心视图、25个状态截图、五种屏幕宽度的图集。
- `assets/qa-report.json`：实际浏览器验收记录。

## 可复现检查

交付体验不依赖测试工具。重新生成测试和图件时，需要本机 Node.js、Playwright、Edge/Chromium 和 Python Pillow。脚本默认指向本次工作环境；其他设备可设置 `PLAYWRIGHT_PATH`、`BROWSER_PATH`，Python安装Pillow即可。

顺序：`node qa.cjs` → `python build-assets.py` → `node render-assets.cjs`。

原高保真目录及前两阶段文档保持不变。本轮未发布网站，未连接生产数据。
