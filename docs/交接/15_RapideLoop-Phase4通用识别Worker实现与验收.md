# RapideLoop Phase 4 通用图档识别 Worker 实现与验收

> 日期：2026-12-22  
> 定位：高保真产品方案演示，不是生产系统  
> 上游清单：[09 增量优化与进一步开发总清单](09_RapideLoop-增量优化与进一步开发总清单.md)  
> 上一阶段：[Phase 3 几何与多层实现与验收](14_RapideLoop-Phase3几何与多层实现与验收.md)  
> 实现说明：[worker/README.md](../../worker/README.md)  
> 证据：[Phase 4 验收报告](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/report.json)、[7 张截图](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/)、[worker 黄金验证报告](../../worker/evidence/check-report.json)

## 1. 结果

阶段 4 已把“任意 PNG/扫描件”从 Phase 0 技术验证接到完整产品链路。解析逻辑全部在 Python worker 中；Node 通过受控 HTTP 接口调用，浏览器不承担识别逻辑。

- **通用 worker**：`rl-floorplan-worker 0.2.0`，FastAPI 服务 + CLI；`GET /health`、`POST /recognize`。
- **内容驱动**：按 magic bytes / 内容嗅探；文件名与扩展名仅作元数据，不决定识别结果。相同字节改名为 `.bin` 仍得到相同几何哈希。
- **预处理**：EXIF 方向、去噪、CLAHE/对比度、缩放、倾斜校正、可用的透视校正、二值化能力；识别后映射回源图归一化坐标；跳过步骤会记录原因。
- **结构/语义**：墙线、房间/空间、电梯井道与梯门、楼梯候选、OCR 标签/编号；不使用通用大模型。未使用 Phase 0 已证明域偏移的 Yytsi U-Net。
- **来源**：raster / vector 来源进入 `TwinFloor.provenance`；当前 1F/2F 的 `figma` 与 worker 的 `raster`/`vector` 均能在前端显示。
- **失败分类**：`unsupported`、`recognition_failed`、`structure_missing`、`points_missing`、`elevator_candidate_missing`、`scale_unconfirmed`；同时返回主失败类型、排序后的失败列表、警告、置信度和可解释错误响应。
- **人工校对**：候选井道/梯门与设备台账匹配后只生成 `deviceCandidateIds` 和匹配依据；不会写入 `deviceId`。只有 UI 人工确认并保存草稿后，Node 才把绑定写入顶层 doors 与 `twinFloor`。
- **矢量路径**：SVG 直接解析常用图形/路径/文本；PDF 优先解析矢量 drawings，否则逐页栅格回退；多页 PDF 产生多个草稿。
- **全链路**：上传 → worker 识别 → 原图/候选/3D 预览 → 人工绑定 → 保存草稿 → 提交审批 → 地图管理员审批 → 发布 → 主监控 3F 几何；原图、TwinFloor、警告、来源和“坐标需确认”均保留。

![Worker 导入校对](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/01-worker-review.png)

![3F 进入主场景](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/03-main-3f.png)

## 2. Worker 管线

### 2.1 目录与接口

- [`worker/app.py`](../../worker/app.py)：FastAPI 服务；`/health` 返回 parser、功能开关和可选依赖状态。
- [`worker/cli.py`](../../worker/cli.py) / `python -m floorplan_worker.cli`：同一 `recognize_bytes` 管线的 CLI。
- [`worker/floorplan_worker/`](../../worker/floorplan_worker/)：内容嗅探、预处理、raster/vector、失败分类、Point2 契约。
- [`worker/start.ps1`](../../worker/start.ps1)、[`worker/start.sh`](../../worker/start.sh)：worker 启动脚本，默认端口 8790。
- [`worker/Dockerfile`](../../worker/Dockerfile)；根 [`docker-compose.yml`](../../docker-compose.yml) 提供 worker + Node 服务编排。

Node 侧：

