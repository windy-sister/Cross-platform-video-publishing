# 时间线与导出

使用 UTF-8 JSON，路径可相对 JSON 所在目录，也可为绝对路径。Windows 绝对路径在 JSON 中可用正斜杠，例如 `F:/素材/外观.mov`。

```json
{
  "width": 1080,
  "height": 1920,
  "fps": 30,
  "clips": [
    {
      "file": "../素材/车头.mov",
      "start": 1.2,
      "end": 3.7,
      "fit": "cover",
      "anchor": [0.65, 0.5],
      "gain": 0.2,
      "note": "开场车标与前脸，保留少量环境声"
    },
    {
      "file": "../素材/驾驶舱.mp4",
      "start": 4,
      "end": 7,
      "fit": "contain",
      "note": "对应车内空间段落"
    }
  ],
  "voiceover": {"file": "../素材/口播.wav"},
  "music": {"file": "../素材/音乐.wav", "gain": 0.12},
  "subtitles": "成片.srt"
}
```

- `clips` 按成片中的顺序排列。`start` 与 `end` 是每个原片上的秒数，出点不含该帧。出点和入点之差计入成片时长，累计切点按输出帧率取整。
- 宽高默认 1080×1920，必须为正偶数。`fps` 默认 30，支持 1 到 120 的整数。
- `fit` 默认 `contain`，用黑边保留完整画面。`cover` 放大填满画框并裁掉超出的部分。`anchor` 默认居中，为横向和纵向的裁切对齐比例，范围均为 0 到 1。例如 `[1, 0.5]` 优先保留画面右侧。
- `gain` 是原声音量的线性倍率，范围为 0 到 4。未提供配音时默认为 1，提供配音时默认为 0。静音镜头设为 0。无音轨的原片自动补静音。
- `voiceover` 和 `music` 均可省略，提供时从成片开头播放。配音默认倍率为 1，应先与时间线对齐。音乐默认倍率为 0.15，长度不足时循环，结尾淡出。
- `subtitles` 可省略，填写 UTF-8 SRT 或 ASS 路径时会烧录到成片。字幕使用成片时间码。需要指定大小、字体、位置或重点词颜色时使用 ASS，并同时交付可编辑的 SRT。检查长句语义换行和底部平台控件遮挡。
- `note` 供审片时追溯每段画面与文案的对应关系。

## 执行与检查

脚本需要 Python 3 和同目录下的 FFmpeg、ffprobe。优先从 PATH 查找，也可以使用 `--ffmpeg-dir` 指定二进制目录。Windows 上会尝试本机便携版目录 `%LOCALAPPDATA%/Programs/ugc-auto-video-ffmpeg/bin`。烧录字幕和 HDR 转 SDR 分别需要带有 libass、zscale 的 FFmpeg。

```powershell
python "<Skill目录>/scripts/render.py" "<交付目录>/timeline.json" "<交付目录>/汽车UGC.mp4"
```

脚本生成 H.264/AAC MP4，拒绝覆盖已有输出。需要重剪时使用新输出文件名。剪辑前可用 `ffprobe -v error -show_streams -show_format -of json "<源片>"` 检查原片。用 `ffmpeg -ss 2.5 -i "<源片>" -frames:v 1 -vf "scale=640:-2" "<预览图>"` 按已知时间抽单帧，长片先用等间距缩略图梳理镜头。检查最终文件时可用 `ffmpeg -v error -xerror -i "<成片>" -map 0:v -map 0:a -f null -` 验证全片解码，再预览最终画面和声音。
