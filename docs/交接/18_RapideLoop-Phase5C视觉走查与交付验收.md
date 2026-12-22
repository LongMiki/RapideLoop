# RapideLoop Phase 5C：视觉走查、完整回归与 GitHub 交付

## 结论

Phase 5C 已完成。最终代码通过完整前端 E2E、Vitest、持久化/重启恢复、旧 API/浏览器回归和最终视觉/性能走查；GitHub 交付使用**预构建前端**，并补齐 README、启动脚本、`.venv` 方案、样例、依赖说明、Docker Compose、截图和已知边界。

**实现边界**：本项目仍是 GitHub 产品方案演示，不是生产系统。低质量扫描件需要人工校对；不包含生产登录、数据库、多租户或真实实时设备；演练状态不持久化。

## 一、视觉与交互走查

最终证据目录：[`frontend/evidence/phase5-2026-12-22T10-37-53-725Z/`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/)

| 检查 | 结果 |
|---|---|
| 1440×900 浅色 | 3F worker 主场景、来源 chip、检查器与 3D 地图正常；无横向溢出（0px） |
| 1440×900 深色 | 主题切换后 canvas、检查器、地图标签保持；无横向溢出 |
| 1280×720 浅色 | 3D 画布仍加载；无横向溢出；关键控制仍可操作 |
| 键盘 | Tab 焦点为 `A` 元素，2px solid 可见 focus ring；Ctrl+K 搜索、Enter 聚焦、Escape 关闭 |
| 减少动态 | 浏览器 `prefers-reduced-motion: reduce` 生效；搜索聚焦直接落位（requestedDurationMs=0、durationMs=0） |
| 标签可读性 | 设备优先、房间标签碰撞让位；1F/3F 可见标签无重叠 |
| 无整页重绘 | 主题/尺寸/搜索聚焦前后 root、shell、map stage、canvas、inspector 引用保持 |

截图（稳态，等待网络空闲、相机稳定后保存）：

- [`01-monitor-3f-1440-light.png`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/01-monitor-3f-1440-light.png)
- [`02-monitor-3f-1440-dark.png`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/02-monitor-3f-1440-dark.png)
- [`03-monitor-3f-1280-light.png`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/03-monitor-3f-1280-light.png)
- [`04-monitor-search-focus-1207.png`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/04-monitor-search-focus-1207.png)
- [`05-monitor-reduced-focus.png`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/05-monitor-reduced-focus.png)

新设计下的导入工作区截图见 Phase 4 最终证据：[`01-worker-review.png`](../../frontend/evidence/phase4-2026-12-22T10-37-26-143Z/01-worker-review.png)。导入顶栏现在是 Source Tray，而不是固定样例按钮堆；候选绑定和 worker 警告改为分隔线内容。

## 二、性能

最终测量来自 [`phase5-2026-12-22T10-37-53-725Z/report.json`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/report.json)：

| 指标 | 目标 | 实测 |
|---|---:|---:|
| 3D 活动页 / 聚焦期间 rolling fps | 60fps 目标 | 初始 **180**；搜索焦点期间 **160**（相机过渡期间） |
| 搜索到相机开始移动 | <100ms | **12.7ms** |
| 聚焦完成 | <800ms | **564ms** |
| 减少动态聚焦 | 直接落位 | **0ms** |
| 横向溢出 | 0 | 0（1440×900、1280×720） |
| 整页重绘 | 不出现 | UI 引用在主题/尺寸/搜索前后保持 |

说明：fps 为 headless Edge 的 rAF 观测值；本机未显示 GPU 合成瓶颈。3D 场景不因地图标签碰撞处理增加 React 渲染，标签投影仍只写 DOM transform/显示状态。

## 三、自动测试结果

| 套件 | 结果 | 证据 |
|---|---|---|
| Phase 1 | **103 checks 通过** | [`phase1-2026-12-22T10-35-43-262Z`](../../frontend/evidence/phase1-2026-12-22T10-35-43-262Z/report.json) |
| Phase 2 | **59 checks 通过** | [`phase2-2026-12-22T10-36-26-554Z`](../../frontend/evidence/phase2-2026-12-22T10-36-26-554Z/report.json) |
| Phase 3 | **29 checks 通过** | [`phase3-2026-12-22T10-37-12-912Z`](../../frontend/evidence/phase3-2026-12-22T10-37-12-912Z/report.json) |
| Phase 4 | **52 checks 通过** | [`phase4-2026-12-22T10-37-26-143Z`](../../frontend/evidence/phase4-2026-12-22T10-37-26-143Z/report.json) |
| Phase 5 | **24 checks 通过** | [`phase5-2026-12-22T10-37-53-725Z`](../../frontend/evidence/phase5-2026-12-22T10-37-53-725Z/report.json) |
| Vitest | **4 文件 / 20 tests 通过** | 本次 `npm run check:all` 末尾 `npm test` |
| 持久化 | **25 checks 通过** | [`persistence-2026-12-22T10-45-46-780Z`](../../output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/report.json) |
| 权限/配置/演练 | 通过 | [`governance-2026-12-22T10-45-50-482Z`](../../output/S3/evidence/governance-2026-12-22T10-45-50-482Z/report.json) |
| 旧图档 API/浏览器 | 通过 | [`map-import-2026-12-22T10-26-31-136Z`](../../output/S3/evidence/map-import-2026-12-22T10-26-31-136Z/report.json) |
| 旧数据/管理台 | 通过 | [`data-admin`](../../output/S3/evidence/data-admin-2026-12-22T10-26-50-404Z/report.json) · [`product-shell`](../../output/S3/evidence/product-shell/report.json) |
| Worker | 27 pytest；37,899 黄金检查通过 | [`worker/evidence/check-report.json`](../../worker/evidence/check-report.json) |