- [`output/S3/product/map-worker-client.cjs`](../../output/S3/product/map-worker-client.cjs) 负责任务超时、健康检查、multipart 调用和错误转换。
- [`output/S3/product/map-worker-result.cjs`](../../output/S3/product/map-worker-result.cjs) 负责 Point2 归一化、来源/对齐元数据、候选设备映射和前端兼容的 `analysis`。
- 新接口：`GET /api/maps/worker/health`、`GET /api/maps/worker/samples`、`POST /api/maps/imports/{id}/recognize`。
- 新前端的本地图档和“真实图档”样例在上传时带 `X-Parser-Pipeline: worker`，Node 不再按扩展名拦截；内容由 worker 嗅探。旧 `/analyze` 固定样例适配器继续保留供回归使用。
- 旧的 `check-map` / `check-governance` API 契约与 DOM 回归继续通过。

### 2.2 失败分类与响应

Worker 对可解析但需校对的输入仍返回 200 + `status`；Node 转换为产品状态：

- `ok` / `needs_review`：200；`needs_review` 及 `scale_unconfirmed` 会让前端显示“坐标/比例需确认”。
- `points_missing`：422，保留 6 个空间形状和 `TwinFloor`，进入人工标记。
- `elevator_candidate_missing`：作为失败类型保留，用于区分“有房间但没有任何电梯候选”。
- `structure_missing` / `recognition_failed`：422，保留原始字节和可解释失败；不静默接受。
- `unsupported` / 缺少可选依赖：415。
- 损坏但嗅探为支持格式的内容：422。
- 失败正文带 `failureType`、`failureTypes`、`warnings`、`details.manualEntry`，以及可用时的部分 `analysis`/`twinFloor`。

### 2.3 设备映射

- 对每个 door/elevator，按 OCR 标签中的编号、名称、位置和设备台账做词面/数字匹配。
- 强匹配时给出较高分与“与设备编号一致”等依据；无编号时按同层设备列出待确认候选（当前样例为 EL-1209–1212）。
- `mapCandidatesToDevices` 会主动删除 `deviceId`。UI 保存按钮在第一个未确认梯门存在时禁用；只有人工选择设备后才保存。
- 已保存的 `twinFloor.doors` 由 Node 与顶层 doors 同步确认绑定；主场景从确认后的 door 位置生成设备点位。

![3F 全楼与坐标警告](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/05-3f-all-floors.png)

## 3. 黄金样例与验证

### 3.1 Worker 测试

```powershell
python -m pytest worker/tests -q
# 27 passed, 1 warning (第三方 anyio 弃用告警)

python worker/check_worker.py
# transport=http, totalChecks=37899, passed=37899, failed=0, elapsed=45.26s
```

报告：

- [worker/evidence/check-report.json](../../worker/evidence/check-report.json)
- [worker/golden_cases.json](../../worker/golden_cases.json)
- [worker/tests/](../../worker/tests/)

黄金断言按内容哈希匹配样例，覆盖墙/房间/门/电梯候选数量、坐标范围、置信度、失败类型、警告、确定性重复、改名不变性、错误响应、CLI 路径、DXF/IFC 依赖门禁与 Phase 0 对比；旧固定样例仅作为回归兼容保留，不是新管线的选择依据。

关键样例：

| 样例 | 状态 | 墙 | 房间 | 电梯候选 | 备注 |
| --- | --- | ---: | ---: | ---: | --- |
| 12-3F-normal / recognition-failed（同字节） | ok | 162 | 6 | 2 | 两文件名结果一致 |
| 12-3F-missing-points | points_missing | 132 | 6 | 0 | 保留 6 空间、进入手工标记 |
| Liwan House | points_missing | 168 | 8 | 0 | 真实历史扫描 |
| Liwan skew-lowres | points_missing | 154 | 8 | 0 | 去斜后与 Phase 0 有记录差异 |
| White House 2F | points_missing | 493 | 19 | 0 | 1 个低置信楼梯候选 |
| Jewelers Building | needs_review | 500 | 3 | 4 | 真实扫描电梯井 |
| Jewelers low-contrast | needs_review | 499 | 3 | 4 | CLAHE 对比度处理 |
| invalid-noise | recognition_failed | 0 | 0 | 0 | 可解释失败而非成功 |
| vector-3f-demo.svg | ok | 10 | 6 | 2 | SVG 直接矢量解析 |
| multi-floor-two-page.pdf | points_missing | 168 / 492 | 8 / 19 | 0 | 返回两个草稿 |

