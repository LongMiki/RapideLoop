# RapideLoop 60 秒产品介绍片 · 动效源文件

本目录不是产品演示站点，而是 **60 秒产品介绍片的确定性动效工程**。  
成片中的 UI 全部用 HTML/CSS/SVG 与 Three.js 重新搭建，没有使用产品部署截图或录屏。

## 成片

已作为 [v1.0.0 Release](https://github.com/LongMiki/RapideLoop/releases/tag/v1.0.0) 附件发布：

- 主片：`RapideLoop-60s-4K.mp4`
- 预览：`RapideLoop-60s-1080p.mp4`
- 封面：`RapideLoop-60s-poster.jpg`
- 本地临时输出：`out/RapideLoop-60s-4K.mp4`、`out/RapideLoop-60s-1080p.mp4`、`out/RapideLoop-60s-poster.jpg`
- 声音：`out/soundtrack.wav`（48kHz / 立体声）

规格：60 秒，16:9，30fps；主片 3840×2160，H.264 + AAC；无旁白。  
内容与时间码对应 `docs/宣发/RapideLoop-60s产品介绍片制作文件.md` 的 21 个镜头。

> 这是 v1 展示型成片。下一轮“动效驱动”重制请先读 [v2 动效重制交接](../docs/宣发/RapideLoop-60s产品介绍片-动效重制交接.md)；v2 不应直接沿用本目录的 21 镜时间线。

## 源文件

| 文件 | 作用 |
|---|---|
| `build-assets.mjs` | 从项目真实的 1F/2F 与已发布 3F 几何生成平面 SVG 与元数据 |
| `index.html` / `styles.css` | 1920×1080 舞台、纸张背景、21 个镜头的 UI 与图形 |
| `main.js` | GSAP 镜头时间线、每镜头动画、地图路线与标签 |
| `lib/tower.js` | 用 Three.js 重建的 1F/2F/3F 楼层体块与 3D 巡检路线 |
| `audio.py` | 原创合成：铺底、低音、玻璃音色、四级提示音与转场音效 |
| `render.cjs` | Playwright 逐帧截图（4K 通过 DPR=2） |
| `encode.py` | 用 bundled ffmpeg 合成 H.264 主片和 1080p 预览 |
| `serve.cjs` | 本地静态服务器（正确的字体、模块、SVG MIME） |

## 重建

需要 Node.js、Python 3.13、`numpy`、`scipy`、`imageio-ffmpeg` 与 Playwright，以及本机安装的 Microsoft Edge。

```powershell
python -m pip install imageio-ffmpeg numpy scipy
# 如未安装 Playwright，可通过 PLAYWRIGHT_MODULE 指向本机 playwright 模块路径
node video/serve.cjs
node video/render.cjs --dpr=2 --out=video/out/frames-4k
python video/audio.py
python video/encode.py
```

先运行 `build-assets.mjs` 可从项目数据重新生成 `assets/plans` 与 `assets/geometry.json`：

```powershell
node video/build-assets.mjs
```

## 数据与事实约束

- 3F：通用识别导入，整体置信度 0.85；两条候选梯门置信度均为 0.82；人工绑定 09/10 号客梯。
- 主告警：1F 03 号客梯，Ⅰ级困人告警；路线为 `入户门厅 → 5 单元候梯厅 → 03 号客梯`，标注 `示意路线 · ETA 待核验`。
- 当前流程：困人救援 4/5，当前阶段核验闭环；事件时间 09:32–09:49。
- 其他等级：07 号客梯 Ⅱ级夹人风险、01 号客梯 Ⅲ级电源异常、06 号客梯 Ⅳ级维保到期。
- 全部界面、图形和音乐均由本工程生成，没有引入参考视频的画面或音乐。

## 第三方资源

- 字体：Inter（SIL Open Font License），中文回退为 Microsoft YaHei。
- 3D：Three.js（MIT）。
- 时间线：GSAP（使用其标准免费许可），文件从上游 CDN 取得，详见上游许可。
