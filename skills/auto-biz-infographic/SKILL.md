---
name: auto-biz-infographic
description: 用 Remotion（React + SVG，60fps）制作深藏青×荧光黄绿×珊瑚橙风格的汽车商业复盘、车型爆款拆解与市场反转分析竖屏信息图短视频。沉淀自「吉利星愿连下三刀」「小米 YU7 硬刚 Model Y」「方程豹钛7」等实战成片，内置 10 大类共 50 套无框显示框架（支持跨期轮换零雷同）、Dim-to-Ignite 暗态点亮状态机、可部署品牌配置、Fish Audio drama-3 冷静分析配音与广播级微音效混音脚本、3:4 斜切海报封面生成器及一键 Remotion 工程脚手架。纯机械原理写实解说请用 3q-fx-video，纯实拍剪辑请用 ugc-auto-video。
---

# 汽车商业复盘信息图短视频（Remotion 60fps）

视觉基线：**深藏青体积光蓝图画布 `#070E21 → #0A1530 → #050B19` + 荧光黄绿（高饱和 `#D9FF4D` 或克制战术青柠 `#B8C975`，于 `src/theme.js` 按车型调性配置）+ 珊瑚橙 + 极光青**。采用 **Remotion（React + SVG）60 fps** 无框全幅矢量动画，专为「车型爆款复盘 / 竞品硬刚拆解 / 市场格局反转」打造。

## 先读文档

1. [视觉与组件规范](references/style.md)：色彩体系、可部署品牌署名、安全区坐标、自动防裁切双行大标题、无框画布规范。
2. [50 套显示框架选型手册](references/frameworks_50.md)：**10 大类 × 5 套 = 50 套**独立无框显示框架完整索引与跨期防雷同轮换策略。
3. [足帧与全轨音频量化规律](references/motion_audio_forensics.md)：**必读**——60fps 切镜密度（`4–8s/幕`、`1.5s/微事件`）、暗态预置→瞬间点亮（`useIgnite`）、`direct` 硬切为主、单一高光焦点及人声压限/微音效卡点量化标准。
4. [商业叙事模型](references/narrative.md)：爆款复盘叙事公式、信息密度与每镜切换节奏。
5. [实战样板拆解（星愿 & 小米 YU7 vs Model Y）](references/case_studies.md)：标杆成片的幕数、时长、转场演进与节奏参数对照。
6. [端到端制作与部署流程](references/pipeline.md)：从审稿前置、工程初始化、配音、音效混音、Remotion 渲染到 3:4 封面生成的完整命令。

## 核心硬性规范

> 工作区 `AGENTS.md` 中的**新视频先审文案**、事实与数据核验、实拍参考图生图（禁止车企官图与裸生）、单次 AI 示意声明、密钥安全及响度规范继续有效。右上角品牌署名通过 `project.config.json` 部署配置，不硬编码。

- **打破 PPT 方框（Full-Bleed 蓝图画布）**：全局连续深藏青体积光 × 建筑蓝图网格（`GlobalBackdrop`，背景纯净无浅色水印大字），主体直接浮于暗夜画布之上，严禁套用圆角灰框 PPT 模板。
- **快切硬切为主 + 暗态点亮（v2.1 标准）**：单幕控制在 `4–8 s`，`80%+` 切镜使用 `transition: "direct"` 零延迟硬切（其余少量使用 `whip_left` / `whip_right` / `slide_up` / `zoom_in`），幕内卡片默认暗藏青低对比预置，口播落点通过 `useIgnite` 瞬间点亮为单一高光焦点并附 `TapRipple` 波纹。
- **冷静分析配音 + 毫秒级物理微音效**：Fish Audio `drama-3` 冷静客观分析腔（`temperature≈0.58–0.62`、`top_p≈0.75–0.78`、`speed≈1.0–1.03`）；每句独立 `acompressor` 压限；切镜 `-40 ms` 叠加低通空气轻拂、卡片/数字点亮 `±0 ms` 叠加机械卡位闷击、全片 3 处核心爆点叠加低频下潜；人声高于 BGM 约 `18–21 dB`，成片响度 `-16 LUFS` / `TP ≤ -1.5 dBTP`。
- **商业格局收尾**：结尾顺势收在行业判断、商业余味或互动反问上（如 `closing_quote_spotlight` / `analytics_verdict_scale` / `closing_radar_poll`），**不强凑导购类“进店试驾不踩坑”套话**。
- **实拍参考图生图与单次 AI 声明**：实车衍生图须基于同款第三方非官方实拍生成（禁官图、禁裸生）；视频首次出现 AI 衍生画面右下角仅标一次 `画面为AI示意`；座舱/实景画面禁用突兀竖直扫描光标。