### 旧的 DOM 断言如何处理

- Phase 2 的固定样例链接已从 `button.import-sample-button` 改为 `select.import-regression-select` + `selectOption`；验证目标仍是“固定样例完整链路”，没有删除断言。
- 新老前端分属 `/app/` 与 `/output/S3/` 两套入口；旧入口的独立回归继续跑自己的旧选择器，未强行套到新前端。
- 3F 主场景、标签图层、检查器、历史聚焦、键盘、减少动态和无整页重绘均有明确断言；没有用一个笼统的“截图通过”替代交互验证。

### 视觉快照策略

- 截图在 `networkidle`、3D 初始化、相机/主题稳定和 300ms 稳定等待后保存。
- 视觉快照作为 GitHub 证据与版本对比资产；没有把它当作跨机器、跨 GPU 的严格像素级 CI gate。功能断言、无障碍/对比度检测和性能测量承担自动化守门。
- 最终的稳定集是 5C 的 5 张监控截图 + Phase 4 的 7 张导入/3F 截图；每次运行使用时间戳目录，不覆盖旧证据。

## 四、GitHub 交付清单

- [x] **README**：启动、方案链路、预构建前端、持久化、验收数字、边界和文档索引。
- [x] **启动脚本**：`start-demo.ps1`、`start-demo.sh`、`start-demo.cjs`；默认持久化，可 `--no-persist`。
- [x] **Python/venv**：`setup-demo.ps1`、`setup-demo.sh`；`start-demo.cjs` / worker 启动脚本优先使用 `.venv`。
- [x] **解析依赖**：`worker/requirements*.txt`、`worker/README.md`、`worker/start.ps1` / `.sh`。
- [x] **Docker**：`docker-compose.yml` 使用 `worker` + `web`（web 默认持久化）；本机无 Docker，**未实际运行 Compose**。
- [x] **样例**：`output/S3/product/samples/`（PNG/PDF/不支持文件）、`spikes/parser/samples/`（真实扫描/矢量/多页）、`worker/golden_cases.json`。
- [x] **预构建前端**：`frontend/dist/` 约 2 MB，已从 `.gitignore` 放行；不需要 Node 依赖即可运行。
- [x] **截图与报告**：`frontend/evidence/`、`output/S3/evidence/`、`worker/evidence/`。
- [x] **已知边界**：README 和产品/设计文档中显式说明；见下。
- [x] **项目级 UI/UX Skill**：`.dsh/skills/impeccable` 等安装目录；使用 `npx impeccable install --project`。
- [ ] **GitHub 远程推送**：本环境没有远端凭据，未执行 `git push`；仓库内容已准备为可直接提交/上传的状态。

## 五、最终已知边界

- 低质量扫描、普通房间门洞、复杂家具/图例语义需要人工校对；不能保证任意图档无需人工。
- DXF/IFC 当前只检测并门控，不实现语义解析；PDF/SVG 已有直接/回退路径，多页 PDF 当前 UI 绑定首屏。
- 1F/2F 是近似 Figma 重建；3F 是 worker 识别并须人工确认“坐标需确认”。
- 地图/草稿/发布/导入/幂等/配置/审计持久化；**演练不持久化**。
- 无生产认证、数据库、多租户、真实设备接入；`X-Demo-Role` 是演示身份，不是登录。
- 预构建前端存在，但修改源码后仍必须重新 `npm run build`；构建脚本会清理旧 dist。
- Docker Compose 方案保留但未在本机运行；`.venv` 安装脚本已提供，依赖需联网安装。
- 视觉检测只剩有意保留的暖纸底 `cream-palette`；这是既定设计世界，不是漏修。

## 六、文档索引

- [产品真相](../../PRODUCT.md)
- [设计基准](../../DESIGN.md)
- [Phase 5B 诊断与重构提案](../设计/Phase5B-诊断与重构提案.md)
- [Phase 5B 实现记录](17_RapideLoop-Phase5B设计基准与UI重构.md)
- [Phase 5A 持久化实现与验收](16_RapideLoop-Phase5A持久化实现与验收.md)
- [Phase 4 实现与验收](15_RapideLoop-Phase4通用识别Worker实现与验收.md)
- [Phase 3 实现与验收](14_RapideLoop-Phase3几何与多层实现与验收.md)
- [Worker README](../../worker/README.md)
- [前端 README](../../frontend/README.md)
