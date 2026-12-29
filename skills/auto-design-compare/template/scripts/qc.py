"""
auto-design-compare V2 · 全帧解码、音画同步、响度与反 PPT 套壳光学质检 (qc.py)
用法:
  python scripts/qc.py [out/video.mp4] [--allow-longform] [--skip-sync]
"""
from soundbase import *
import av
import cv2
import hashlib
import re
import sys

args = [a for a in sys.argv[1:] if not a.startswith("--")]
flags = {a for a in sys.argv[1:] if a.startswith("--")}
path = args[0] if args else "out/MG07_design.mp4"

v = av.open(path)
s = v.streams.video[0]
a = v.streams.audio[0]
vid_dur = float(s.duration * s.time_base)
aud_dur = float(a.duration * a.time_base)
print("MP4", path, s.frames, s.width, s.height, s.base_rate, s.average_rate, round(vid_dur, 3), round(aud_dur, 3), flush=True)

if "--allow-longform" not in flags and vid_dur > 180.5:
    raise AssertionError(f"时长超限: {vid_dur:.2f}s > 180s（短视频默认控制在3分钟内，长片请显式传 --allow-longform）")

p = 0
gaps = []
for pkt in v.demux():
    if pkt.stream.type == "audio" and pkt.pts is not None:
        if p and pkt.pts != p:
            gaps.append((p, pkt.pts))
        p = pkt.pts + pkt.duration
print("audio_gaps", gaps[:10], flush=True)
v.close()

# 可选干声互相关同步核验（整片含 timing.json + record/dry.wav 时自动执行）
if "--skip-sync" not in flags and Path("timing.json").exists() and Path("record/dry.wav").exists():
    r = read(path)
    dry = read("record/dry.wav")
    lags = []
    for row in load("timing.json")["lines"]:
        st = int(row["startSec"] * 48000)
        if st + 28800 > len(dry) or st + 43200 > len(r):
            continue
        y = dry[st:st + 28800:4, 0].copy()
        b = max(0, st - 14400)
        x = r[b:st + 43200:4, 0].copy()
        z = cv2.matchTemplate(x[:, None], y[:, None], cv2.TM_CCORR_NORMED).ravel()
        lags.append([round((np.argmax(z) * 4 + b - st) / 48, 3), round(float(z.max()), 4)])
    if lags:
        print("sync_ms_min_max", np.min(lags, axis=0), np.max(lags, axis=0), flush=True)
        Path("qa").mkdir(exist_ok=True)
        Path("qa/sync.json").write_text(json.dumps(lags), encoding="utf-8")

# 逐帧解码与抽帧图板
v = av.open(path)
s = v.streams.video[0]
s.codec_context.thread_count = 6
s.codec_context.thread_type = "AUTO"
ts = load("src/data.json")["ts"]
N = round(ts[-1] * 60)
num_segs = max(1, len(ts) - 1)
sel = sorted({min(N - 1, max(0, int((ts[i] + (ts[i + 1] - ts[i]) * 0.65) * 60))) for i in range(num_segs)})
cols = min(8, max(4, int(np.ceil(np.sqrt(len(sel))))))
rows = int(np.ceil(len(sel) / cols))
sheet = np.zeros((rows * 277, cols * 156, 3), np.uint8)

last = None
g = []
mad = []
black = []
for n, frame in enumerate(v.decode(video=0)):
    if abs(frame.time - n / 60) > 0.0002:
        g.append(n)
    y = np.frombuffer(frame.planes[0], np.uint8).reshape(-1, frame.planes[0].line_size)[:1920:16, :1080:12].copy()
    if last is not None:
        mad.append(float(cv2.absdiff(y, last).mean()))
    if y.mean() < 8.5:
        black.append(n)
    last = y
    if n in sel:
        idx = sel.index(n)
        cx = (idx % cols) * 156
        cy = (idx // cols) * 277
        sheet[cy:cy + 277, cx:cx + 156] = frame.reformat(width=156, height=277, format="bgr24", interpolation="AREA").to_ndarray()
v.close()

print("decoded_frames", n + 1, "expected", N, "pts_gaps", len(g), "very_dark_frames", len(black), flush=True)
assert abs((n + 1) - N) <= 1 and not g and not gaps, f"帧数或时间戳异常: decoded={n+1}, expected={N}, g={g[:5]}, audio_gaps={gaps[:5]}"

Path("qa").mkdir(exist_ok=True)
cv2.imwrite("qa/full.jpg", sheet)

# V2 反 PPT 套壳与分层控光合规扫描
paint_src = Path("src/paint.cjs").read_text(encoding="utf-8") if Path("src/paint.cjs").exists() else ""
banned_hex = re.findall(r"#ffce8358|#ffd08c55", paint_src, flags=re.IGNORECASE)
gold_eyebrow_bars = len(re.findall(r"x\+\(w\+51\)\*m", paint_src))
layers_count = len(list(Path("public/assets/layers").glob("*_mask.png"))) if Path("public/assets/layers").exists() else 0
v2_audit = {
    "bannedFlatColorOverlays": banned_hex,
    "goldEyebrowBars": gold_eyebrow_bars,
    "paintMaskLayersFound": layers_count,
}
print("v2_optical_layout_audit", v2_audit, flush=True)
assert not banned_hex, f"检出严禁使用的半透明色块遮罩: {banned_hex}"
assert gold_eyebrow_bars == 0, "检出旧版顶栏金色横杠套壳，请使用无框灰棚版式"

# EBU R128 响度核验
r_ln = sp.run(
    [ff, "-hide_banner", "-nostats", "-i", path, "-vn", "-af", "loudnorm=I=-16:TP=-1.5:print_format=json", "-f", "null", "-"],
    stderr=sp.PIPE,
    check=True,
).stderr.decode("utf8", "ignore")
loud_info = json.loads(r_ln[r_ln.rfind("{"):r_ln.rfind("}") + 1])
save("qa/final_sound.json", loud_info)
save("qa/v2_audit.json", {"frames": n + 1, "durationSec": round(vid_dur, 3), "audit": v2_audit, "loudness": loud_info})
print("loudness", loud_info.get("input_i"), "LUFS | TP", loud_info.get("input_tp"), "dBTP", flush=True)
