# 一份稿子走到剪辑

## 先压口播

先写能证明答案的那个动作。围绕它留下一个问题、必要的因果、适用条件和一个落点。单一知识点可先试 80–120 个汉字，约 20–30 秒。数据推导、风险说明和完整机械动作按实际需要留时间。完整性看开头的问题有没有被回答。

- 车名在首屏，旁白用自然叫法。前两秒直接进动作。删掉“你知道吗”“咱们把目光移到”“没听错”“还记得开头吗”。一个问题问一次，选项可以只上屏，停一拍让观众想。
- 每句至少交代一个新信息。镜头能交代位置时，旁白解释为什么、谁带动谁。大字给关键词，字幕忠实跟读，第三行只补必要条件。不要把整句再贴成标题。
- 数字只留能解释结果的。比如 GT3 保留“每秒 150 圈 → 1 毫秒转 54°”的推导，开头讲清 9000 转/分和假设前提。讲倒车可以删去无关的排量和挡位数。
- 收尾直接给结果。读完删一次，删除后仍能看懂的句子优先去掉。不要给每条片套相同的反问、比喻和关注引导。
- 发布标题点明车型和冲突。简介用一两句补线索，避免再复述标题和整篇口播。来源、AI 说明另起一段。

三种剪法可从 [动力拆解](../assets/short/rev.json)、[方向竞猜](../assets/short/g580.json)、[空间设计](../assets/short/mx5.json) 开始。示例仅用程序模型，实际做新片可穿插核验过的实车镜头。不要套用示例车型的技术结论。

## 本地命令

在技能目录运行，先把一份 JSON 放入独立工程。用同一个工程修改时，保留短稿、原始录音和手工精修版本。各模式会重写各自的派生文件。示例使用 PowerShell。

```powershell
$work = 'D:/项目/本次短片'
New-Item -ItemType Directory -Path $work -Force | Out-Null
Copy-Item assets/short/rev.json "$work/短稿.json"
python -B -X utf8 scripts/episode.py plan "$work/短稿.json"
python -B -X utf8 scripts/episode.py preview "$work/短稿.json"
python -B -X utf8 scripts/render.py "$work/preview.json" "$work/节奏预览.mp4" --width 432
```

- `plan` 生成口播、分镜草案、voice.json、来源、封面提示词和发布文案。预估时长仅供排镜。封面提示词须配合 [出图检查](cover.md) 使用。
- `preview` 输出未配人声的剪辑表，供检查节奏与模型。只做文字就停在 plan。做成片时，按 [配音流程](drama.md) 录制 voice.json 中的缺段，再运行下列命令。使用本地录音时将对应的 16 位 PCM WAV 放到 voice.json 指定的位置，同时将 ai_voice 设为 false 并更正来源标注。
- `align` 只读取本稿对应的录音，按实长和短暂停顿生成 edit.json 与时间码分镜。分句边界是能量估计，试听核对数字、停顿和重音。手调 edit.json 后直接渲染，避免再次 align 覆盖调整。

```powershell
python -B -X utf8 scripts/episode.py align "$work/短稿.json"
python -B -X utf8 scripts/render.py "$work/edit.json" "$work/成片.mp4"
python -B -X utf8 scripts/stems.py "$work/edit.json" "$work/旁白"
```

## 只维护短稿

- 顶层使用 car、cover（分行数组）、short、intro、tags、shots。title 省略时由车名和封面字合成。art 写封面构图，plate 写可选车牌字，credit 写实际素材与合成说明，sources 保留核验链接。话题按本地 3Q 发布池格式。其他渠道可直接用 [基础工程](render.md) 或调整发布模板。
- 每镜填 src、head 和 say。src 可选 [精模镜头](models.md) 或工程内素材路径。head 中的竖线分隔主字与强调色。say 里的竖线切分字幕，停顿由标点控制。需要标准写法时用等长数组 subs 覆盖显示文字。留白镜头省略 say，用 min 留足秒数。
- 可选 action 写具体动作，tone 写口语导演指令，speed 调语速，at 和 tail 分别控制声前、声后留白。exit 省略时自动轮换，false 为直切。连续机构建议整段同镜。录音超过标称演示时间时重新安排口播或切开镜头，区分真实时长和慢放。
- 修改 say、tone、speed 或音色后重跑 plan，录音文件名随内容变化。再次运行 fish_drama.py 会跳过缓存，只生成变更段。仅改画面、封面、话题或字幕无需重录。
