# 工程入口与运行条件

在解包得到的 auto-owner-narrative 根目录执行。benchmark 仅有用户指定的终版。example 包含本期可编辑脚本、实拍取段的连续 JPEG 帧、原图、独立人声及词界、环境声、ASS 和混音。重建读取冻结的人声，可离线运行。图片序列只覆盖三处实际使用的源区间并留少量尾帧。其余素材均随工程。缺少的镜头前后余量、JPEG 再编码、机器字体及 H.264 编码器版本会影响像素与最终文件哈希。

已测环境 Python 3.14.10，FFmpeg/FFprobe 9.0.2 essentials，须含 libass、libx264、AAC 和 CJK 字体；Python 依赖见 requirements.lock。Microsoft YaHei 和加粗字体由运行机器提供。FFmpeg/FFprobe 可加入 PATH，或用 FFMPEG 和 FFPROBE 指定程序的绝对路径；CJK_BOLD_FONT 指向制作示意和测宽用的 TTF/TTC。跨平台也请在 example/edit.py 的 ASS 样式中选已安装的字体。Windows 默认微软雅黑。网络只用于新稿 TTS。

```sh
python -m pip install -r requirements.lock
python -X utf8 scripts/rebuild.py ../YU7-rerender-work ../YU7-rerender.mp4
```

新片按独立目录创建，可复用合成器。参考 example/voice.py 输入为同目录的口播.json（按语气组及完整分句分组），输出人声分轨和边界；把车型读音映射改成本期。例片 edit.py 是可修改的原案，镜头和时长由例片剧本决定。新项目提交 plan.json，其中 shots 每项含 file、start（源秒）、frames（25 fps），另有 captions（中缝 ASS）与 mix（完整音轨），文件相对计划目录。字幕和声音需覆盖完整时钟。照片或图解先按新构图转成单画面片段。然后执行：
```sh
python -X utf8 scripts/compose.py ../new-project/plan.json ../test-v1.mp4
```
选择新输出文件名保留各版。新片使用其他帧率时须同步更改时间基、字幕/声音换算和导出复核。两层同源来自同一解码分支。
