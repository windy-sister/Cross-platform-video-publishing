"""Create a project and extract visual cut candidates without modifying the source."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("project", type=Path)
    parser.add_argument("--threshold", type=float, default=0.30)
    args = parser.parse_args()
    if not args.video.is_file() or not 0 < args.threshold < 1:
        parser.error("请提供有效视频文件，阈值须在 0 和 1 之间")
    target = args.project / "analysis" / "cuts.json"
    if target.exists():
        parser.error("已有 cuts.json，请另选项目目录")
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
            ffmpeg = get_ffmpeg_exe()
        except (ImportError, RuntimeError):
            parser.error("请安装 FFmpeg 或 imageio-ffmpeg")
    filters = ("setpts=PTS-STARTPTS,scale=480:-2,"
               f"select='gt(scene,{args.threshold})',metadata=print:key=lavfi.scene_score:file=-")
    run = subprocess.run([ffmpeg, "-nostdin", "-v", "error", "-i", str(args.video.resolve()),
                          "-map", "0:v:0", "-vf", filters, "-an", "-f", "null", "-"],
                         stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    if run.returncode:
        parser.error("视频分析失败，请检查上方 FFmpeg 信息")
    matches = re.findall(r"pts_time:\s*(\S+)\s+lavfi.scene_score=(\S+)", run.stdout)
    if len(matches) != run.stdout.count("pts_time:"):
        parser.error("无法解析 FFmpeg 输出")
    data = {"source": str(args.video.resolve()), "threshold": args.threshold,
            "candidates": [{"seconds": float(t), "score": float(s)} for t, s in matches]}
    for folder in ("analysis", "media", "exports"):
        (args.project / folder).mkdir(parents=True, exist_ok=True)
    with target.open("x", encoding="utf-8") as out:
        json.dump(data, out, ensure_ascii=False, indent=2)
    print(target, len(matches))


if __name__ == "__main__":
    main()
