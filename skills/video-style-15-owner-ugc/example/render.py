"""Render the editable reference picture, locked mix and ASS using local FFmpeg."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("output", type=Path)
args = parser.parse_args()
output = args.output.resolve()
if output.exists():
    parser.error("Choose a new output file.")
ffmpeg = os.getenv("FFMPEG") or shutil.which("ffmpeg")
if not ffmpeg:
    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
if len(list((root / "frames").glob("*.jpg"))) != 1317:
    parser.error("Expected 1317 source frames.")
subprocess.run([
    ffmpeg, "-n", "-v", "error", "-framerate", "30", "-start_number", "1",
    "-i", "frames/%04d.jpg", "-i", "mix.m4a", "-map", "0:v:0", "-map", "1:a:0",
    "-vf", "scale=in_range=full:out_range=tv,format=yuv420p,ass=captions.ass",
    "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-threads", "8",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:a", "copy", "-movflags", "+faststart", str(output)
], cwd=root, check=True)