### 3.2 产品端验收

```powershell
cd frontend
npm run check:phase4
```

- Phase 4：**52 项通过，0 页面异常**。
- 覆盖：worker 在线与能力、改名不变性、同字节 duplicate 文件名、失败分类、真实扫描、SVG、多页 PDF、候选设备映射、人工绑定、审批发布、3F 主场景合并、3F 搜索/旋转/缩放/平移、平面/立体、全楼、备注、失败 UI 与不支持 UI。
- 关键数据：正常 3F = 162 墙 / 6 空间 / 2 门 / 2 井道 / 2 电梯；SVG = 6 空间、2 门、来源 vector；PDF = 2 个草稿；3F 发布 v1；3F 实际进入主场景。
- 轮询/完整回归：Phase 1 103 项、Phase 2 59 项、Phase 3 29 项、worker 27 个 pytest、37,899 项黄金断言；旧版 check-map / check-governance / check-data / check-product 全部通过。

![点位缺失人工标记](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/06-worker-manual-mark.png)

![不支持内容失败状态](../../frontend/evidence/phase4-2026-12-22T09-41-42-878Z/07-worker-unsupported.png)

## 4. 启动与边界

### 4.1 启动

```powershell
python -m pip install -r worker/requirements.txt
# 可选矢量依赖
python -m pip install -r worker/requirements-vector.txt
cd frontend
npm install
npm run build
cd ..
.\start-demo.ps1          # 或 node start-demo.cjs；启动 worker（若需要）+ Node
```

- 测试中的 `start-demo` 在 4180/8791 端口验证通过：Node 经环境变量连接 worker，退出后清理 worker。
- `docker compose up --build` 也已提供（前端需先在宿主机构建 `frontend/dist`）；当前验收机没有 Docker，因此 Compose 未在本次环境中实际运行。
- 也可以按 Phase 2 的方式分别启动 `worker/start.ps1` 与 `node output/S3/product/map-server.cjs`。

### 4.2 已知边界

- **DXF/IFC 当前不解析**：检测到内容后，缺少 `ezdxf`/`ifcopenshell` 返回 415；即使安装也会明确返回 `CAD_PARSER_NOT_IMPLEMENTED`，不会静默成功。PDF/SVG 已有直接/回退解析。
- **传统 CV/OCR 的准确率边界**：墙/房间/梯门是启发式候选；普通房间门洞、复杂家具/图例语义尚未完整识别；`floor-plan-5` 仍为 0 个房间；UI 截图仍会被列为 `needs_review`。
- **无用例特判**：新管线按内容哈希/内容嗅探；旧固定样例的实际文件名测试保留，但不再决定新管线结果。
- **矢量限制**：SVG 不执行 CSS/class、`<use>`、嵌入图片与复合路径孔洞；PDF 旋转页回退栅格；PDF/SVG 的预览和图层语义仍弱于真正 CAD 管线。
- **多页 PDF**：worker 返回多个 floorDrafts；Node 当前交互只绑定到首个页面（`floorDraftCount` 保留），页面到楼层的映射仍需用户确认。
- **比例与对齐**：没有从尺寸链/轴网推断米制比例或跨层配准；`scaleKnown=false`、3F 对齐 `needs_confirmation`。3F 进入主场景后仍持续提示“坐标需确认”。
- **模型路线**：当前只用 RapidOCR + OpenCV/scikit-image 传统基线；YOLO/U-Net 需要先补混合标注再评估，未接入。
- **身份**：`X-Demo-Role` 为演示头，不是认证；默认只读访客。
