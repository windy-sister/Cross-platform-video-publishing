"""
3Q FX 质检工具（对应 rules.md §35 质检清单）

    python qa_kit.py probe <成片.mp4>                              Q1 时长/分辨率/帧率/音轨
    python qa_kit.py grid  <成片.mp4> <track.json> [--per 5]        Q3 每句 N 帧图板（起势 · 1/4 · 中点 · 3/4 · 末帧）
    python qa_kit.py spots <成片.mp4> 3.4 30.1 ...                  指定秒数大图
    python qa_kit.py mix   <工程目录>                                Q2 画面配比（读 shots.json + track.json）
    python qa_kit.py edges <成片.mp4> [--step 0.5]                  Q4 文字出画 / 顶部安全区线索
    python qa_kit.py still <成片.mp4> [--step 0.25 --thr 2.0]       Q9 主体低变化 > 2s 线索
    python qa_kit.py hubs  <car_side.png>                           轮心校验图

shots.json 格式：[{"line": 0, "type": "A"}, {"line": 1, "type": "B", "seconds": 4.2}, ...]
  type: A 图解 / B 图解+3D 透视窗 / C 纯 3D / W 整车 3D（默认禁止）。同一句可拆多段并给 seconds，不给则用整句时长。
edges / still 只给“复查线索”，不能替代人工看片。
"""
from __future__ import annotations

import argparse
import json
import subprocess as sp
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

EXE = imageio_ffmpeg.get_ffmpeg_exe()
sys.path.insert(0, str(Path(__file__).resolve().parent))
W, H = 1080, 1920


