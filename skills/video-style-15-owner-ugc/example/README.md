# 同片还原

包内唯一视频 reference.mp4 是本次确认的 43.90 秒《艾尼氪V自助洗车》，1080×1920，30 fps，1317 帧，AAC 混音。SHA-256 为 437eb35d24148f081877e4fb299b06bfcf693377928a193fbf4b6b36283552bb。它由原包 demo/master.mp4 叠 demo/captions.ass 导出。底片摘要 9206c91d1570f5827e1c3a533ec085f77bc027b59d3e4353615a753df0ca973d，字幕 f10db6370cb5295c322584ebeaae1f126ced2b6a4d9295cb2a66f39eb31afd74。源 ZIP 1.1.0 的实测摘要 270d1b60cfe37c4b4842efac3ded3996387d5906d5418a0964acc78a199b5af9，与 bundle-spec 一致，release.json 另列不同值。

frames/0001.jpg 至 1317.jpg 为底片逐帧导出（JPEG q=2），相当于原工程锁画层，mix.m4a 为无重编码的 AAC 混音，captions.ass 与 script.txt 为原件。可修改字幕、替换图片或重剪镜头及混音。历史原始分镜媒体、独立旁白及现场声/BGM 分轨暂缺。逐帧 JPEG 和二次编码会造成像素、文件大小和哈希差异。项目不依赖全局素材路径。

解包到可写目录，进入 example，运行 `python render.py 新导出.mp4`。程序使用 FFMPEG 环境变量或 PATH 上的 FFmpeg，否则使用环境已安装的 imageio-ffmpeg。Python 3.14.10、imageio-ffmpeg 0.8.2、FFmpeg 9.0.2 essentials、libass、libx264，Windows 微软雅黑粗体 msyhbd.ttc；可按 requirements.lock 安装备选启动器。AAC 原轨拷贝，H.264 CRF 18，veryfast，1080×1920，30 fps，faststart。按导出的帧数、字幕位置和声音时长核对，不以重编码文件哈希与参考相同为验收条件。

编辑关键帧示例（时间线从 0 起，图片编号从 1 起）：第 0 帧先交代车与人，第 80 帧切刷子与车头，第 183 帧切到折面；第 1131 帧给毛巾和湿车身同框，第 1215 帧切到收工。每镜内部为连续实拍，锚点与缓动沿用实拍，没有搭建动画路径。
