from soundbase import *
import concurrent.futures as cf
import sys
import time
from pathlib import Path

out = Path("parts")
out.mkdir(exist_ok=True)
Path("out").mkdir(exist_ok=True)
data = load("src/data.json")
N = round(data["ts"][-1] * 60)
out_mp4 = data.get("outFile", "out/MG07_design.mp4")
for idx, arg in enumerate(sys.argv[1:]):
    if arg == "--out" and idx + 2 < len(sys.argv):
        out_mp4 = sys.argv[idx + 2]

chunk_filter = [a for a in sys.argv[1:] if a.isdigit()]
cuts = list(range(0, N, 360)) + [N]
tasks = [(a, b, out / f"s{a:05d}.mp4") for a, b in zip(cuts, cuts[1:]) if a < b]


def work(task):
    a, b, o = task
    if chunk_filter and str(a) not in chunk_filter:
        return
    st = time.time()
    sp.run(["node", "engine/render.cjs", "part", str(a), str(b), str(o), ff], check=True)
    print(f"[batch] {a}..{b} ({round(time.time() - st, 1)}s)", flush=True)


import os
with cf.ThreadPoolExecutor(min(8, os.cpu_count() or 6)) as pool:
    list(pool.map(work, tasks))

if "visual" in sys.argv:
    sys.exit(0)

Path("parts/join.txt").write_text("".join(f"file '{f.name}'\n" for _, _, f in tasks), encoding="utf-8")
sp.run(
    [
        ff, "-v", "error", "-y",
        "-f", "concat", "-safe", "0", "-i", "parts/join.txt",
        "-i", "public/audio/master.wav",
        "-c:v", "copy",
        "-af", f"atrim=end_sample={N * 800},asetpts=N/SR/TB",
        "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart",
        out_mp4,
    ],
    check=True,
)
print(f"[batch] 成片合成完成 -> {out_mp4}", flush=True)
