# RapideLoop Phase 5A：本地持久化与重启恢复

## 结论

Phase 5A 已完成。Node 服务现在把**演示状态**写入本地 JSON，并在重启后恢复：

- 地图 `maps`（含已发布版本、发布历史、`published` 中的 `twinFloor`）
- 草稿 `drafts`（含审批状态、提交/审批时间、绑定）
- 已发布版本（在 `maps[*].published` / `publishedVersion` 中）
- 导入记录 `imports`（原图、预览、分析结果、worker 结果与失败分类）
- 幂等记录 `idempotency`
- 既有配置 `settings` 与配置审计 `configAudit`（沿用原持久化文件）
- **明确不持久化**：`drill` 告警演练状态仍为进程内状态，重启后回到未开始；状态文件里也写入了 `persistence.drill: false` 作为显式声明

没有引入生产登录、数据库、多租户或服务端会话；没有改变现有 Node 权限、版本冲突、审批、发布、导出与幂等契约。Map server 仍然是权限和状态的权威。

## 实现

### 状态文件与 schema

- 默认：`output/S3/.runtime/governance.json`
- 覆盖：`--state <path>`
- 关闭：`--no-persist`
- `schemaVersion` 从 1 迁移为 2；读取时兼容 1（旧文件只含 settings/configAudit）。
- 写入格式：

```json
{
  "schemaVersion": 2,
  "updatedAt": "...",
  "persistence": {
    "maps": true,
    "drafts": true,
    "published": true,
    "imports": true,
    "idempotency": true,
    "settings": true,
    "configAudit": true,
    "drill": false
  },
  "settings": {},
  "configAudit": [],
  "maps": {},
  "drafts": {},
  "imports": {},
  "idempotency": []
}
```

### 导入二进制 sidecar

- 原图不再内嵌 JSON，写入 `<state 目录>/imports/<importId>.bin`；预览写入 `<importId>.preview`。
- 状态 JSON 的记录中保存相对路径 `bytesFile` / `previewFile`。恢复时重新读取为 Node `Buffer`，`/api/maps/imports/:id/image` 和 `/preview` 在重启后仍可访问。
- 导入 ID 是一次性的；sidecar 已存在时跳过重复写入，避免每次解析/发布重写大文件。
- 状态文件写入仍使用临时文件 + 原子 rename；二进制 sidecar 在 JSON 落盘前确保存在。
- 重启时若 sidecar 缺失，进程不会崩溃；记录带 `restoreWarning`，后续 UI/接口可显示原图缺失。

### 写入时机

- 上传（201、含幂等记录）
- 固定样例分析（成功、失败、人工校对状态）
- worker 识别完成（成功、失败；保留 worker 失败分类）
- 草稿保存
- 提交审批、管理员审批
- 发布、模拟并发发布
- 图档重置
- 配置保存（既有逻辑，保留写入失败回滚与重试）
- 幂等重放记录（上传/保存草稿/发布/配置）

### 契约保持

- 服务端角色判定、`X-Demo-Role`、`X-Demo-Visible`/范围可见性、403 的 `changed: false` / `preserved: true` 语义保持不变。
- 版本冲突、草稿保留、审批前不可发布、`Idempotency-Key` 重放仍由 Node 处理。
- 导出接口返回的版本、导航、`twinFloor`、绑定与原图版本在重启后保持一致。
- `POST /api/maps/reset` 仍重置地图/草稿/导入，同时保留 settings/configAudit/drill；重启后不回到脏的已发布状态之外的其他数据。
- 旧 `/legacy` 与 `/output/S3/` 静态页面保持可用。

### 启动脚本

- `start-demo.cjs` 默认不再传 `--no-persist`，启动后默认启用持久化。
- 仍支持 `node start-demo.cjs --no-persist` 做干净演示/测试。
- `worker` 仍由现有 startup 脚本/Docker Compose 启动方式负责，未改变 Python worker 的调用边界。
- 启动脚本优先使用项目 `.venv` 的 Python（如存在），也支持 `setup-demo.ps1` / `setup-demo.sh` 创建隔离环境。
- 已做实际重启验证：停止默认 `start-demo` 进程，重新执行 `node start-demo.cjs` 后，`GET /api/maps/registry` 返回 3F `publishedVersion=1`、`sourceLabel=通用识别导入`、`twinFloor.walls=162`、`draft=null`；默认状态文件在 `output/S3/.runtime/governance.json`。

