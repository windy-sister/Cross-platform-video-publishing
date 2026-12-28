# 端到端制作与部署流程（Pipeline）

## 阶段 1：选题核查与文案审稿（强制前置）
1. 核实车型销量、指导价/限时价、核心竞品、技术配置与公开报道来源。
2. 按 [narrative.md](narrative.md) 与 [case_studies.md](case_studies.md) 撰写完整口播稿，提交全文和预计时长供用户审阅。指定参考片时按 [参考片核对方法](motion_audio_forensics.md#指定参考片时的核对方法) 估算字数和停顿。**获用户明确认可后**才开始分镜和制作。无指定参考时默认拆为 12–17 幕，单幕 4–8 秒。

## 阶段 2：一键初始化 Remotion 工程
```powershell
$PY = "python"
$S  = ".\skills\auto-biz-infographic\scripts"
$P  = ".\02_商业复盘_Remotion\<项目目录名>"
& $PY "$S\new_project.py" "$P" --brand "3Q智能" --title "<视频标题>"
```
- 脚本自动复制 `template/`（含 50 套无框显示框架 + 升级版 `MotionShell.jsx`），写入 `project.config.json`。
- 若本机存在共享 `node_modules`（可通过 `--shared-modules` 或环境变量 `REMOTION_SHARED_MODULES` 指定），会自动建立目录联接免重复下载；否则进入 `$P` 运行 `npm.cmd install`。

## 阶段 3：准备实车衍生素材
- 收集同款同版本第三方非官方实拍作为参考，通过图生图生成干净的透明底轻插画/暗棚精绘车图，放入 `$P\public\assets\`（严禁使用车企官图或裸生图）。
- 在 `src/scenes.json` 中通过 `"asset": "assets/car_main.png"` 引用。

## 阶段 4：配音与句级时间轴生成（`make_voice.py`）
用户指定品牌或车型读法时，先分开记录展示拼写和口播读法。需要逐字母念的缩写可在 `tts` 中用空格分开字母，`subtitle`、标题和图卡保留规范拼写。返修时只重录命中的句子，逐处试听独立品牌名及与数字、型号连读的发音。导出后再查一次旧称残留，保留原版和干声。

重录、变速或调整停顿后，用最终干声重新定位词头，结合停顿和试听复核数字、车型、市场切换。字幕高亮、对应图卡和落点音效共用帧号，预备音另记提前量。检查口播中的动力类型与同屏车型是否一致，避免结论刚念到就切走。响度处理后按视频帧数、帧率与采样率计算目标样本数，核对音频包时间戳连续性，尤其复查片尾。导出后分句比对成片音轨与干声波形，检查是否出现整体延迟或逐段漂移。若波形吻合但时间戳跳变，先确认未丢失语音，再按输出样本序号重建时间戳并复检首尾与跳变点。抽查关键帧前后以及完整连播的听感，分别记录结果，轨道等长不能代替音画同步验收。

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
- [ ] 同期车系销量和单一动力销量放在同一段时，逐帧检查由合计切到分项的时点。保留期间、市场和零售或批发口径，分项与对应车型同屏，估读数显示约数。复查车名、数据、来源和底部字幕在最大字号与转场中途均不相撞。
- [ ] 用实测开口解释结构差异时，分别核对内部进深、开口宽度与开口长度的端点和方向。开闭前、中、后三帧必须能认出固定件与运动件，旋转围绕车身上的连接位置，箭头沿动作方向。叠放不同车型时检查上方车辆的最低点与下方打开部件的最高点。装载举例与实测分开标识。
- [ ] 全片单幕时长集中在 `4–8 s`，无长标题右侧溢出或裁切；
- [ ] 顶部 `112 px` 安全区净空，左上黄绿眉标与右上品牌胶囊水平居中对齐；
- [ ] 底部无自制进度条/章节条，单行居中字幕与人声严丝合缝；
- [ ] 仅在首次 AI 衍生画面右下角标一次 `画面为AI示意`；
- [ ] 人声压限平稳（LRA 低）、微音效卡点精准、无破音刺耳感。
