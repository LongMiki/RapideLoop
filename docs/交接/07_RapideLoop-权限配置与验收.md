# RapideLoop 权限、配置审计与验收（第 5 步）

第 5 步在图档 API 基础上补齐三件事：

1. 权限页的只读访客、值班调度、地图管理员三种演示身份，以及可见范围和服务端动作守卫。
2. 系统设置的园区配置保存、操作人/园区/前后值/时间审计、取消、失败保留与重试。
3. 独立的告警演练状态，以及重启后复验配置保留与典型图档链路。

浏览器回归使用 Edge 160.0.4443.27 与 Playwright；未新增构建依赖。

## 运行与复验

从项目根目录启动最终演示服务：

```powershell
node output/S3/product/map-server.cjs
```

默认监听 `127.0.0.1:4173`，同时提供静态页面与 `/api`。打开 [室内监控](http://127.0.0.1:4173/output/S3/#/monitor)，从右上菜单进入 [权限管理](http://127.0.0.1:4173/output/S3/#/permissions) 与 [系统设置](http://127.0.0.1:4173/output/S3/#/settings)。

常用参数：

```powershell
node output/S3/product/map-server.cjs --port 4180
node output/S3/product/map-server.cjs --port 4180 --state D:\tmp\rapideloop-governance.json
node output/S3/product/map-server.cjs --port 4180 --no-persist
```

默认状态文件为 `output/S3/.runtime/governance.json`，保存园区配置与配置审计；目录不存在时在首次保存时创建。`--state` 指定其他路径，`--no-persist` 只把配置与审计保存在本次进程内。

复验命令：

```powershell
node output/S3/check-governance.cjs
node output/S3/check-map.cjs
node output/S3/check-data.cjs
node output/S3/check-product.cjs
node output/S3/check.cjs
node output/S3/check-s4.cjs
```

`check-governance` 与 `check-map` 各自启动临时服务和浏览器上下文，不依赖 4173。`check-governance` 用临时 `stateFile` 完成“保存、关闭、重新监听、重启后复验”。`check-data` 与 `check-product` 使用 4173 或 `RAPIDELOOP_URL`；`check.cjs` 与 `check-s4.cjs` 保留原离线 Demo 回归。

## 角色与可见范围

权限页与图档面板使用同一组身份映射；服务端不信任界面，只按请求头 `X-Demo-Role` 判定。`viewer`/`duty`/`map-admin` 之外的缺失或未知值按 `viewer` 处理。

| 演示身份 | 请求头值 | 操作人 | 页面可见范围 | 允许动作 | 受限动作 |
| --- | --- | --- | --- | --- | --- |
| 只读访客 | `viewer` | 林可 | 监控、设备、日志、分析、已发布图档、配置与审计只读 | 查看、查询、筛选、分页、查看配置审计、查看演练状态 | 上传、分析、草稿、提交、审批、发布、重置、保存配置、启动/结束演练 |
| 值班调度 | `duty` | 许知夏 | 以上全部，加图档草稿、导入、配置保存、告警演练 | 上传/分析、草稿、提交、保存配置、演练 | 审批、发布、管理重置 |
| 地图管理员 | `map-admin` | 周屿 | 全部页面、图档、配置、审计、演练 | 值班全部动作，加审批、发布、发布前置校验、重置 | 无（仍受版本、审批、坐标、绑定与幂等校验） |

可见范围不是只在权限页写文案：

- 图档注册表 `GET /api/maps/registry` 对只读访客将 `draft` 返回为 `null`；值班与管理员可看到草稿。
- 图档面板对只读访客隐藏“下一步/新建导入/继续草稿”，只保留“查看已发布”。
- 系统设置对只读访客禁用全部配置字段，隐藏保存按钮，并显示只读说明；配置审计仍可读。
- 权限页的“演示身份”切换会同步更新顶栏账号、侧栏操作人和当前可见范围。图档面板的演示身份切换在跨越只读身份时重新读取注册表，并在放弃未保存编辑时给出提示。

注意：`X-Demo-Role` 是本地演示开关，不是登录凭据。生产接入必须替换为真实服务端会话与授权，再保留同一组动作守卫语义。

## 服务端动作守卫

`product/map-server.cjs` 用统一的能力表守卫所有会写入的接口。界面隐藏按钮只是第一层，直接向服务端发请求仍会被拒绝。

| 接口或动作 | 能力 | 允许身份 |
| --- | --- | --- |
| `POST /api/maps/:buildingId/:floorId/imports` | `upload` | 值班、管理员 |
| `POST /api/maps/imports/:importId/analyze` | `analyze` | 值班、管理员 |
| `PUT /api/maps/:buildingId/:floorId/draft` | `editDraft` | 值班、管理员 |
| `POST /api/maps/:buildingId/:floorId/draft/submit` | `submitApproval` | 值班、管理员 |
| `POST /api/maps/:buildingId/:floorId/draft/approve` | `approve` | 仅管理员 |
| `POST /api/maps/:buildingId/:floorId/publish` | `publish` | 仅管理员 |
| `POST /api/maps/:buildingId/:floorId/simulate-publish` | `admin` | 仅管理员 |
| `POST /api/maps/reset` | `admin` | 仅管理员 |
| `PUT /api/settings` | `saveSettings` | 值班、管理员 |
| `POST /api/drill/start`、`POST /api/drill/stop` | `drill` | 值班、管理员 |

守卫发生在写操作之前。未授权请求返回 `403 FORBIDDEN`，并说明当前身份、所需角色、动作范围和“数据未改变”；例如值班尝试发布已审批草稿：

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "当前身份（值班调度）无权发布地图；仅地图管理员可执行发布。",
    "details": {
      "action": "publish",
      "currentRole": "duty",
      "currentRoleLabel": "值班调度",
      "currentActor": "许知夏",
      "requiredRoleIds": ["map-admin"],
      "requiredRoles": ["地图管理员"],
      "scope": { "buildingId": "12", "floorId": "4F" },
      "changed": false,
      "preserved": true
    }
  }
}
```

权限页的“验证发布守卫”调用 `POST /api/maps/12/3F/publish/check`：有权限返回 `allowed:true, changed:false`，无权限返回同样的 403 解释；它不创建草稿、不发布、不升版。真正的发布仍要经过 `buildingId + floorId + baseVersion`、审批状态、坐标与原图版本、点位/设备绑定和 `Idempotency-Key` 校验。

## 配置保存与审计

系统设置提供四项可保存配置：值班默认楼层、告警提示音、减少动态效果、超时自动归档（小时）。服务端接口：

- `GET /api/settings`：返回园区、当前配置、配置审计、演练状态、当前操作人与权限布尔值。
- `PUT /api/settings`：请求体为 `{ "values": { ... } }`，支持部分字段并校验；可带 `Idempotency-Key`。

每次有效变更写入一条审计，记录：

- `actorName`、`actorRole`、`actorRoleLabel`（由服务端角色映射确定，不接受客户端伪造操作人）
- `parkId`、`parkName`、`park`（云栖园区）
- `before`、`after` 完整配置与 `changedKeys`
- ISO 时间 `at`

例：值班把默认楼层从 1F 改为 2F 时，审计中会同时出现 `before.defaultFloor: "1F"`、`after.defaultFloor: "2F"` 和 `changedKeys: ["defaultFloor"]`。界面以“操作人 · 角色 / 园区 / 变更前后 / 时间”显示。

保存交互：

- 取消编辑只恢复已生效值，不调用保存接口，不产生审计。
- 点击保存后客户端生成一个稳定幂等键；网络失败时保留表单与已生效配置，按钮变为“重试保存”，重试复用幂等键。
- 服务端相同幂等键与相同请求体重放返回原结果，不重复追加审计；相同幂等键、不同请求体返回 `409 IDEMPOTENCY_CONFLICT`。
- 客户端拦截非法值（如 0 小时），服务端也返回 `INVALID_SETTINGS`；失败不修改已生效配置。
- 配置与审计持久化到 `--state` 指定的 JSON 文件（默认 `.runtime/governance.json`）。最多保留最近 50 条审计。

## 演练状态独立

系统设置提供“告警演练”说明与“开始演练/结束演练”，状态来自独立接口：

- `GET /api/drill`
- `POST /api/drill/start`
- `POST /api/drill/stop`

演练对象只包含 `active`、模式、开始/结束时间与操作人。开始或结束演练不会写入园区配置、配置审计、图档草稿、发布版本或设备/日志契约数据。演练状态只保存在进程内，重启后复位为未开始；这不是配置或审计的丢失。

四级演练面板用于核对提示级别边界（一级二次确认、二级可直接收起、三级非模态不抢焦点、四级静音），它是提示预览，不是第 3 步的真实告警派单/救援闭环。

## 重启与典型演示

`check-governance.cjs` 的实际重启断言：

1. 用临时状态文件启动服务，保存值班与管理员两次配置，产生审计；停掉服务。
2. 用同一状态文件重新启动。配置与两条审计保留；图档注册表回到初始状态（1F/2F 已发布 v1、3F/4F 待发布、无草稿、无 4F 已审批草稿）；演练为未开始。
3. 在新进程重新走通“上传 → 分析 → 手工坐标/绑定 → 保存草稿 → 提交 → 管理员审批 → 发布 v1 → 导出”，步骤与第 4 步一致。

`check-map.cjs` 每次运行都自行启动全新地图服务，完整重走 PDF/PNG 导入、上传中断、识别失败、点位缺失、版本冲突、草稿保留和最终发布链路。因此“重启后典型演示”同时有：
- 状态保留与重启接口证据：`check-governance` 报告；
- 全新进程下的完整导入/冲突/导出证据：`check-map` 报告。

地图与草稿目前仍是进程内状态；重启后回到初始图档样本。配置与审计是第 5 步新增的持久化范围，不应把地图发布记录误认为已持久化。

## 改动文件

| 文件 | 本轮变化 |
| --- | --- |
| [product/map-server.cjs](../../output/S3/product/map-server.cjs) | 三角色/能力表、统一 403 细节、发布守卫检查、配置与审计持久化、演练接口、图档注册表按角色过滤草稿 |
| [product/governance.js](../../output/S3/product/governance.js) | 设置配置表单、取消/失败/重试、审计列表、演练卡片与面板、发布权限探针 |
| [product/shell.js](../../output/S3/product/shell.js) | 全局演示身份、操作人映射、可见范围与能力布尔值 |
| [product/admin.js](../../output/S3/product/admin.js) | 权限页三种身份、可见范围卡片、矩阵与服务器守卫入口；设置页接入 Governance |
| [product/map-import.js](../../output/S3/product/map-import.js) | 只读访客图档范围、跨越只读身份时重读注册表、演示身份同步顶栏 |
| [product/start.js](../../output/S3/product/start.js) | 全局身份切换、治理动作合并、输入/变更监听、启动时读取配置 |
| [product/shell.css](../../output/S3/product/shell.css) | 权限卡片、矩阵、配置表单、审计条目、演练面板与只读状态样式 |
| [boot.js](../../output/S3/boot.js) | 载入 `product/governance.js` |
| [check-governance.cjs](../../output/S3/check-governance.cjs) | 新增角色、配置审计、演练、只读范围与重启回归 |
| [check-product.cjs](../../output/S3/check-product.cjs) | Tab 顺序纳入 select；权限测试改为发布守卫探针并等待异步面板 |
| [check-map.cjs](../../output/S3/check-map.cjs) | 适配新的 403 发布文案；继续覆盖中断、冲突与完整导入 |
| [README.md](../../output/S3/README.md) | 补充第 5 步入口、状态文件、身份与复验命令 |

## 自动化断言与最终证据

| 命令 | 最终结果 |
| --- | --- |
| `node output/S3/check-governance.cjs` | 9 组 API、6 组浏览器断言通过；11 张截图；0 页面异常 |
| `node output/S3/check-map.cjs` | 11 组 API、13 组浏览器断言通过；17 张截图；0 页面异常 |
| `node output/S3/check-data.cjs` | 4 组 selector/适配器、11 组浏览器断言通过；12 张截图；0 页面异常 |
| `node output/S3/check-product.cjs` | 6 组页面/主题断言通过；24 张截图；0 页面异常 |
| `node output/S3/check.cjs` | 原离线 S3 8 组通过 |
| `node output/S3/check-s4.cjs` | 原 S4 11 项通过 |

第 5 步证据：

- [权限/配置/演练/重启报告](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/report.json)
- [权限/配置/演练/重启全部截图](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z)
- [完整图档导入、中断、冲突与版本证据](../../output/S3/evidence/map-import-2026-12-22T03-28-57-556Z/report.json)
- [数据与后台回归报告](../../output/S3/evidence/data-admin-2026-12-22T03-28-51-729Z/report.json)
- [页面与主题回归报告](../../output/S3/evidence/product-shell/report.json)
- [离线 S3 回归报告](../../output/S3/evidence/2026-12-22T03-29-21-251Z/report.json)
- [离线 S4 回归报告](../../output/S3/evidence/S4-2026-12-22T03-29-31-378Z/report.json)

第 5 步关键截图：

- [值班身份与可见范围](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/permissions-duty.png)
- [只读访客身份](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/permissions-viewer.png)
- [地图管理员身份](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/permissions-admin.png)
- [值班尝试发布的解释面板](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/publish-guard-denied.png)
- [管理员发布守卫探针通过](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/publish-guard-allowed.png)
- [只读访客的系统设置](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/settings-viewer-readonly.png)
- [保存失败后的表单与重试入口](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/settings-save-failure.png)
- [保存成功与审计记录](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/settings-audit-saved.png)
- [演练进行中面板](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/drill-active.png)
- [只读访客图档范围：可查看已发布、不能编辑](../../output/S3/evidence/governance-2026-12-22T03-29-16-798Z/viewer-map-readonly.png)

## 验收表

| 验收点 | 结果 | 证据 |
| --- | --- | --- |
| 权限页可见只读访客、值班调度、地图管理员的可见范围与操作边界 | 通过。3 个身份卡、8 行能力矩阵、当前身份高亮 | 权限页截图与报告；浏览器 6 组 |
| 切换身份后顶栏、侧栏、系统设置与图档范围同步 | 通过。只读身份禁用配置、隐藏图档编辑入口；值班/管理员可编辑 | `settings-viewer-readonly.png`、`viewer-map-readonly.png` |
| 只读访客看不到图档草稿 | 通过。服务端注册表返回 `draft:null`，浏览器范围同样隐藏 | `check-governance` API 断言 |
| 服务端动作守卫覆盖上传、分析、草稿、提交、审批、发布、重置、配置、演练 | 通过。直接请求返回 403，不依赖界面隐藏 | `check-governance` API 断言；`check-map` API 断言 |
| 未授权发布返回可解释结果且不改变数据 | 通过。值班/访客 403，含当前身份、所需角色、`changed:false`、`preserved:true`；已审批草稿与版本未变 | `publish-guard-denied.png`；`check-governance` |
| 发布前置校验与幂等仍有效 | 通过。`buildingId/floorId/baseVersion`、审批、坐标、绑定和幂等键均在角色守卫之后继续校验 | `check-map` 11 组 API |
| 配置保存记录操作人、园区、变更前后与时间 | 通过。值班和管理员的审计分别记录操作人；含园区与完整 before/after | `settings-audit-saved.png`；API 断言 |
| 取消或保存失败保留已生效配置，失败可调整后重试 | 通过。取消恢复、失败表单保留、重试成功后才写入；失败没有新审计 | `settings-save-failure.png`；浏览器断言 |
| 演练状态独立 | 通过。开始/结束不改变配置、审计、图档与设备/日志契约 | `drill-active.png`；API/浏览器断言 |
| 重启后配置与审计保留，演练复位，地图样本复位 | 通过。同一状态文件重新监听后核对配置、审计、地图初值与演练 | `check-governance` 重启组 |
| 重启后重走典型图档链路 | 通过。上传、分析、草稿、提交、审批、发布 v1、导出全部成功 | `check-governance` 第 9 组 API；`check-map` 完整链路 |
| 导入中断、不支持文件、识别失败、点位缺失与版本冲突 | 通过。中断可重试；失败保留草稿和旧发布版；冲突后管理员复核可发布 | `check-map` 报告与 17 张截图；关联 `MAP-01`、`MAP-02` |
| 既有数据、分页、分析、主题和键盘回归 | 通过。ASSET/AUDIT/ANA 相关浏览器断言继续通过 | `check-data`、`check-product`、`check.cjs`、`check-s4` 报告 |

## 未接入清单

以下内容没有在本轮伪装成已实现；后续优先级、增量顺序和验收项见[增量优化与进一步开发总清单](09_RapideLoop-增量优化与进一步开发总清单.md)；演示版技术栈、任意 PNG/多层真 3D 与平面/立体切换方案见[演示版技术栈与图档识别方案](10_RapideLoop-演示版技术栈与图档识别方案.md)；更远期的技术预研见[数字孪生交互重构与图档自动化方案](08_RapideLoop-数字孪生交互重构与图档自动化方案.md)。

- 真实登录、会话、组织账号与权限管理后台；当前身份是演示请求头 `X-Demo-Role`，不是安全认证。
- 地图、草稿、已发布版本、导入记录与幂等键的持久化；它们仍是进程内状态。第 5 步只持久化园区配置与配置审计。
- 演练状态的持久化与真实告警演练配置；当前是进程内独立的四级提示预览。
- 第 3 步的告警送达、四级提示、派单、语音联络、接管与救援状态闭环；本轮只保留原当班告警只读队列和演练预览。
- 真实 PDF/PNG 图档解析器；当前是 `fixed-sample-v1` 固定样例适配器，任意有效文件会进入识别失败/手工校对路径。
- 真实上传进度、对象存储与断点续传；上传进度为本地适配器模拟，真实字节最终提交到本地服务。
- 真实路线连通性、设备定位、人员位置与 ETA；图档和导出保持 `pending_verification`、`validRoute:false`、`etaMinutes:null`，不输出路线结论。
- 多园区/多楼宇资产接入；契约只覆盖云栖园区 12 号楼，图档和守卫已按 `buildingId + floorId` 隔离，接入其他楼宇需补设备与楼层数据。
- 主监控挂载导入的固定样例楼层图；主监控继续只挂真实 1F/2F 演示图，导入结果只在图档入口与导出中查看。
- 设备、日志、分析的写接口或真实数据库；当前数据页是契约驱动的只读查询/筛选/分页与错误注入演示，因此没有对应的设备/日志写守卫。
- 配置审计的导出、分页、按园区/操作人检索与保留策略；当前最多展示最近 50 条，并提供时间、操作人、园区、前后值与变更键。
- 并发用户之间的实时协作、跨标签写入协调与服务端事务数据库；本轮有幂等键与版本守卫，但不等于多用户并发编辑系统。
- 真实浏览器生产级性能、无障碍全量审计与移动端验收；本轮保持既有页面/主题回归和固定视口检查。
