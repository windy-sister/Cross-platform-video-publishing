# 本地合成

精细三维片可用 [模型镜头](models.md) 的内置 src。使用 [短稿流程](short.md) 自动生成 edit.json 时，从合成命令开始即可。

在技能目录运行以下命令，或用脚本的绝对路径。Python 环境需有 numpy、Pillow、opencv-python-headless 和 imageio-ffmpeg。已有系统 FFmpeg 时可省最后一项。缺包时按需安装。中文字体优先使用系统微软雅黑、苹方或 Noto Sans CJK，也可用工程里的 font 指定字体文件。

```powershell
python -X utf8 -B scripts/render.py assets/race.json "$env:TEMP/七种转场.mp4" --width 540
python -X utf8 -B scripts/render.py assets/demo.json "$env:TEMP/横屏预览.mp4" --width 960
python -X utf8 -B scripts/render.py assets/vertical.json "$env:TEMP/竖屏预览.mp4" --width 540
```

正式输出去掉 `--width`。脚本会替换同名输出，选用空闲文件名。素材的相对路径以 JSON 所在目录为准。新项目复制需要的模板和素材或改用绝对路径，保留原素材。目录含中文时用 UTF-8，JSON 的 Windows 路径可用正斜杠。

## 快剪与八种转场

在全片配置中加入以下字段即可自动轮换，scenes 仍使用逐幕素材和时长。可直接改 [快剪工程](../assets/race.json)。样片用八个独立机位，存放在同一份无字视频 race.mp4 中。更换为独立素材时同步修改或移除每幕的 in。

```json
{
  "style": "race",
  "cycle": true,
  "beat": {"bpm": 150, "gain": 0.6}
}
```

- **自动分配**　cycle 设为 true 按表中顺序轮换八种效果，或设为数组如 `["split","wave","tunnel"]`。没有 cycle 时省略 exit 为直切。beat 生成原创鼓点、低音与短旋律，在 voice 旁白期间减弱。使用素材原声时按需降低 gain，已有配乐时可删去 beat。bpm 控制鼓点，镜头时长需自行按拍设置，每拍秒数等于 60 除以 bpm。
- **逐幕指定**　上一幕设置 `"exit":{"type":"tunnel","at":[0.51,0.48],"sfx":0.8}` 或简写 `"exit":"split"`。明确指定优先，`"exit":false` 强制直切。轮换中只提供 at 等参数时仍自动选效果，未开启轮换的旧工程只给参数时仍使用碎屏。末幕无需 exit。
- **动态文字**　style 为 race 时，每幕可用 `"headline":["向内","夹紧"],"tag":"踩下刹车踏板"`。前后两段从相反方向撞入，第二段取强调色。heading_at 为标题中心横坐标与顶边高度，headline_px 指定字号，reveal 为本幕入字秒数，tag_y 为短注释高度。已有同期字幕时可省去 tag。motion 为短推和回弹的幅度，默认 0.065，设为 0 取消。focus 设缩放中心。
- **时长和声音**　lead 为切前蓄力秒数，duration 占下一幕开头，二者不改变总片长。每幕应长于上一转场的 duration 加本幕 lead。每种转场自带不同音效，sfx 为系数，设 0 静音。power 在 0 到 2 之间控制非碎屏效果的回弹与部分蓄力，默认 1。需要低刺激效果时用直切或降低运动强度，避开密集故障闪动。

| 效果 | type | 蓄力 / 露出（秒） | 适合的动作与参数 |
|---|---|---|---|
| 斜切飞掠 | slash | 0.10 / 0.30 | 车身横移，多层斜条错位划过，reverse 可反向 |
| 轮心穿梭 | tunnel | 0.17 / 0.34 | 从 at 推进，青色光圈内出现下一个特写 |
| 碎屏炸开 | shatter | 0.10 / 0.49 | 从 at 碎裂，rays 设 6 到 64，spin 可正可负 |
| 转子旋切 | rotor | 0.10 / 0.38 | 以 at 为轴用六道弧形叶片转动切换，reverse 可反向 |
| 机械对开 | split | 0.13 / 0.32 | 从 at 的横坐标沿咬合缝向两侧滑开 |
| 信号撕裂 | glitch | 0.10 / 0.22 | 色彩通道与扫描条水平错位，适合瞬间电子切换 |
| 热浪冲击 | wave | 0.10 / 0.43 | 从 at 向外扩张折射波，适合热量、力或能量变化 |
| 红线扫切 | redline | 0.12 / 0.27 | 转速灯斜列快速点亮，适合峰值功率切到转速上限 |

