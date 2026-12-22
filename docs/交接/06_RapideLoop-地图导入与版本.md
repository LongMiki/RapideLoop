# RapideLoop 地图导入与版本（第 4 步）

本轮实现提示词第 4 步的可运行切片：用固定样例走通选范围、PDF/PNG 校验、模拟上传进度、分析、人工校对、同源坐标、梯门绑定、草稿、审批、发布、冲突恢复与导出。发布与导出由本地 Node 地图服务承载，不是仅有前端状态的演示。第 3 步告警与救援仍未实施。第 5 步在此之上补充了角色守卫、配置审计、演练和重启复验，见[第 5 步权限、配置审计与验收](07_RapideLoop-权限配置与验收.md)。

## 运行与复验

从项目根目录启动 Node 地图服务：

```powershell
node output/S3/product/map-server.cjs
```

服务默认监听 `127.0.0.1:4173`，同时提供静态页面与 `/api/maps`。打开 [监控首页](http://127.0.0.1:4173/output/S3/#/monitor)，点击顶部「导入楼宇地图」或「12 号楼 / 楼宇地图」；系统设置里的「导入图档」同样进入该流程。可用 `--port 4180` 临时切换端口。

复验命令：

```powershell
node output/S3/check-map.cjs
node output/S3/check-data.cjs
node output/S3/check-product.cjs
node output/S3/check.cjs
node output/S3/check-s4.cjs
```

`check-map.cjs` 会在临时端口自行启动地图服务，不依赖 4173；它同时验证 API 和浏览器。其余新版页面检查使用已启动的 4173 服务。仅用 `python -m http.server` 可以查看静态页面，但没有图档 API，导入面板会显示服务不可用并给出 Node 启动命令。旧离线 S4 入口仍直接用 Edge 打开 `index.html`。

## 改动文件

| 位置 | 本轮变化 |
| --- | --- |
| [product/map-server.cjs](../../output/S3/product/map-server.cjs) | 新增本地 HTTP 地图服务；静态文件、图档上传/分析、草稿、提交审批、审批、发布版本守卫、发布幂等、导出、演示并发与重置 |
| [product/map-parser.cjs](../../output/S3/product/map-parser.cjs) | 可替换的固定样例解析适配器；返回结构、梯门点位、归一化坐标与失败类型 |
| [product/map-import.js](../../output/S3/product/map-import.js) | 新增导入面板状态机、模拟上传进度与中断重试、人工标记/定位、设备绑定、审批与发布操作、导出与同源坐标预览 |
| [product/shell.css](../../output/S3/product/shell.css) | 596px 导入面板、步骤条、文件/样例、进度、状态、平面/示意立体/标记、点位与绑定的样式 |
| [product/start.js](../../output/S3/product/start.js) | 接入导入入口与动作；后台与监控恢复逻辑保持不变；修复下载链接导致面板误关闭 |
| [product/shell.js](../../output/S3/product/shell.js) | `showPanel` 支持面板类型，保留原有门店/弹窗尺寸与关闭行为 |
| [boot.js](../../output/S3/boot.js) | 新入口加载 `product/map-import.js` |
| [product/samples/](../../output/S3/product/samples) | 新增固定的 PNG/PDF 正常样例、识别失败样例、点位缺失样例与不支持文件样例 |
| [check-map.cjs](../../output/S3/check-map.cjs) | 新增 API 与浏览器回归；覆盖幂等、版本冲突、权限、保留草稿/旧版、导出与坐标 |
| [README.md](../../output/S3/README.md) | 启动命令切换为 Node 地图服务，并补导入流程入口与测试命令 |

## 固定样例与解析适配器

[product/map-parser.cjs](../../output/S3/product/map-parser.cjs) 明确是 `fixed-sample-v1`。服务端只依赖它的 `analyze(file)` 返回 `ok`、`recognition_failed` 或 `points_missing`；未来接入真实 PDF/PNG 解析时替换该适配器，不需要改上传、草稿、审批、发布和导出协议。

| 样例 | 结果 |
| --- | --- |
| 正常 PNG / 正常 PDF | 识别公共连廊、候梯厅与 2 个梯门点位；PDF 使用固定预览图 |
| 识别失败 | 上传成功但分析返回 `RECOGNITION_FAILED`，仍可进入手工校对 |
| 点位缺失 | 返回 `POINTS_MISSING`，保留结构结果但无点位，可手工标记 |
| 不支持文件 | `.txt` 内容和错误扩展名被客户端与服务端分别拦截，返回 `UNSUPPORTED_FILE` |

上传进度为页面内模拟进度；完成模拟后才向本地服务提交实际字节。中断由「中断上传」触发，中断后保留所选文件、范围、旧草稿与旧发布版；重试复用同一上传幂等键。解析器对任意非固定样例的有效文件返回识别失败并保留手工校对入口，这是本轮的适配器边界。

## 导入状态与错误恢复

面板状态包含：范围、选择/校验文件、上传、分析、人工校对、草稿、待审批、已批准、发布确认、已发布、导出预览，以及对应的失败状态。服务端与页面共同守卫以下情形：

| 错误 | 触发 | 保留与恢复 |
| --- | --- | --- |
| 不支持文件 `UNSUPPORTED_FILE` | 非 PDF/PNG、扩展名与内容类型不符或文件签名无效 | 保留范围，重新选图 |
| 上传中断 `UPLOAD_INTERRUPTED` | 上传中被用户中断或客户端读取失败 | 保留同一样例与范围，可重试；旧版本不变 |
| 识别失败 `RECOGNITION_FAILED` | 固定解析器无法识别结构 | 保留上传图和范围，可重新分析或手工校对 |
| 点位缺失 `POINTS_MISSING` | 分析没有梯门点位，或保存草稿时没有点位 | 进入标记模式补点；服务端拒绝无点位草稿 |
| 无权限 `FORBIDDEN` | 值班调度尝试审批或发布 | 服务端返回 403；草稿和已发布版保留，可切回演示管理员重试 |
| 版本冲突 `VERSION_CONFLICT` | 发布请求的 baseVersion 与当前发布版不一致，或草稿基于旧版本 | 服务端不覆盖任何版本；旧发布版与草稿保留，管理员复核并重新保存/提交/审批后可重试 |

草稿保存还要求每个点位绑定同楼层设备；重复绑定、跨楼层绑定和无点位由服务端拒绝。错误显示使用中性容器与说明文字，不使用一级告警红；审批与发布由地图管理员身份执行。

## 版本、幂等与原图/坐标

发布请求以路径中的 `buildingId`、`floorId` 和请求体 `baseVersion` 做前置校验；服务端再校验当前发布版、草稿审批状态、坐标配置、原图版本、点位和设备绑定。`Idempotency-Key` 必须携带：

- 相同幂等键、相同请求体重复提交，返回同一响应且只升版一次（`replayed: true`）。
- 相同幂等键、不同请求体返回 `IDEMPOTENCY_CONFLICT`。
- 上传同样支持幂等键，重复上传返回同一 `importId`。
- 同一幂等键的发布重放优先级高于草稿已清理后的检查，但在管理员身份校验之后。

草稿和已发布记录分别保存 `imageVersion`（原图字节 SHA-256 前 12 位）、`coordinateSystem`（归一化，左上原点，1600×900 固定样例）、形状、点位、设备绑定和审批标识。楼层坐标是 `u,v ∈ [0,1]`；平面、示意立体和标记共用同一组 `doors` 与同一坐标系统，不分别计算点位。界面同时给出平面/示意立体/标记切换、点击新增、重定位与 u/v 数值输入。

## 路线和定位边界

本轮没有真实路线连通性、设备定位或人员位置数据。每个草稿和发布版都写入：

```json
{
  "status": "pending_verification",
  "validRoute": false,
  "etaMinutes": null,
  "routeConclusion": null,
  "display": "路线与 ETA 待核验"
}
```

页面只展示楼层示意坐标并给出待核验说明，不渲染路线结论或 ETA。导出包保留该空值，不写估算分钟数。

## 发布可视范围与主监控

本轮发布落在图档注册表中，可由「12 号楼 / 楼宇地图」入口回看已发布版本、继续导入新版本和导出。**主监控首页继续只挂真实 1F/2F 演示图**，不因为导入固定样例而改变主地图、`publishedMapFloors` 或当班告警队列，避免用固定样例冒充真实楼层图。发布后的值仍可在图档入口与导出中核对。这个边界与第 2 步「仅把真实 1F/2F 演示图挂到发布地图」保持一致。

## 实际检查结果

| 命令 | 结果 |
| --- | --- |
| `node output/S3/check-map.cjs` | 11 组 API 断言、13 组浏览器断言通过；17 张截图；0 页面异常 |
| `node output/S3/check-data.cjs` | 4 组 selector/适配器、11 组浏览器断言通过 |
| `node output/S3/check-product.cjs` | 6 组、24 张页面主题截图通过 |
| `node output/S3/check.cjs` | 原离线业务 Demo 8 组通过 |
| `node output/S3/check-s4.cjs` | 原 S4 11 项通过 |

本轮证据：

- [地图导入断言报告](../../output/S3/evidence/map-import-2026-12-21T14-41-45-484Z/report.json) · [17 张流程截图](../../output/S3/evidence/map-import-2026-12-21T14-41-45-484Z)
- [第 2 步数据与后台报告](../../output/S3/evidence/data-admin-2026-12-21T14-40-42-163Z/report.json)
- [页面与主题回归报告](../../output/S3/evidence/product-shell/report.json)
- [原 S3 回归报告](../../output/S3/evidence/2026-12-21T14-40-56-349Z/report.json)
- [原 S4 回归报告](../../output/S3/evidence/S4-2026-12-21T14-41-05-860Z/report.json)

`check-map` 的浏览器断言覆盖：完整导入、平面/示意立体/标记坐标一致性、标记新增/删除、绑定与草稿、提交审批、值班无权限、模拟并发版本冲突、复核后重新审批并发布 v2、导出预览与下载、主监控仍只挂 1F/2F、识别失败/点位缺失/不支持文件/上传中断及重试、刷新后继续已有草稿且新上传失败仍保留旧草稿、切楼和打开后台后恢复 2F/EL-1207/值守备注。

## 已知边界

- 身份通过客户端 `X-Demo-Role` 在演示面板中切换，不是实际登录鉴权；生产接入时必须替换为服务端会话与授权。服务端仍有真正的审批/发布权限守卫，值班直接请求也会被拒绝。第 5 步扩展为只读访客、值班调度、地图管理员三种演示身份。
- 地图、草稿和发布版本状态保存在内存中，重启后回到初始 12 号楼 1F/2F 已发布、3F/4F 待发布；第 5 步仅把园区配置与配置审计持久化到状态文件，地图持久化仍属于后续阶段。
- 当前设备契约只覆盖云栖园区 12 号楼，因此构建选择器只有一个可用楼宇；建图代码按 `buildingId + floorId` 隔离，接入其他楼宇设备资产后可直接扩展。
- 固定样例解析器不解析任意 PDF/PNG 的真实结构；任意有效文件会进入识别失败/手工校对路径，替换 `map-parser.cjs` 即可接入真实解析。
- 主监控真实 1F/2F 地图不因导入样例而替换，已在「发布可视范围」中说明；图档入口和导出可访问本轮发布记录。
- 路线连通性、设备定位、人员位置和 ETA 仍未接入，保持 `pending_verification`；告警送达/四级提示/救援闭环属于尚未实施的提示词第 3 步。