## 验收

### 自动测试

| 测试 | 结果 | 证据 |
|---|---|---|
| `output/S3/check-persistence.cjs`（需要 worker 在线） | **25 checks 通过** | [`output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/report.json`](../../output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/report.json) |
| `output/S3/check-governance.cjs`（重启断言已更新） | 通过 | [`output/S3/evidence/governance-2026-12-22T10-45-50-482Z/report.json`](../../output/S3/evidence/governance-2026-12-22T10-45-50-482Z/report.json) |
| `frontend` Vitest | **20 tests 通过**（4 个文件） | `npm test` 本地输出 |
| 旧 API 回归 | 见 5C 最终回归记录 | `check-map` / `check-data` / `check-product` |

`check-persistence.cjs` 覆盖：

1. worker 在线检查
2. 上传 3F PNG → worker 识别（6 空间、2 电梯门）
3. 人工绑定 EL-1209 / EL-1210
4. 保存草稿 → 提交 → 地图管理员审批 → 发布 v1（含 `twinFloor` 162 面墙）
5. 发布后导出
6. 配置保存（defaultFloor=3F、reduceMotion=true）+ 审计
7. 开始演练（内存 active=true）
8. 状态文件 schema 2、字段与 sidecar 路径检查
9. 重启
10. 配置/审计恢复、演练回 false
11. 3F 发布版本、来源「通用识别导入」、`twinFloor`、草稿清空恢复
12. 导入原图 sidecar 恢复（sha256 与原 PNG 相同）
13. 导出 v1、门区绑定与空间数不变
14. 重启后上传幂等键重放返回同一 importId
15. 重启后发布幂等键重放返回同一 v1
16. 新前端主监控直接读取新发布的 3F（来源 chip 含「通用 CV/OCR 识别」与「坐标需确认」）
17. 3F 楼层与状态恢复，无页面异常

截图：`output/S3/evidence/persistence-2026-12-22T10-45-46-780Z/01-after-restart-3f.png`；重启前的状态 JSON 快照：`state-before-restart.json`。

### `check-governance` 重启断言更新

旧断言假定重启后草稿/导入为空。现改为：

- 配置和审计继续从同一文件恢复
- 4F 已审批草稿在重启后仍存在，且为 `approved`
- 该草稿关联的导入原图可以重新访问
- 4F 原有草稿的上传幂等键在重启后仍可重放
- 已发布版本仍为 `[1,1,0,0]`
- 重启后继续完成 3F 上传 → 分析 → 草稿 → 提交 → 审批 → 发布
- **活动中的演练不持久化**；重启后回到未开始

## 与旧实现的差异

- `/api/maps/registry` 在重启后不再回到“全空草稿”，而是回放服务端此前已经写入的状态。这是 5A 的目标。
- 测试必须使用临时 state 文件或在启动时加 `--no-persist`，避免互相污染；`check-phase1..4` 已在启动时对服务端地图做 reset，`check-persistence` / `check-governance` 使用独立临时文件。
- 旧 `start-demo` 默认是临时态；现在默认持久化。需要可复现干净演示时加 `--no-persist`。

## 状态文件默认路径

- 当前默认文件：`output/S3/.runtime/governance.json`
- 为保持旧用户迁移：旧 schema 1 文件仍可读取，写入时升级为 2；旧文件里的 settings/configAudit 保留。
- `.runtime/` 已在 `.gitignore` 中忽略；真实演示状态不应提交到 GitHub。

## 未做 / 边界

- 没有把演练状态持久化，也没有把“重启恢复的 drill active”做成服务端承诺；状态文件的 `persistence.drill` 为 false。
- 没有增加生产数据库、认证、服务端会话、多租户；这是产品演示而非落地后端。
- 低质量扫描件仍然需要人工校对；重启恢复不会改变识别结果的准确性。
- DXF/IFC 仍按 Phase 4 门控返回 415，而不是语义解析。
- worker 仍需单独启动；`check-persistence` 会在 worker 离线时明确失败，而不是默默回退到固定样例。