## 快速命令（Windows PowerShell）

> 注意：PowerShell 禁止直接执行 `.ps1` 时，统一使用 `npm.cmd` / `node_modules\.bin\remotion.cmd`；Python 统一调用本机 Python 3.12。

```powershell
$PY = "C:\Program Files\Python312\python.exe"
$S  = "d:\skill开发\.agents\skills\auto-biz-infographic\scripts"
$P  = "d:\skill开发\02_商业复盘_Remotion\<车型_商业复盘>"

# 1. 一键初始化 Remotion 商业复盘工程（自动探测复用本机共享 node_modules，或用 npm.cmd install）
& $PY "$S\new_project.py" "$P" --brand "3Q智能" --title "车型商业复盘"

# 2. 按 script.json 生成 Fish Audio drama-3 冷静分析配音与 timing.json（需环境变量 FISH_API_KEY）
& $PY "$S\make_voice.py" "$P" --script script.json

# 3. 广播级压限 + 毫秒级微音效 + BGM 混音（输出 public/audio/sound.m4a）
& $PY "$S\mix_audio.py" "$P" --bgm "<BGM路径>" --climax-scenes "2,5,15"

# 4. Remotion 实时预览 / 关键帧抽检 / 60fps 成片渲染
Set-Location "$P"
.\node_modules\.bin\remotion.cmd studio src/index.jsx
.\node_modules\.bin\remotion.cmd still src/index.jsx AutoBizVideo qa/check_01.png --frame=90
.\node_modules\.bin\remotion.cmd render src/index.jsx AutoBizVideo out/成片.mp4 --codec=h264 --crf=18

# 5. 生成 3:4 (1080x1440) 深藏青×荧光黄绿斜切大字海报封面
& $PY "$S\make_cover.py" --car "<hero车图>" --tag "核心战绩标签" --line1 "主标题第一行" --line2 "主标题第二行" --brand "3Q智能" --out "$P\publish\cover_3x4.jpg"
```

## 内置脚手架与组件清单

| 路径 | 用途 |
| :--- | :--- |
| `scripts/new_project.py` | 一键生成可运行的 Remotion 60fps 工程（支持 `--brand`、`--title`、`--shared-modules`） |
| `scripts/make_voice.py` | Fish Audio `drama-3` 冷静分析腔批量配音 + 自动断句生成 `timing.json` |
| `scripts/mix_audio.py` | 播客级 `acompressor` + 程序合成微音效（Whoosh / Detent / Sub-Impact）+ BGM 混音 + `-16 LUFS` |
| `scripts/make_cover.py` | 3:4 (`1080×1440`) 高反差深藏青×荧光黄绿斜切大字封面生成器 |
| `template/src/theme.js` | 深藏青×荧光黄绿设计令牌与弹簧阻尼常量 |
| `template/src/frameworks/` | **50 套零重复无框显示框架（10 大类 × 5 套）**：`cat01_growth` 至 `cat10_closing`、`shared.jsx`（含 `useBeat` / `useIgnite` / `TapRipple`）、`index.js`（`FrameworkRenderer`） |
| `template/src/components/GlobalBackdrop.jsx` | 全局连续 60fps 深藏青体积光 × 流动建筑蓝图网格背景 |
| `template/src/components/MotionShell.jsx` | 无框相机运镜外壳（支持 `direct` 零延迟硬切 + `whip_left`/`whip_right`/`slide_up`/`zoom_in` + 安全区顶栏 + 自适应标题 + 单行字幕） |