带情绪配音、可变跟拍速度和动态仪表的车型项目见 [车型制作说明](drama.md)。

## 最小可改工程

假设有一段保留原声的车轮拆解视频和一张刹车盘照片。截取从第 2 秒开始的 4 秒，最后 0.1 秒起裂，下一幕前 0.6 秒飞散。总时长 7 秒。

```json
{
  "size": [1920, 1080],
  "fps": 30,
  "scenes": [
    {
      "src": "拆前轮.mp4", "in": 2, "seconds": 4, "audio": 1,
      "labels": [{"text": "刹车盘", "time": [2.6, 4.3], "pos": [0.1, 0.24], "point": [0.42, 0.51], "size": 56}],
      "exit": {"at": [0.42, 0.51], "duration": 0.6, "rays": 22, "sfx": 0.7}
    },
    {
      "src": "盘面.jpg", "seconds": 3,
      "subs": [[0.6, 2.85, "刹车片从两侧夹紧刹车盘"]],
      "voice": [{"src": "声音/夹紧.wav", "text": "刹车片从两侧夹紧刹车盘。", "at": 0.6}]
    }
  ]
}
```

已有录音时填 voice 的 src 即可。只有文案时，Windows 上的 PowerShell 7 可用以下命令先合成本地中文 WAV，再渲染。若某句过长，缩短文案或延长画面，检查下一幕的起点。

```powershell
& ./scripts/narrate.ps1 -Project D:/项目/工程.json -Rate 2
python -X utf8 -B scripts/render.py D:/项目/工程.json D:/项目/成片.mp4
```

脚本用系统中文语音，可指定 `-Voice 'Microsoft Kangkang'`。只合成带 text 且目标不存在的 WAV。修改配音后使用新的文件名。无中文语音库时用录音，或按用户需求保留纯字幕和转场音效。

## 参数速查

| 范围 | 字段 | 用法 |
|---|---|---|
| 全片 | size、fps、seed、crf | 宽高用偶数，帧率默认 30，固定随机种子可复现碎片，编码质量默认 CRF 17 |
| 全片 | series、accent、font | 栏目名同时启用幕序号，强调色为 #RRGGBB，字体为本地文件路径 |
| 全片 | music | 对象含 src、in、gain，音乐从全片开头播放一次，默认音量系数 0.12 |
| 每幕 | src、seconds、in、fit | 视频或静态图。时间单位为秒。默认居中裁满，contain 以黑边保留全图。视频短于镜头时用 hold 为 true 允许停在末帧 |
| 每幕 | light、sub_y | 浅背景设 light 为 true 使用深色字。sub_y 为字幕顶边相对高度 |
| 每幕 | audio、voice、subs | 原声音量系数默认 0，保留原讲解设为 1。voice 为录音列表，每项含 src、起点 at 和可选 gain。subs 为单行字幕数组，起止时间相对本幕开头 |
| 每幕 | labels | 每项含 text、pos，可加 time、size、accent、align、point。字号按画布短边 1080 等比缩放。align 可取 left、center、right。加 point 会绘制引线，此时使用左对齐。time 结束略晚于本幕可让文字参与碎裂 |
| 幕尾 | exit | 见八种转场表。兼容原碎屏参数 crack，旧工程未指定 type 时默认碎裂时长仍为 0.63 秒 |

所有坐标均是最终画面从左上角起算的宽高比例。pos 是文字锚点，point 是零件位置。先看裁切结果再定坐标。让新幕的关键信息避开遮挡期，给文字留出足够阅读时间。

## 重新制作示例的三维镜头

现成的横竖屏无字镜头和快剪母片可直接用。仅在要改盘式制动模型、运动或机位时需要 `moderngl` 和支持 OpenGL 3.3 的环境。复制 `scripts/brakes.py` 到项目再调参数。all 会在指定目录写入 shot1.mp4 至 shot3.mp4，race 会写入快剪母片 race.mp4（竖屏）或 race-wide.mp4（横屏）。把 all 改成 test 或把 race 改成 proof 可预览关键帧。该脚本专用于示例中的车轮和制动器。

```powershell
python scripts/brakes.py race D:/项目/快剪镜头 --vertical
python scripts/brakes.py all D:/项目/横屏镜头
python scripts/brakes.py all D:/项目/竖屏镜头 --vertical
```
