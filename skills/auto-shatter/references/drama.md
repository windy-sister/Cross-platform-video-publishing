# 车型解说和情绪配音

## 先录音，再定帧

按“镜头、台词、情绪、动作、切点”排一份小稿。开头提一个问题，答案出现时用重音收住。高转跑车可从克制发问过渡到加速、峰值，再放慢揭晓。行政轿车可改用更沉稳的男声或女声，实测信息和配置介绍要读清楚。每次调音色先听一两句，不因重剪视频重复发起语音请求。

用户要求调用 Fish Audio 时，使用其授权的凭据。读取当前进程的 FISH_API_KEY 或在终端隐藏输入。避免在工程、脚本、命令行参数、日志和包中保存密钥。脚本只向 Fish Audio 的官方语音接口提交文本、音色 ID 与合成参数。实际合成会使用 API 额度，明确指定 drama-3，不静默换模型。公开音色的专用台词属于定制解说，不能称为独占或克隆音色。

用 [短稿流程](short.md) 已生成 voice.json 时直接试听，无需另抄一份。手写工程可在项目目录准备 voice.json。下例的 reference_id 是 Fish Audio 公开中文汽车解说音色，可按需求更换。中文数字按口播写，字幕和标题保留标准车型写法。方括号指令只用于录音。

```json
{
  "reference_id":"4a89ebe9c3e046bbb97dfc0b9de74602",
  "takes":[
    {"src":"raw/01.wav","text":"[好奇地问，强调一秒]一秒钟，曲轴能转多少圈？","speed":1.03},
    {"src":"raw/02.wav","text":"[先轻后重，强调数字]一秒钟，就转一百五十圈！","speed":1.02}
  ]
}
```

从技能目录运行以下命令。--check 仅校验。--only 1 只录第一句。去掉 --only 后补齐缺失的文件。已有 WAV 会跳过，短稿改词后先运行 plan，再补录、align。手写稿改词时换文件名并同步 edit.json。失败时先核对状态码和已生成文件，避免盲目重试。

```powershell
python -X utf8 -B scripts/fish_drama.py D:/项目/voice.json --check
python -X utf8 -B scripts/fish_drama.py D:/项目/voice.json --only 1
python -X utf8 -B scripts/fish_drama.py D:/项目/voice.json
```

需要 Python requests。试听数字、型号、停顿和语气，按每段有效发声时长放置 voice，结合动作调整切点。揭晓可以落在重拍上，普通承接允许连读。例片以 150 BPM 为基准，每拍 0.4 秒。背景节奏会在 voice 的有效段落衰减。完整说明可参阅 [Drama 3 导演指令](https://docs.fish.audio/features/text-to-speech/drama-3) 和 [语音接口](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)。

## 竖屏仪表和速度曲线

使用 edit.json。以下示例中的赛道视频和配音需要替换为项目内实际素材。数字示例对应 2024 年 10 月发布的欧规 911 GT3 PDK 资料，勿直接套给其他车型。

```json
{
  "size":[1080,1920],"fps":50,"style":"tach","series":"911 GT3    /    FLAT SIX",
  "cycle":true,"accent":"#FF4534","beat":{"bpm":150,"gain":0.43},
  "scenes":[
    {
      "src":"track.mp4","seconds":3.2,"window":0.49,"edge":6,
      "ramp":[[0,0,0.5],[0.6,0.9,0.61],[2.4,2.2,0.52],[3.2,3.4,0.47]],
      "headline":["8,500 ","RPM"],"answer":[1.42,"510 ","PS"],
      "headline_px":166,"detail":"峰值功率 375 kW",
      "rpm":[[0,3850],[1.17,8500],[3.2,8500]],"limit":9000,"motor":0.09,"cylinders":6,
      "voice":[{"src":"raw/power.wav","at":0.08,"gain":1.5}],
      "subs":[[0.21,1.25,"8,500 转"],[1.25,3.01,"爆发 510 匹马力！"]],
      "exit":{"type":"redline","duration":0.24,"sfx":0.42}
    }
  ]
}
```

- tach 专用于 9:16 竖屏，headline 写成两段，先白后强调色。answer 的首项是本幕换字时间，余下各项是新标题。detail 显示补充信息，note 适合标注慢放或来源。启用 rpm 时，转速条占用 note 区域。该版式以标题、仪表和字幕为主。如需引线和通用横屏，使用 [基础合成器](render.md) 的默认版式或 race。
- window 是视频窗口占整幅画面的高度比例，edge 越大边缘过渡越窄。ramp 每行是 [成片相对秒数, 素材相对秒数, 横向构图中心]，横向范围 0 到 1。第一列递增，第二列不回退，斜率大于 1 为加速。保留车身前方的运动空间，变速点尽量避开关键动作。window 和 ramp 走本地视频逐帧插值，不支持同轨原声，用独立录音。普通图片沿用基础渲染。
- rpm 每行是 [本幕相对秒数, 每分钟转速]。limit 控制刻度上限，motor 是合成引擎声系数，默认关闭。声响按四冲程缸数和同一条曲线生成，不能当实录排气音或车辆遥测。电动车关闭该声音。变速只改变画面播放，rpm 只驱动仪表和音效，真实机械运动要在模型里制作。
- 先导出小样，确认画面中的数字和声音重读点一致。使用以下命令输出成片和按时间码对齐的单独配音、字幕。stems 只混合 voice，保留幕间停顿。使用空闲输出名。

```powershell
python -X utf8 -B scripts/render.py D:/项目/edit.json D:/项目/preview.mp4 --width 432
python -X utf8 -B scripts/render.py D:/项目/edit.json D:/项目/final.mp4
python -X utf8 -B scripts/stems.py D:/项目/edit.json D:/项目/narration
```

