# 端到端制作与部署流程（Pipeline）

## 阶段 1：选题核查与文案审稿（强制前置）
1. 核实车型销量、指导价/限时价、核心竞品、技术配置与公开报道来源。
2. 按 [narrative.md](narrative.md) 与 [case_studies.md](case_studies.md) 撰写完整口播稿，拆分为 `12–17` 幕（单幕 `4–8 s`），提交用户审阅；**获用户明确认可后**进入下一阶段。

## 阶段 2：一键初始化 Remotion 工程
```powershell
$PY = "C:\Program Files\Python312\python.exe"
$S  = "d:\skill开发\.agents\skills\auto-biz-infographic\scripts"
$P  = "d:\skill开发\02_商业复盘_Remotion\<项目目录名>"
& $PY "$S\new_project.py" "$P" --brand "3Q智能" --title "<视频标题>"
```
- 脚本自动复制 `template/`（含 50 套无框显示框架 + 升级版 `MotionShell.jsx`），写入 `project.config.json`。
- 若本机存在共享 `node_modules`（可通过 `--shared-modules` 或环境变量 `REMOTION_SHARED_MODULES` 指定），会自动建立目录联接免重复下载；否则进入 `$P` 运行 `npm.cmd install`。

## 阶段 3：准备实车衍生素材
- 收集同款同版本第三方非官方实拍作为参考，通过图生图生成干净的透明底轻插画/暗棚精绘车图，放入 `$P\public\assets\`（严禁使用车企官图或裸生图）。
- 在 `src/scenes.json` 中通过 `"asset": "assets/car_main.png"` 引用。

## 阶段 4：配音与句级时间轴生成（`make_voice.py`）
在工程目录编写 `script.json`（每项包含 `index`、`subtitle`、`tts`、`direction`、`pause`）：
```json
[
  {
    "index": 0,
    "subtitle": "以前6万多买纯电小车，大家默认就是前驱、板悬、勉强买菜代步。",
    "tts": "以前6万多买纯电小车，大家默认就是前驱、板悬、勉强买菜代步。",
    "direction": "calm, composed, steady analytical narrator, relaxed everyday observation",
    "pause": 0.28
  }
]
```
运行配音脚本（需配置环境变量 `FISH_API_KEY`）：
```powershell
python "$S\make_voice.py" "$P" --script script.json
```
脚本自动并行调用 Fish Audio `drama-3`（`temperature=0.58`、`top_p=0.75`、`speed=1.03`）、裁剪首尾静音、按中文标点自动折行（≤18 字/行）并输出 `timing.json`。

## 阶段 5：编排 `src/scenes.json` 并混音（`mix_audio.py`）
1. 对照 [frameworks_50.md](frameworks_50.md) 为每一幕选择不重复的 `framework` 与 `data`，对齐 `timing.json` 的 `startSec`、`endSec`、`cues` 与 `cuesSec`（卡片/数字点亮拍点）。
2. 执行广播级压限与微音效混音：
```powershell
python "$S\mix_audio.py" "$P" --bgm "<BGM音频路径>" --climax-scenes "2,5,15"
```
输出 `$P\public\audio\sound.m4a`（`-16 LUFS`、`TP ≤ -1.5 dBTP`、切镜 `-40 ms` 空气轻拂、点亮 `0 ms` 机械卡位、3 处爆点低频下潜）。

## 阶段 6：Remotion 预览、抽帧质检与成片导出
```powershell
cd "$P"
# 实时预览
.\node_modules\.bin\remotion.cmd studio src/index.jsx

# 关键帧抽检（核对标题防溢出、顶栏安全区、点亮状态）
.\node_modules\.bin\remotion.cmd still src/index.jsx AutoBizVideo qa/check_01.png --frame=90

# 导出 1080x1920 60fps H.264 成片
.\node_modules\.bin\remotion.cmd render src/index.jsx AutoBizVideo out/成片.mp4 --codec=h264 --crf=18
```

## 阶段 7：生成 3:4 封面海报（`make_cover.py`）
```powershell
python "$S\make_cover.py" `
  --car "<深色棚拍实车图路径>" `
  --tag "6万多月销 5万+ · 反超 Model Y" `
  --line1 "星愿连下三刀" `
  --line2 "改写小车规则" `
  --brand "3Q智能" `
  --out "$P\publish\cover_3x4.jpg"
```

## 阶段 8：交付验收清单
- [ ] 全片单幕时长集中在 `4–8 s`，无长标题右侧溢出或裁切；
- [ ] 顶部 `112 px` 安全区净空，左上黄绿眉标与右上品牌胶囊水平居中对齐；
- [ ] 底部无自制进度条/章节条，单行居中字幕与人声严丝合缝；
- [ ] 仅在首次 AI 衍生画面右下角标一次 `画面为AI示意`；
- [ ] 人声压限平稳（LRA 低）、微音效卡点精准、无破音刺耳感。