def grab(mp4, sec, w=270, h=480):
    buf = sp.check_output([EXE, "-v", "error", "-ss", f"{max(0, sec):.3f}", "-i", str(mp4), "-frames:v", "1",
                           "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    return Image.frombytes("RGB", (w, h), buf)


def frames(mp4, step, w=270, h=480):
    """按 step 秒连续解码缩略帧（一次 ffmpeg，快）。"""
    raw = sp.check_output([EXE, "-v", "error", "-i", str(mp4), "-vf", f"fps={1.0 / step},scale={w}:{h}",
                           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    n = len(raw) // (w * h * 3)
    return np.frombuffer(raw[: n * w * h * 3], np.uint8).reshape(n, h, w, 3)


def _qa_dir(mp4):
    p = Path(mp4).parent
    return p if p.name == "qa" else p / "qa"


def probe(mp4):
    info = sp.run([EXE, "-hide_banner", "-i", str(mp4)], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    for l in info.splitlines():
        if any(k in l for k in ("Duration", "Video:", "Audio:")):
            print(l.strip())


def grid(mp4, track, per=1, at=0.6, out=None):
    T = json.loads(Path(track).read_text(encoding="utf-8-sig"))
    L = T["lines"]
    w, h = (270, 480) if per == 1 else (180, 320)
    ats = [at] if per == 1 else [0.02 + 0.96 * k / (per - 1) for k in range(per)]
    cols = 6 if per == 1 else per
    rows = (len(L) + 5) // 6 if per == 1 else len(L)
    sheet = Image.new("RGB", (cols * w, rows * h), (5, 8, 14))
    d = ImageDraw.Draw(sheet)
    fnt = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 15)
    for i, ln in enumerate(L):
        for k, a in enumerate(ats):
            sec = ln["start_sec"] + (ln["end_sec"] - ln["start_sec"]) * a
            r, c = (divmod(i, 6) if per == 1 else (i, k))
            x0, y0 = c * w, r * h
            sheet.paste(grab(mp4, sec, w, h), (x0, y0))
            ys = y0 + int(112 * h / H)
            d.line([(x0, ys), (x0 + w, ys)], fill=(255, 70, 70), width=1)  # 112px 安全线
            d.rectangle((x0, y0, x0 + w, y0 + 20), fill=(0, 0, 0))
            d.text((x0 + 5, y0 + 1), f"L{i:02d} {sec:.1f}s", font=fnt, fill=(64, 240, 225))
    out = Path(out or _qa_dir(mp4) / f"grid{'' if per == 1 else f'_x{per}'}_{Path(mp4).stem}.jpg")
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, quality=88)
    print("grid:", out)


def spots(mp4, secs, outdir=None):
    outdir = Path(outdir or _qa_dir(mp4))
    outdir.mkdir(parents=True, exist_ok=True)
    for s in secs:
        p = outdir / f"spot_{Path(mp4).stem}_{s:06.2f}.jpg"
        grab(mp4, s, 540, 960).save(p, quality=92)
        print("spot:", p)


def mix_ratio(project):
    root = Path(project)
    T = json.loads((root / "track.json").read_text(encoding="utf-8-sig"))
    sp_ = root / "shots.json"
    if not sp_.exists():
        sys.exit("缺少 shots.json：请在分镜阶段逐句标注类型 A/B/C（见本文件头说明）")
    shots = json.loads(sp_.read_text(encoding="utf-8-sig"))
    L = T["lines"]
    total = float(T["duration_sec"])
    acc = {"A": 0.0, "B": 0.0, "C": 0.0, "W": 0.0}
    by_line = {}
    for s in shots:
        by_line.setdefault(int(s["line"]), []).append(s)
    longest_c = 0.0
    for i, ln in enumerate(L):
        nxt = L[i + 1]["start_sec"] if i + 1 < len(L) else total
        dur = nxt - (ln["start_sec"] if i else 0.0)
        segs = by_line.get(i) or [{"type": "?"}]
        given = sum(float(x.get("seconds", 0)) for x in segs)
        rest = [x for x in segs if "seconds" not in x]
        for x in segs:
            t = float(x["seconds"]) if "seconds" in x else max(0.0, dur - given) / max(1, len(rest))
            k = str(x.get("type", "?")).upper()
            if k in acc:
                acc[k] += t
            if k == "C":
                longest_c = max(longest_c, t)
    pct = {k: v / total * 100 for k, v in acc.items()}
    ok = {
        "A 图解 ≥ 50%": pct["A"] >= 50,
        "B 透视窗 20–35%": 20 <= pct["B"] <= 35,
        "C 纯 3D ≤ 20%": pct["C"] <= 20,
        "单段纯 3D ≤ 8 s": longest_c <= 8.0,
        "无整车 3D": acc["W"] == 0,
    }
    print(f"全片 {total:.1f}s")
    for k in ("A", "B", "C", "W"):
        print(f"  {k}: {acc[k]:6.1f}s  {pct[k]:5.1f}%")
    for k, v in ok.items():
        print(f"  [{'通过' if v else '失败'}] {k}")
    return all(ok.values())


def edges(mp4, step=0.5):
    """文字出画线索：左右 0–6 px 边带内出现高亮细笔画（文字特征），或顶部 112 px 内出现亮色内容。"""
    F = frames(mp4, step, 540, 960)
    hits = []
    for i, f in enumerate(F):
        g = f.astype(np.int16).mean(-1)
        band_y = slice(int(200 / 2), int(1500 / 2))
        for side, xs in (("左", slice(0, 3)), ("右", slice(537, 540))):
            b = g[band_y, xs]
            edge_txt = ((b > 205).sum(1) > 0) & (np.abs(np.diff(g[band_y, xs.start:xs.start + 6] if side == "左" else g[band_y, 534:540], axis=1)).max(1) > 70)
            if edge_txt.sum() > 6:
                hits.append((i * step, f"{side}缘疑似文字被截"))
        top = g[: 112 // 2, 40:500]
        if (top > 215).mean() > 0.004:
            hits.append((i * step, "顶部 112px 安全区内有亮色内容"))
    if not hits:
        print("edges: 未发现线索（仍需人工看片）")
    merged = []
    for t, msg in hits:
        if merged and merged[-1][1] == msg and t - merged[-1][2] <= step * 1.5:
            merged[-1][2] = t
        else:
            merged.append([t, msg, t])
    for a, msg, b in merged:
        print(f"  {a:6.1f}–{b:6.1f}s  {msg}")


def still(mp4, step=0.25, thr=2.0, min_sec=2.0):
    """主体低变化线索：排除顶栏（<240px）与字幕带（>1520px），相邻帧平均差 < thr 持续 ≥ min_sec。"""
    F = frames(mp4, step, 270, 480)
    roi = F[:, 60:380].astype(np.int16)
    diff = np.abs(np.diff(roi, axis=0)).mean(axis=(1, 2, 3))
    runs, s0 = [], None
    for i, v in enumerate(diff):
        if v < thr:
            s0 = i if s0 is None else s0
        else:
            if s0 is not None and (i - s0) * step >= min_sec:
                runs.append((s0 * step, i * step))
            s0 = None
    if s0 is not None and (len(diff) - s0) * step >= min_sec:
        runs.append((s0 * step, len(diff) * step))
    if not runs:
        print(f"still: 无 ≥{min_sec}s 低变化段")
    for a, b in runs:
        print(f"  {a:6.1f}–{b:6.1f}s 主体低变化 {b - a:.1f}s（复查是否为必要停留）")


def hubs(png, out=None):
    import fxkit
    out = Path(out or Path(png).parent / "hub_check.jpg")
    h1, h2, r = fxkit.measure_wheels(png, out)
    print(f"后轮 {h1}  前轮 {h2}  外半径 {r}  轮辐半径≈{int(r * 0.75)}")
    print("请打开校验图确认：红圈应贴住轮胎外缘，蓝圈应在轮辋内。不准就在 VehicleKit(hubs=..., r_out=...) 手填。")
    print("校验图:", out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["probe", "grid", "spots", "mix", "edges", "still", "hubs"])
    ap.add_argument("target")
    ap.add_argument("rest", nargs="*")
    ap.add_argument("--at", type=float, default=0.6)
    ap.add_argument("--per", type=int, default=1)
    ap.add_argument("--step", type=float, default=None)
    ap.add_argument("--thr", type=float, default=2.0)
    ap.add_argument("--out")
    ap.add_argument("--outdir")
    a = ap.parse_args()
    if a.cmd == "probe":
        probe(a.target)
    elif a.cmd == "grid":
        grid(a.target, a.rest[0], a.per, a.at, a.out)
    elif a.cmd == "spots":
        spots(a.target, [float(x) for x in a.rest], a.outdir)
    elif a.cmd == "mix":
        sys.exit(0 if mix_ratio(a.target) else 2)
    elif a.cmd == "edges":
        edges(a.target, a.step or 0.5)
    elif a.cmd == "still":
        still(a.target, a.step or 0.25, a.thr)
    else:
        hubs(a.target, a.out)


if __name__ == "__main__":
    main()
