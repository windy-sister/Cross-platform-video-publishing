"""
3Q 场景解说内核（以小米澎程 N70 为主、理想 i8 为辅）

    import fxkit as fx
    R = fx.Renderer(ROOT, out="成片_v1.mp4", model="极氪 7X")
    SETS = fx.SceneSheet(ROOT / "assets/sets.png")        # 2×2 场景拼图

    @R.scene(0)
    def hook(c):
        im = SETS.view(0, c.f)
        fx.head(im, R.model, "增程大五座")
        fx.title(im, "能加油，为什么", "还要 76 度电？")
        ...
        return im

    R.cli()

约定：画布 RGB 1080×1920，24 fps；所有绘图函数原地修改画布；背景函数一律返回副本。
"""
from __future__ import annotations

import bisect
import json
import math
import subprocess as sp
import sys
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Callable

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

W, H = 1080, 1920
FPS = 24
EXE = imageio_ffmpeg.get_ffmpeg_exe()

# 接入 2D/3D 通用运动与速度核心（与 2d-car-explain 共享同一份车速、机械速度与 3D 零掉帧采样器）
_SHARED_DIR = Path(__file__).resolve().parents[2] / "_shared"
if _SHARED_DIR.is_dir() and str(_SHARED_DIR) not in sys.path:
    sys.path.insert(0, str(_SHARED_DIR))
try:
    import motion_core as _mc
    WHEEL_RPS = _mc.WHEEL_RPS
    MECH_SPEED = _mc.MECH_SPEED
    cruise_speed = _mc.vehicle_cruise_speed
    wheel_blur = _mc.wheel_blur_deg
    sample_seq_frame = _mc.sample_seq_frame
    check_seq_smoothness = _mc.check_seq_smoothness
    validate_delivery_limits = _mc.validate_delivery_limits
except Exception:
    _mc = None
    WHEEL_RPS = {"slow": 2.4, "city": 5.4, "cruise": 6.6, "highway": 8.0}
    MECH_SPEED = {"piston_hz": 2.2, "gear_dps": 168.0, "flow_px_s": 220.0, "clutch_snap_s": 0.28, "valve_snap_s": 0.22, "metric_ramp_s": 0.52}
    def cruise_speed(r_px, mode="cruise", facing="right"):
        return (-1.0 if facing == "left" else 1.0) * round(WHEEL_RPS.get(mode, 6.6) * 2.0 * math.pi * max(8.0, float(r_px)))
    def wheel_blur(speed_px_s, r_px, fps=FPS):
        step_deg = abs(math.degrees((abs(float(speed_px_s)) / max(1, fps)) / max(8.0, float(r_px))))
        return min(26.0, max(0.0, step_deg * 0.26))
    def sample_seq_frame(seq_dir, frame_idx, mode="loop", subframe_blend=True):
        files = sorted(Path(seq_dir).glob("f_*.png"))
        n = len(files)
        i = int(round(frame_idx)) % n if mode == "loop" else max(0, min(n - 1, int(round(frame_idx))))
        return Image.open(files[i]).convert("RGBA")
    def check_seq_smoothness(baked_frames, scene_duration_sec, fps=FPS, min_eff_fps=20.0):
        return float(baked_frames) / max(0.1, float(scene_duration_sec))
    def validate_delivery_limits(title, description, duration_sec=None, hashtags=None):
        return []

# ============================================================
# 1. 色彩（N70 为主，i8 补充）
# ============================================================
IVORY = (255, 247, 229)   # 主文字
AMBER = (255, 179, 109)   # 标题第二行 / 高配 / 用油 / 机械
MINT = (112, 238, 214)    # 栏目 / 低配 / 用电 / 结论
MIST = (154, 199, 207)    # 注释、单位
INK = (5, 38, 51)         # 卡片底
SLATE = (25, 63, 76)      # 未激活格子
CORAL = (235, 119, 85)    # 损耗 / 警示
DEEP = (2, 24, 35)        # 场景暗角色
SUBBOX = (2, 25, 35)      # 字幕底
ORANGE = (255, 148, 96)   # i8 强调橙
SKY = (168, 228, 255)     # i8 气流蓝
LIME = (216, 248, 135)    # i8 结论高亮

# ============================================================
# 2. 版式（顶栏遵守 AGENTS E1：品牌行中心 y=148）
# ============================================================
HEAD_Y = 148
TITLE1_Y = 300
TITLE2_Y = 428
SUBLINE_Y = 548
STAGE_TOP, STAGE_BOTTOM = 600, 1400
NOTE_Y = 1444
SUB_Y = 1607
LEFT = 62


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def ease(x):
    """N70 / i8 通用的平滑曲线。"""
    x = clamp(x)
    return x * x * (3 - 2 * x)


def ease_out(x):
    x = clamp(x)
    return 1 - (1 - x) ** 3


def mix(a, b, t):
    return a + (b - a) * t


def snap_out(x):
    """机械卡位缓动：极快起势 + 干脆刹停（拨片切换、离合压紧、挡位落位）。"""
    x = clamp(x)
    return 1.0 - (1.0 - x) ** 4


def impact_shake(u, amp=5.0):
    """受冲击衰减微震：u∈[0,1] 返回 (dx, dy) 像素偏移，用于合力撞线/重数字落位。"""
    if u <= 0.0 or u >= 1.0:
        return 0, 0
    decay = (1.0 - u) ** 2.2
    dx = int(round(math.sin(u * math.pi * 6.0) * amp * decay))
    dy = int(round(math.cos(u * math.pi * 5.0) * amp * 0.6 * decay))
    return dx, dy


def roll_num(a, b, u, fmt="{:.1f}"):
    """惯性滚数：从 a 滚动减速定格到 b。"""
    val = mix(a, b, ease_out(clamp(u)))
    return fmt.format(val)


def stagger(u, idx, n, span=0.45):
    """多元素错峰入场进度（避免同帧硬闪现）。"""
    if n <= 1:
        return ease_out(clamp(u))
    delay = (1.0 - span) * idx / (n - 1)
    return ease_out(clamp((u - delay) / max(1e-4, span)))


def _rgb(c):
    if isinstance(c, str):
        c = c.lstrip("#")
        return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
    return tuple(int(v) for v in c[:3])


# ============================================================
# 3. 文字
# ============================================================
@lru_cache(maxsize=128)
def ft(size, latin=False):
    return ImageFont.truetype("C:/Windows/Fonts/" + ("arialbd.ttf" if latin else "msyhbd.ttc"), max(12, int(size)))


def txt(im, x, y, s, size=48, col=IVORY, anchor="mm", max_w=945, latin=False, stroke=False):
    """latin=True 只给纯数字/英文；含中文会自动换回雅黑。"""
    s = str(s)
    if latin and any(ord(ch) > 127 for ch in s):
        latin = False
    face = ft(size, latin)
    tw = face.getlength(s)
    if max_w and tw > max_w:
        face = ft(int(size * max_w / tw), latin)
    c = _rgb(col)
    kw = {"stroke_width": 1, "stroke_fill": c} if stroke and size >= 85 else {}
    ImageDraw.Draw(im).text((x, y), s, font=face, fill=c, anchor=anchor, **kw)


_LOGO_3Q_PATH = Path(__file__).resolve().parent.parent / "assets" / "logo_3q.png"


@lru_cache(maxsize=4)
def _load_logo_3q(size=36):
    if _LOGO_3Q_PATH.exists():
        return Image.open(_LOGO_3Q_PATH).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
    return None


def brand_badge(im, y=HEAD_Y, alpha=1.0, *, right=None, size=40):
    """右上角手势标与 3Q。封面与视频共用字标。"""
    if alpha <= .02:
        return
    badge = Image.new("RGBA", (size * 4, size * 2))
    logo = _load_logo_3q(size)
    if logo is None:
        raise FileNotFoundError(_LOGO_3Q_PATH)
    badge.alpha_composite(logo, (0, size // 2))
    d = ImageDraw.Draw(badge)
    face = ft(round(size * .88), latin=True)
    tx = round(size * 1.23)
    d.text((tx+1, size+2), "3Q", font=face, fill=(0,0,0,135), anchor="lm")
    d.text((tx, size), "3Q", font=face, fill=(*IVORY,255), anchor="lm")
    if alpha < 1:
        badge.putalpha(badge.getchannel("A").point(lambda v: round(v * clamp(alpha))))
    edge = im.width - 64 if right is None else right
    x = round(edge - tx - face.getlength("3Q"))
    im.paste(badge, (x, round(y-size)), badge)


def head(im, model, column, mark="minimal", alpha=1.0, show_left=True):
    """右上为 3Q。保留原 show_left 参数作为章节文字的可见性开关。"""
    brand_badge(im, y=HEAD_Y, alpha=alpha)
    if not show_left or alpha <= .02:
        return
    label = " · ".join(str(x) for x in (model,column) if x)
    if not label:
        return
    ov = Image.new("RGBA", im.size)
    od = ImageDraw.Draw(ov)
    a = round(200*clamp(alpha))
    face = ft(25)
    if face.getlength(label)>752:
        face=ft(max(12,int(25*752/face.getlength(label))))
    if mark == "bars":
        for x,color in ((52,AMBER),(66,MINT)):
            od.rounded_rectangle((x,HEAD_Y-11,x+8,HEAD_Y+11),3,fill=(*color,a))
        tx=88
    else:
        od.ellipse((54,HEAD_Y-5,64,HEAD_Y+5),fill=(*AMBER,a))
        tx=77
    od.text((tx+1,HEAD_Y+1), label, font=face, fill=(0,0,0,int(a*.45)), anchor="lm")
    od.text((tx,HEAD_Y), label, font=face, fill=(205,222,228,a), anchor="lm")
    im.paste(ov,(0,0),ov)


def _is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return (0x4E00 <= cp <= 0x9FFF) or (0x3400 <= cp <= 0x4DBF) or (0x3000 <= cp <= 0x303F) or (0xFF00 <= cp <= 0xFFEF)


def _split_mixed(s: str):
    """智能拆分中英数词块：消除中英交界手打空格产生的巨大空洞，保留纯英文词间空格。"""
    import re
    # 先去掉“中文与字母数字之间”的多余手打空格，由渲染器统一给精准 0.20 字宽呼吸距
    s_clean = re.sub(r'([\u4e00-\u9fff])\s+([A-Za-z0-9+\-·%])', r'\1\2', s)
    s_clean = re.sub(r'([A-Za-z0-9%])\s+([\u4e00-\u9fff])', r'\1\2', s_clean)
    tokens = []
    buf = ""
    kind = None
    for ch in s_clean:
        k = "cjk" if _is_cjk(ch) else "lat"
        if kind is not None and k != kind:
            tokens.append((kind, buf))
            buf = ch
            kind = k
        else:
            buf += ch
            kind = k
    if buf:
        tokens.append((kind, buf))
    return tokens


def _measure_mixed(tokens, size: int, cjk_track: int = 2):
    f_zh = ft(size, latin=False)
    f_en = ft(max(12, int(round(size * 1.03))), latin=True)
    gap_bound = max(4, int(round(size * 0.20)))
    total = 0.0
    parts = []
    for i, (kind, text) in enumerate(tokens):
        if i > 0:
            total += gap_bound
        if kind == "lat":
            w = f_en.getlength(text)
            parts.append((kind, text, f_en, w))
            total += w
        else:
            cw_list = [f_zh.getlength(ch) for ch in text]
            w = sum(cw_list) + cjk_track * max(0, len(text) - 1)
            parts.append((kind, text, f_zh, cw_list))
            total += w
    return total, parts, gap_bound


def _draw_mixed(od, x: float, y: float, s: str, size: int, col_rgba, cjk_track: int = 2, max_w: int = 950, anchor: str = "lm", stroke_alpha: int = 160):
    """智能中英数混排绘制：汉字微距、数字字母紧致连贯不拆散、中英交界精准呼吸间隙、垂直基线齐平。"""
    tokens = _split_mixed(s)
    total, parts, gap_bound = _measure_mixed(tokens, size, cjk_track)
    if total > max_w and total > 0:
        sc = max_w / total
        size = max(24, int(size * sc))
        cjk_track = max(1, int(cjk_track * sc))
        total, parts, gap_bound = _measure_mixed(tokens, size, cjk_track)

    cx = float(x) if anchor.startswith("l") else (float(x) - total / 2.0 if anchor.startswith("m") else float(x) - total)
    sh_c = (0, 0, 0, stroke_alpha) if stroke_alpha > 0 else None
    lat_dy = max(1, int(round(size * 0.025)))
    for i, item in enumerate(parts):
        if i > 0:
            cx += gap_bound
        kind = item[0]
        if kind == "lat":
            _, text, f_en, w = item
            if sh_c:
                od.text((cx + 2, y + lat_dy + 3), text, font=f_en, fill=sh_c, anchor="lm")
            od.text((cx, y + lat_dy), text, font=f_en, fill=col_rgba, anchor="lm")
            cx += w
        else:
            _, text, f_zh, cw_list = item
            for ch, cw in zip(text, cw_list):
                if sh_c:
                    od.text((cx + 2, y + 3), ch, font=f_zh, fill=sh_c, anchor="lm")
                od.text((cx, y), ch, font=f_zh, fill=col_rgba, anchor="lm")
                cx += cw + cjk_track
    return total


def _txt_tracked(im, x, y, s, size, col, tracking=2, max_w=950):
    """兼容旧调用，底层全面升级为智能中英数混排（彻底修复数字字母间距散裂）。"""
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    _draw_mixed(od, x, y, s, size, (*_rgb(col), 255), cjk_track=min(tracking, 3), max_w=max_w, anchor="lm", stroke_alpha=110)
    im.paste(ov, (0, 0), ov)


def title(im, line1, line2="", accent=AMBER, align="left", t=1.0, col1=IVORY, style="clip", age=None, hold=4.6):
    """v3.1 克制精炼标题系统（黄金 4.6s 停留 + 柔和退隐 + 4 种物理入场动效 + 智能中英数混排）：
    - 字号收细为 58/60px（告别 86/90px 霸屏抢视野）
    - style: "clip"（基线遮罩裁切滑出）| "track"（字距收拢）| "sweep"（关键词底条横扫）| "stagger"（错峰机械卡位）
    - age: 本章已播放秒数；当 age > hold 时，标题在 0.65s 内柔和退隐，把中上部视野完整还给车与 3D 机构！
    """
    alpha = 1.0
    exit_dy = 0
    if age is not None and hold is not None and age > hold:
        u_out = clamp((age - hold) / 0.65)
        alpha = 1.0 - ease(u_out)
        exit_dy = -int(ease(u_out) * 24)
    if alpha <= 0.02:
        return

    t1 = clamp(t)
    t2 = clamp((t - 0.16) / 0.84) if style in ("stagger", "clip", "sweep") else t1
    s1 = 60 if align == "left" else 68
    s2 = 54 if (align == "left" and line2) else 38
    y1 = 248 + exit_dy
    y2 = (324 if align == "left" else 326) + exit_dy
    x_anc = LEFT if align == "left" else W // 2
    anc = "lm" if align == "left" else "mm"

    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    a1 = int(round(255 * ease_out(t1) * alpha))
    a2 = int(round(255 * ease_out(t2) * alpha))
    c1 = (*_rgb(col1), a1)
    c2 = (*_rgb(accent), a2)

    if style == "clip":
        # 基线遮罩裁切滑出（高级发布会质感）
        for idx_l, (txt_s, yy, sz, cc, uu) in enumerate([(line1, y1, s1, c1, t1), (line2, y2, s2, c2, t2)]):
            if not txt_s or uu <= 0.01:
                continue
            band_h = sz + 26
            band = Image.new("RGBA", (W, band_h), (0, 0, 0, 0))
            bd = ImageDraw.Draw(band)
            dy_in = int((1.0 - snap_out(uu)) * (sz * 0.92))
            _draw_mixed(bd, x_anc, band_h // 2 + dy_in, txt_s, sz, cc, cjk_track=2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
            ov.paste(band, (0, int(yy - band_h // 2)), band)
    elif style == "track":
        # 字距从宽平滑收拢
        tr1 = int(mix(16, 2, ease_out(t1)))
        tr2 = int(mix(14, 2, ease_out(t2)))
        _draw_mixed(od, x_anc, y1, line1, s1, c1, cjk_track=tr1, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
        if line2:
            _draw_mixed(od, x_anc, y2, line2, s2, c2, cjk_track=tr2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
    elif style == "sweep":
        # 主行淡入 + 副行下方强调色细条由左向右横扫
        dy1 = int((1.0 - ease_out(t1)) * 18)
        dy2 = int((1.0 - snap_out(t2)) * 22)
        _draw_mixed(od, x_anc, y1 + dy1, line1, s1, c1, cjk_track=2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
        if line2:
            w2 = _draw_mixed(od, x_anc, y2 + dy2, line2, s2, c2, cjk_track=2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
            sw = int(w2 * ease_out(clamp((t2 - 0.15) / 0.85)))
            if sw > 8:
                bx0 = x_anc if align == "left" else int(x_anc - w2 / 2)
                od.rounded_rectangle((bx0, y2 + dy2 + s2 // 2 + 8, bx0 + sw, y2 + dy2 + s2 // 2 + 13), radius=2, fill=(*_rgb(accent), int(215 * alpha)))
    else:
        # stagger 错峰机械阻尼卡位
        dy1 = int((1.0 - snap_out(t1)) * 24)
        dy2 = int((1.0 - snap_out(t2)) * 28)
        _draw_mixed(od, x_anc, y1 + dy1, line1, s1, c1, cjk_track=2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))
        if line2:
            _draw_mixed(od, x_anc, y2 + dy2, line2, s2, c2, cjk_track=2, max_w=940, anchor=anc, stroke_alpha=int(130 * alpha))

    im.paste(ov, (0, 0), ov)


def subline(im, s, col=IVORY):
    txt(im, 70, SUBLINE_Y, s, 46, col, "lm", 920)


def note(im, s, col=MIST):
    """舞台下方的口径注释：假设、工况、示意说明。"""
    txt(im, W // 2, NOTE_Y, s, 36, col, "mm", 960)


def label(im, x, y, s, col=IVORY, size=39):
    """i8 标签胶囊。"""
    w = ft(size).getlength(s) + 44
    ImageDraw.Draw(im).rounded_rectangle((x - w / 2, y - 39, x + w / 2, y + 39), 17, fill=(16, 30, 41))
    txt(im, x, y - 3, s, size, col, "mm", 910)


def card(im, x, y, w, h, fill=INK, edge=None, r=22, width=4):
    ImageDraw.Draw(im).rounded_rectangle((x, y, x + w, y + h), r, fill=_rgb(fill), outline=_rgb(edge) if edge else None, width=width)


def ai_tag(im, s="画面为AI示意"):
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    od.text((W - 63, H - 91), s, font=ft(21), fill=(0, 0, 0, 46), anchor="rb")
    od.text((W - 64, H - 92), s, font=ft(21), fill=(255, 255, 255, 134), anchor="rb")
    im.paste(ov, (0, 0), ov)


def subtitle(im, cues, sec, boxed=False):
    """v3.2 动感电影级无黑框字幕：
    - 每句入场自带 0.14s 弹性微缩放（0.90x → 1.02x → 1.00x）+ 10px 丝滑上浮
    - 自动识别句内关键数字/爆点词（如 89.39万、0.4秒、650牛米、断油、100%、50公斤）自动琥珀金高亮
    """
    import re
    starts = [c["start_sec"] for c in cues]
    i = bisect.bisect_right(starts, sec) - 1
    if i < 0 or not (cues[i]["start_sec"] <= sec < cues[i]["end_sec"]):
        return
    s = cues[i]["text"]
    age = max(0.0, sec - cues[i]["start_sec"])
    rem = max(0.0, cues[i]["end_sec"] - sec)
    # 入场 0.14s 弹性微放大 + 退场 0.08s 轻淡出
    u_in = clamp(age / 0.14)
    sc = mix(0.90, 1.00, snap_out(u_in)) + (math.sin(u_in * math.pi) * 0.035 if u_in < 1.0 else 0.0)
    dy = int((1.0 - ease_out(u_in)) * 12)
    alpha = ease_out(clamp(age / 0.09)) * ease_out(clamp(rem / 0.08))
    if alpha <= 0.02:
        return

    base_n = min(52, int(920 / max(1, ft(52).getlength(s)) * 52))
    n = max(28, int(round(base_n * sc)))
    if boxed:
        w = round(ft(n).getlength(s)) + 54
        ImageDraw.Draw(im).rounded_rectangle((540 - w // 2, SUB_Y - 47 + dy, 540 + w // 2, SUB_Y + 53 + dy), 19, fill=SUBBOX)
        txt(im, 540, SUB_Y + dy, s, n, IVORY, "mm", 960)
        return

    # 自动拆分高亮词段（数字+单位 / 核心动词 / 硬核工程爆词）
    pat = r'(\d+(?:\.\d+)?(?:万|匹|秒|毫秒|次/秒|厘米|微米|牛米|公斤|级|%|％)|断油|打滑|缩水|外摆|纯后驱|闭眼选四驱|M\s?xDrive|S58|MRC|铁磁|磁流变|半固体|不点头|锁死|刚性铁链)'
    parts = [p for p in re.split(pat, s) if p]
    f = ft(n)
    widths = [f.getlength(p) for p in parts]
    total_w = sum(widths)
    cx = 540.0 - total_w / 2.0

    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    a_main = int(round(252 * alpha))
    a_sh = int(round(160 * alpha))
    a_st = int(round(225 * alpha))
    for p, pw in zip(parts, widths):
        is_hi = bool(re.fullmatch(pat, p))
        col_c = (*AMBER, a_main) if is_hi else (*IVORY, a_main)
        od.text((cx, SUB_Y + dy + 4), p, font=f, fill=(0, 0, 0, a_sh), anchor="lm", stroke_width=4, stroke_fill=(0, 0, 0, int(140 * alpha)))
        od.text((cx, SUB_Y + dy), p, font=f, fill=col_c, anchor="lm", stroke_width=2, stroke_fill=(4, 14, 20, a_st))
        cx += pw
    im.paste(ov, (0, 0), ov)


# ============================================================
# 4. 背景：场景拼图 / 4 套差异化功能空间 / 活体实景微动 / 公路视差
# ============================================================
def _sink(plate, center_glow=0.35, tint=DEEP):
    """v2.0 通透暗角：只压暗顶部标题与底部字幕区，保住中段 45%-75% 实景纹理与建筑纵深。"""
    pw, ph = plate.size
    Y, X = np.mgrid[0:ph:5, 0:pw:5]
    a = np.interp(Y, np.array([0, 200, 440, 620, 960, 1280, 1540, 1790, 2020]) * ph / 2020,
                  [.78, .70, .48, .08, .05, .10, .58, .76, .88])
    a -= np.exp(-((X - pw / 2) ** 2 / 220000 + (Y - ph / 2) ** 2 / 260000)) * (center_glow * 0.25)
    mask = Image.fromarray(np.uint8(np.clip(a, 0, .90) * 255)).resize(plate.size)
    return Image.composite(Image.new("RGB", plate.size, _rgb(tint)), plate, mask)


@lru_cache(maxsize=8)
def _space_base(kind):
    """4 套差异化功能空间静态基底（告别全片重复同一张死板深蓝网格）。"""
    y, x = np.mgrid[0:H:4, 0:W:4]
    if kind == "chassis_bay":
        # 暗炭工业底盘工位：中性深炭底 + 地面微反光 + 两侧车间立柱暗影
        g = np.exp(-((x - 540) ** 2 / 360000 + (y - 980) ** 2 / 480000))
        base = np.array([10, 15, 20]) + g[:, :, None] * np.array([22, 34, 42])
        im = Image.fromarray(np.clip(base, 0, 255).astype("uint8")).resize((W, H))
        d = ImageDraw.Draw(im)
        for px in (46, 1034):
            d.rectangle((px - 24, 240, px + 24, 1560), fill=(16, 24, 30))
            d.line([(px + (24 if px < 500 else -24), 240), (px + (24 if px < 500 else -24), 1560)], fill=(38, 56, 68), width=2)
        d.line([(0, 1380), (W, 1380)], fill=(46, 68, 80), width=2)
        return im
    if kind == "dynamics":
        # 力学测试舱：极淡径向同心刻度暗纹 + 柔和景深暗角
        g = np.exp(-((x - 540) ** 2 / 420000 + (y - 920) ** 2 / 420000))
        base = np.array([7, 18, 28]) + g[:, :, None] * np.array([14, 44, 58])
        im = Image.fromarray(np.clip(base, 0, 255).astype("uint8")).resize((W, H))
        d = ImageDraw.Draw(im)
        for r in (210, 340, 470):
            d.ellipse((540 - r, 940 - r, 540 + r, 940 + r), outline=(28, 58, 72), width=2)
        d.line([(60, 940), (1020, 940)], fill=(22, 46, 58), width=1)
        d.line([(540, 460), (540, 1420)], fill=(22, 46, 58), width=1)
        return im
    # workbench: 深青拉丝金属工程台 + 顶部双线性柔光
    g = np.exp(-((x - 540) ** 2 / 520000 + (y - 540) ** 2 / 460000))
    base = np.array([6, 22, 32]) + g[:, :, None] * np.array([16, 48, 60])
    im = Image.fromarray(np.clip(base, 0, 255).astype("uint8")).resize((W, H))
    d = ImageDraw.Draw(im)
    for yy in range(280, 1520, 64):
        d.line([(40, yy), (1040, yy)], fill=(18, 42, 54), width=1)
    for xx in (220, 860):
        d.line([(xx, 220), (xx, 420)], fill=(48, 92, 108), width=3)
    return im


def space(kind="workbench", f=0, ref_img=None):
    """v2.0 差异化功能空间：workbench | chassis_bay | dynamics | real_tint（实景大光圈虚化融合底）。"""
    if kind == "real_tint" and ref_img is not None:
        src = Image.open(ref_img).convert("RGB") if isinstance(ref_img, (str, Path)) else ref_img.convert("RGB")
        im = ImageOps.fit(src, (W, H), method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(16))
        ov = Image.new("RGBA", (W, H), (4, 18, 26, 138))
        return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    im = _space_base(kind).copy()
    # 极克制的缓慢呼吸微光（消除死板静帧）
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    cx = int(540 + math.sin(f * 0.03) * 90)
    od.ellipse((cx - 320, 320, cx + 320, 620), fill=(112, 238, 214, 14))
    ov = ov.filter(ImageFilter.GaussianBlur(72))
    return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")


_PHOTO_CACHE = {}


def _photo_underlay(ref_img, blur_r=14, tint=(6, 18, 26), tint_alpha=150):
    """将实景照片做柔和景深虚化与色调统一（内置缓存，避免逐帧重复大尺寸模糊，渲染提速 3-5 倍）。"""
    key = (str(ref_img) if isinstance(ref_img, (str, Path)) else id(ref_img), blur_r, tint, tint_alpha)
    cached = _PHOTO_CACHE.get(key)
    if cached is not None:
        return cached.copy()
    src = Image.open(ref_img).convert("RGB") if isinstance(ref_img, (str, Path)) else ref_img.convert("RGB")
    im = ImageOps.fit(src, (W, H), method=Image.Resampling.LANCZOS)
    if blur_r > 0:
        im = im.filter(ImageFilter.GaussianBlur(blur_r))
    if tint_alpha > 0:
        ov = Image.new("RGBA", (W, H), (*tint, tint_alpha))
        im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    if len(_PHOTO_CACHE) < 32:
        _PHOTO_CACHE[key] = im
    return im.copy()


_PANO_CACHE = {}


def _photo_motion(ref_img, f=0, blur_r=12, tint=(6, 18, 26), tint_alpha=140, drift_px=26, zoom_amp=0.03):
    """带缓慢推拉微动与横移漂移的实景底层（内置超采样缓存，彻底告别死板静止背景，且极速零卡顿）。"""
    key = ("mot", str(ref_img) if isinstance(ref_img, (str, Path)) else id(ref_img), blur_r, tint, tint_alpha)
    base = _PHOTO_CACHE.get(key)
    if base is None:
        src = Image.open(ref_img).convert("RGB") if isinstance(ref_img, (str, Path)) else ref_img.convert("RGB")
        ow, oh = int(W * 1.12), int(H * 1.12)
        im0 = ImageOps.fit(src, (ow, oh), method=Image.Resampling.LANCZOS)
        if blur_r > 0:
            im0 = im0.filter(ImageFilter.GaussianBlur(blur_r))
        if tint_alpha > 0:
            ov = Image.new("RGBA", (ow, oh), (*tint, tint_alpha))
            im0 = Image.alpha_composite(im0.convert("RGBA"), ov).convert("RGB")
        if len(_PHOTO_CACHE) < 32:
            _PHOTO_CACHE[key] = im0
        base = im0
    ow, oh = base.size
    z = 1.0 + zoom_amp * (0.5 + 0.5 * math.sin(f * 0.015))
    cw, ch = int(W / z), int(H / z)
    dx = int(math.sin(f * 0.018) * drift_px)
    dy = int(math.cos(f * 0.013) * (drift_px * 0.6))
    x0 = max(0, min(ow - cw, (ow - cw) // 2 + dx))
    y0 = max(0, min(oh - ch, (oh - ch) // 2 + dy))
    return base.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)


def _seamless_pano_strip(ref_img, blur_r=4, tint=(8, 18, 26), tint_alpha=92):
    """将单张实景图通过首尾 18% 余弦羽化拼接为无缝水平循环远景全景带（绝无 V 字镜像折角，支持无限平滑视差滚动）。"""
    key = ("pano", str(ref_img) if isinstance(ref_img, (str, Path)) else id(ref_img), blur_r, tint, tint_alpha)
    cached = _PANO_CACHE.get(key)
    if cached is not None:
        return cached
    im0 = _photo_underlay(ref_img, blur_r=blur_r, tint=tint, tint_alpha=tint_alpha)
    arr = np.array(im0, dtype=np.float32)  # (H, W, 3)
    ov_w = int(W * 0.18)
    pw = W - ov_w
    # 将右侧 ov_w 像素与左侧 ov_w 像素用余弦权重平滑过渡，生成宽度 pw 的 100% 首尾无缝循环带
    w_ramp = (0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, ov_w, dtype=np.float32)))[None, :, None]
    out = arr[:, :pw, :].copy()
    out[:, :ov_w, :] = arr[:, pw:W, :] * (1.0 - w_ramp) + arr[:, :ov_w, :] * w_ramp
    strip = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")
    if len(_PANO_CACHE) < 12:
        _PANO_CACHE[key] = strip
    return strip


def bg_stacked_cards(f=0, tone="teal", ref_img=None, pulse=0.0):
    """顶配动态背景：通透半透明实景微动底（tint_alpha=96）+ 无硬边柔焦建筑光层叠。"""
    base_col = (6, 20, 30) if tone == "teal" else (12, 16, 22)
    im = _photo_motion(ref_img, f=f, blur_r=11, tint=base_col, tint_alpha=96) if ref_img is not None else Image.new("RGB", (W, H), base_col)
    t = f * 0.025 + pulse * 0.45
    ep = int(pulse * 16)
    planes = [
        ([(-80 + int(math.sin(t) * 26), 180), (760, 0), (540, 1260), (-120, 1380)], (18, 48, 62, 46 + ep), 28),
        ([(380 - int(math.cos(t * 0.9) * 28), 320), (1180, 160), (1180, 1520), (240, 1680)], (10, 32, 46, 58 + ep), 22),
        ([(-60 + int(math.cos(t * 1.1) * 22), 1180), (1140, 1180), (1140, H), (-60, H)], (5, 16, 24, 118), 16),
    ]
    for pts, fill_c, blur_r in planes:
        ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(ov).polygon(pts, fill=fill_c)
        ov = ov.filter(ImageFilter.GaussianBlur(blur_r))
        im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    return im


def bg_showroom_motion(ref_img, f=0, pulse=0.0):
    """顶配动态背景：通透半透明深青实景展厅微动底（tint_alpha=92）+ 柔和顶部漫反射光。"""
    im = _photo_motion(ref_img, f=f, blur_r=9, tint=(6, 20, 29), tint_alpha=92, drift_px=24, zoom_amp=0.032)
    sw, sh = W // 4, H // 4
    ov = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    sx = int(sw * 0.5 + math.sin(f * 0.022 + pulse * 0.5) * (sw * 0.28))
    od.ellipse((sx - 110, 30, sx + 110, 210), fill=(115, 210, 225, int(24 + pulse * 14)))
    od.rectangle((0, int(sh * 0.56), sw, sh), fill=(5, 15, 22, 72))
    ov = ov.filter(ImageFilter.GaussianBlur(18)).resize((W, H), Image.Resampling.BILINEAR)
    return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")


def _asphalt_strip(h: int, style: str = "dawn"):
    """生成无缝循环的高频颗粒沥青路面纹理带（宽 1080，左右无缝平铺，彻底消除平面塑料感）。"""
    rng = np.random.default_rng(42 if style == "dawn" else 84)
    base = np.array([22, 29, 35] if style == "dawn" else [13, 21, 29], dtype=np.float32)
    noise = rng.normal(0.0, 7.5, (h, W, 1)).astype(np.float32)
    # 轻微横向拉伸，模拟高速镜头下的路面运动颗粒
    arr = np.clip(base[None, None, :] + noise, 0, 255).astype(np.uint8)
    tile = Image.fromarray(arr, "RGB").filter(ImageFilter.GaussianBlur((1.2, 0.3)))
    # 柔和横向路面光泽带（靠近车轮接地处微亮）
    ov = Image.new("RGBA", (W, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for y in range(min(h, 240)):
        a = int(26 * math.sin(math.pi * y / 240.0))
        od.line([(0, y), (W, y)], fill=(175, 208, 224, a))
    return Image.alpha_composite(tile.convert("RGBA"), ov).convert("RGB")


def bg_track_scroll(dist=0.0, ground_y=1310, style="dawn", ref_img=None, fg_pole=True):
    """顶配动态背景：远景实景无缝羽化视差慢移（0.16x）+ 中远景飘动柔焦光斑（0.30x）+ 护栏（0.65x）+ 颗粒沥青路面（1.0x）。"""
    hor_y = ground_y - 310
    if ref_img is not None:
        strip = _seamless_pano_strip(ref_img, blur_r=3, tint=(8, 18, 26) if style == "dawn" else (4, 14, 24), tint_alpha=64)
        pw = strip.width
        ox_far = int(dist * 0.16) % pw
        im = Image.new("RGB", (W, H))
        part1 = min(W, pw - ox_far)
        im.paste(strip.crop((ox_far, 0, ox_far + part1, H)), (0, 0))
        if part1 < W:
            rem = W - part1
            im.paste(strip.crop((0, 0, min(rem, pw), H)), (part1, 0))
            if rem > pw:
                im.paste(strip.crop((0, 0, rem - pw, H)), (part1 + pw, 0))
    else:
        im = Image.new("RGB", (W, H), (14, 24, 32) if style == "dawn" else (5, 14, 22))
        d0 = ImageDraw.Draw(im)
        top_c = (12, 24, 34) if style == "dawn" else (4, 12, 22)
        hor_c = (52, 74, 86) if style == "dawn" else (16, 42, 58)
        for y in range(0, hor_y, 4):
            u = y / max(1, hor_y)
            d0.rectangle((0, y, W, y + 4), fill=tuple(int(mix(top_c[k], hor_c[k], u)) for k in range(3)))

    # 中远景飘动虚焦灯火/晨雾光斑（0.32x 视差向左掠过，彻底激活上半画幅速度感）
    sw, sh = W // 4, H // 4
    ov_bk = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    dbk = ImageDraw.Draw(ov_bk)
    orb_c = (255, 205, 138, 42) if style == "night" else (190, 224, 232, 26)
    for k in range(6):
        bx = int(((k * 290 + 120) - (dist * 0.32)) % (W + 240) - 120) // 4
        by = (hor_y - 110 + (k % 3) * 44) // 4
        br = (26 + (k % 3) * 14) // 4
        dbk.ellipse((bx - br, by - br, bx + br, by + br), fill=orb_c)
    ov_bk = ov_bk.filter(ImageFilter.GaussianBlur(5)).resize((W, H), Image.Resampling.BILINEAR)
    im = Image.alpha_composite(im.convert("RGBA"), ov_bk).convert("RGB")

    # 远景实景树林自然延伸至护栏背后，仅用柔和渐变融向路肩暗草地（彻底消除硬切暗横条！）
    rail_y = ground_y - 165
    verge_y = ground_y - 80
    ov_far = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    df = ImageDraw.Draw(ov_far)
    verge_c = (20, 32, 36) if style == "dawn" else (8, 18, 26)
    for y in range(hor_y - 40, verge_y):
        u = clamp((y - (hor_y - 40)) / max(1, verge_y - (hor_y - 40)))
        df.line([(0, y), (W, y)], fill=(*verge_c, int(235 * (u ** 1.6))))
    im = Image.alpha_composite(im.convert("RGBA"), ov_far).convert("RGB")
    d = ImageDraw.Draw(im)

    # 中景：严格水平双层镀锌钢护栏 + 等距立柱（0.65x 视差）
    post_step = 180
    for k in range(-1, W // post_step + 3):
        px = int(k * post_step - (dist * 0.65) % post_step)
        d.rectangle((px - 5, rail_y - 8, px + 5, verge_y), fill=(52, 66, 74))
    for ry in (rail_y, rail_y + 26):
        d.rectangle((0, ry, W, ry + 14), fill=(96, 114, 122) if style == "dawn" else (48, 68, 78))
        d.line([(0, ry + 2), (W, ry + 2)], fill=(154, 174, 182) if style == "dawn" else (84, 112, 126), width=2)

    # 严格水平红白路肩 / 高架边线（0.92x 视差）
    curb_y = ground_y - 80
    curb_w = 120
    for k in range(-1, W // curb_w + 3):
        cx = int(k * curb_w - (dist * 0.92) % (curb_w * 2))
        if style == "dawn":
            d.rectangle((cx, curb_y, cx + curb_w, curb_y + 18), fill=(182, 56, 54))
            d.rectangle((cx + curb_w, curb_y, cx + curb_w * 2, curb_y + 18), fill=(215, 222, 226))
        else:
            d.rectangle((0, curb_y, W, curb_y + 8), fill=(175, 198, 208))

    # 前景：无缝循环真实高频颗粒沥青路面（1.00x 同步滚动）
    road_top = curb_y + 18
    road_h = H - road_top
    tile = _asphalt_strip(road_h, style)
    ox = int(dist) % W
    im.paste(tile.crop((ox, 0, W, road_h)), (0, road_top))
    if ox > 0:
        im.paste(tile.crop((0, 0, ox, road_h)), (W - ox, road_top))
    d = ImageDraw.Draw(im)
    for row_i, (ry, ln, alpha_c) in enumerate([
        (ground_y + 24, 145, (235, 242, 246)),
        (ground_y + 78, 210, (70, 88, 98)),
        (ground_y + 150, 175, (48, 62, 72)),
    ]):
        period = 320 + row_i * 60
        for k in range(-1, W // period + 3):
            dx = int(k * period - (dist * (1.0 + row_i * 0.12)) % period)
            d.rounded_rectangle((dx, ry, dx + ln, ry + (7 if row_i == 0 else 4)), radius=3, fill=alpha_c)

    # 极克制虚焦前景柱体剪影（1.65x 高速从最边缘掠过，增强 3D 电影纵深感，不遮主体）
    if fg_pole:
        px = int(1650 - (dist * 1.65) % 2600)
        if -120 < px < W + 120:
            ov_fg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            ImageDraw.Draw(ov_fg).polygon([(px, 1180), (px + 42, 1180), (px + 12, H), (px - 36, H)], fill=(4, 10, 14, 105))
            ov_fg = ov_fg.filter(ImageFilter.GaussianBlur(14))
            im = Image.alpha_composite(im.convert("RGBA"), ov_fg).convert("RGB")
    return im


@lru_cache(maxsize=2)
def _studio_3d_base():
    y, x = np.mgrid[0:H:4, 0:W:4]
    g = np.exp(-((x - 540) ** 2 / 460000 + (y - 980) ** 2 / 540000))
    base = np.array([7, 13, 19], dtype=np.float32) + g[:, :, None] * np.array([18, 34, 44], dtype=np.float32)
    return Image.fromarray(np.clip(base, 0, 255).astype("uint8")).resize((W, H))


def bg_studio_3d(f=0, pulse=0.0):
    """纯净 3D 工程实验舱背景：无条纹、无侧柱、无杂乱等高线，柔和顶部柔光箱 + 深炭青景深过渡。"""
    base = _studio_3d_base().copy()
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    sx = int(540 + math.sin(f * 0.02) * 55)
    od.ellipse((sx - 420, 420, sx + 420, 1180), fill=(46, 116, 138, int(24 + pulse * 14)))
    ov = ov.filter(ImageFilter.GaussianBlur(85))
    return Image.alpha_composite(base.convert("RGBA"), ov).convert("RGB")


@lru_cache(maxsize=64)
def _tire3d_uv(pw: int, ph: int):
    fov_y = math.radians(35.0)
    tan_half = math.tan(fov_y * 0.5)
    aspect = pw / float(ph)
    u = (np.linspace(-1.0, 1.0, pw, dtype=np.float32) * aspect * tan_half)[None, :]
    v = (np.linspace(1.0, -1.0, ph, dtype=np.float32) * tan_half)[:, None]
    return u, v, tan_half, aspect


def _tire3d_camera(pw: int, ph: int, orbit_yaw: float = 0.0, orbit_pitch: float = 0.0, zoom: float = 1.0):
    """动态 3D 轨道相机（支持真实轨道绕转 orbit_yaw、俯仰抬升 orbit_pitch 与推拉 zoom）。"""
    base_yaw = math.atan2(2.92, 3.68) + math.radians(orbit_yaw)
    base_r = math.hypot(2.92, 3.68) / max(0.75, zoom)
    base_y = (2.28 + orbit_pitch * 0.055) / max(0.75, zoom)
    cam = np.array([base_r * math.sin(base_yaw), base_y, base_r * math.cos(base_yaw)], dtype=np.float32)
    target = np.array([0.04, 0.56, 0.06], dtype=np.float32)
    fwd = target - cam
    fwd /= np.linalg.norm(fwd)
    up0 = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    right = np.cross(fwd, up0)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)

    u, v, tan_half, aspect = _tire3d_uv(pw, ph)
    rd = fwd[None, None, :] + u[:, :, None] * right[None, None, :] + v[:, :, None] * up[None, None, :]
    rd /= np.linalg.norm(rd, axis=-1, keepdims=True)
    return cam, fwd, right, up, tan_half, aspect, rd


def _proj3d(pt, cam, fwd, right, up, tan_half, aspect, pw, ph, ox, oy):
    v = np.array(pt, dtype=np.float32) - cam
    z = float(np.dot(v, fwd))
    if z <= 0.05:
        return None
    x = float(np.dot(v, right)) / (z * tan_half * aspect)
    y = float(np.dot(v, up)) / (z * tan_half)
    sx = ox + (x * 0.5 + 0.5) * pw
    sy = oy + (0.5 - y * 0.5) * ph
    return (sx, sy)


def tire_3d_friction(
    im,
    cx=540,
    cy=1010,
    pw=980,
    ph=760,
    spin=0.0,
    steer_deg=0.0,
    vx_norm=0.0,
    vy_norm=0.0,
    wet=0.0,
    breach=0.0,
    esp_cut=0.0,
    orbit_yaw=0.0,
    orbit_pitch=0.0,
    cam_zoom=1.0,
):
    """真 3D 建模级轮胎抓地力与摩擦圆演示模块（支持 3D 轨道运镜 + Phong 光照 + 湿滑水膜高光）：
    - 3D 285/30 R20 宽胎：圆润胎肩 + 4 道深排水槽 + 立体 V 型花纹块法线起伏 + 湿滑水膜镜面高光
    - 3D 锻造 826M 双五辐 Y 爪轮毂（亮面拉丝外圈 + 深凹枪灰辐条）+ 金属刹车盘 + 固定红色 M 卡钳
    - 3D 地面接触印迹压力热图 + 3D 透视摩擦圆（干地外环 / 湿滑收缩内环）+ 3D 纵向/横向/合力矢量
    返回关键 3D 锚点的 2D 屏幕坐标字典，方便外层画工程引出线与标注。
    """
    rw, rh = max(320, int(pw * 0.65)), max(260, int(ph * 0.65))
    cam, fwd, right, up, tan_half, aspect, rd = _tire3d_camera(rw, rh, orbit_yaw=orbit_yaw, orbit_pitch=orbit_pitch, zoom=cam_zoom)
    ox, oy = int(cx - pw // 2), int(cy - ph // 2)

    # 轮胎世界参数：半径 R=0.96，胎宽 W_t=0.86（285 宽胎比例），胎底接地 y=0
    R = 0.96
    half_w = 0.43
    r_rim = 0.63

    # 将光线转入轮胎局部坐标系（支持随转向角 steer_deg 绕 Y 轴偏转）
    ang_s = math.radians(steer_deg)
    cs, sn = math.cos(ang_s), math.sin(ang_s)
    # 旋转矩阵 R_y(-ang_s) 作用于 cam 与 rd
    ro_x = cam[0] * cs + cam[2] * sn
    ro_y = cam[1] - R
    ro_z = -cam[0] * sn + cam[2] * cs

    rd_x = rd[:, :, 0] * cs + rd[:, :, 2] * sn
    rd_y = rd[:, :, 1]
    rd_z = -rd[:, :, 0] * sn + rd[:, :, 2] * cs

    # 缓冲：RGB + Alpha（只合成 3D 地面圆盘、阴影与轮胎，四周自然融入背景）
    rgb = np.zeros((rh, rw, 3), dtype=np.float32)
    alpha = np.zeros((rh, rw), dtype=np.float32)
    t_buf = np.full((rh, rw), 1e9, dtype=np.float32)

    # ---- 1. 3D 地面 (y = 0)：工程测试台网格 + 轮胎接地阴影 + 接触印迹热图 + 湿滑水膜反光 ----
    hit_g = rd[:, :, 1] < -1e-4
    tg = np.where(hit_g, -cam[1] / np.where(hit_g, rd[:, :, 1], -1.0), 1e9)
    gx = cam[0] + tg * rd[:, :, 0]
    gz = cam[2] + tg * rd[:, :, 2]
    g_dist = np.sqrt(gx * gx + gz * gz)
    valid_g = hit_g & (tg > 0.1) & (g_dist < 4.2)

    # 柔和圆形舞台渐隐遮罩
    stage_fade = np.clip(1.0 - np.clip((g_dist - 1.8) / 2.2, 0.0, 1.0) ** 1.7, 0.0, 1.0)
    # 细密 3D 透视工程地格
    grid_x = np.abs(np.mod(gx + 0.25, 0.5) - 0.25)
    grid_z = np.abs(np.mod(gz + 0.25, 0.5) - 0.25)
    grid_line = ((grid_x < 0.012) | (grid_z < 0.012)).astype(np.float32)

    g_col = np.zeros((rh, rw, 3), dtype=np.float32)
    # 地面基色 + 湿滑时冷青水膜镜面光泽
    wet_sheen = wet * np.exp(-((gx - 0.4) ** 2 / 1.8 + (gz + 0.2) ** 2 / 1.4)) * 26.0
    g_col[:, :, 0] = 10.0 + grid_line * 20.0 + wet_sheen * 0.45
    g_col[:, :, 1] = 22.0 + grid_line * 38.0 + wet_sheen * 0.85
    g_col[:, :, 2] = 30.0 + grid_line * 48.0 + wet_sheen * 1.10

    # 轮胎底部 3D 椭圆接触阴影（柔和不黑硬）
    gx_l = gx * cs + gz * sn
    gz_l = -gx * sn + gz * cs
    ao = np.exp(-((gx_l / 0.72) ** 2 + (gz_l / 0.58) ** 2))
    g_col *= (1.0 - 0.55 * ao)[:, :, None]

    # 轮胎 285mm 真实接地印迹压力热图（随受力偏移 + 变色：MINT → AMBER → CORAL）
    load_mag = min(1.35, math.hypot(vx_norm, vy_norm))
    patch_x = gx_l - vy_norm * 0.08
    patch_z = gz_l - vx_norm * 0.06
    in_patch = (np.abs(patch_x) < 0.36) & (np.abs(patch_z) < half_w * 0.88)
    patch_core = np.exp(-((patch_x / 0.34) ** 4 + (patch_z / (half_w * 0.84)) ** 4))
    if breach > 0.15 or esp_cut > 0.1:
        p_col = np.array([235.0, 105.0, 82.0], dtype=np.float32)
    elif load_mag > 0.65:
        p_col = np.array([255.0, 170.0, 92.0], dtype=np.float32)
    else:
        p_col = np.array([105.0, 238.0, 212.0], dtype=np.float32)
    glow_a = np.clip(patch_core * (0.48 + 0.32 * load_mag), 0.0, 0.88)
    g_col = g_col * (1.0 - glow_a[:, :, None]) + p_col[None, None, :] * glow_a[:, :, None]

    # 失控突破极限时的地面红色脉冲波纹
    if breach > 0.1:
        ripple = np.exp(-((g_dist - (0.65 + (breach * 1.1) % 0.9)) / 0.09) ** 2) * 0.55
        g_col[:, :, 0] = np.clip(g_col[:, :, 0] + ripple * 220.0, 0, 255)
        g_col[:, :, 1] = np.clip(g_col[:, :, 1] + ripple * 70.0, 0, 255)
        g_col[:, :, 2] = np.clip(g_col[:, :, 2] + ripple * 60.0, 0, 255)

    g_alpha = np.where(valid_g, np.clip(stage_fade * 0.72 + ao * 0.35 + glow_a * 0.55, 0.0, 0.96), 0.0)
    # ---- 分层渲染确保真实 3D 遮挡：先合成地面层 → 再画地面摩擦圆与力矢量 → 最后把 3D 轮胎本体严密叠在圆圈上方！ ----
    ground_rgba = np.zeros((rh, rw, 4), dtype=np.uint8)
    ground_rgba[:, :, :3] = np.clip(g_col, 0, 255).astype(np.uint8)
    ground_rgba[:, :, 3] = np.clip(g_alpha * 255.0, 0, 255).astype(np.uint8)
    ground_im = Image.fromarray(ground_rgba, "RGBA").resize((pw, ph), Image.Resampling.LANCZOS)
    im.paste(ground_im, (ox, oy), ground_im)

    # 3D 透视投影地面摩擦圆环 + 刻度 + 力矢量（位于地面 y=0，将被 3D 轮胎本体自然遮挡后半段！）
    def P(x, y, z):
        return _proj3d((x, y, z), cam, fwd, right, up, tan_half, aspect, pw, ph, ox, oy)

    R_dry = 1.98
    R_cur = mix(1.98, 1.42, wet)
    ov_ring = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od_r = ImageDraw.Draw(ov_ring)

    if wet > 0.05:
        dry_pts = [P(R_dry * math.cos(math.radians(a)), 0.01, R_dry * math.sin(math.radians(a))) for a in range(0, 365, 5)]
        for k in range(0, len(dry_pts) - 1, 2):
            if dry_pts[k] and dry_pts[k + 1]:
                od_r.line([dry_pts[k], dry_pts[k + 1]], fill=(*MIST, 145), width=3)

    ring_col = CORAL if (breach > 0.15 or esp_cut > 0.1) else MINT
    cur_pts = [P(R_cur * math.cos(math.radians(a)), 0.01, R_cur * math.sin(math.radians(a))) for a in range(0, 365, 5)]
    cur_pts_ok = [p for p in cur_pts if p is not None]
    if len(cur_pts_ok) > 3:
        od_r.polygon(cur_pts_ok, fill=(*_rgb(ring_col), 24))
        od_r.line(cur_pts_ok, fill=(*_rgb(ring_col), 235), width=6)
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        p0 = P((R_cur - 0.10) * math.cos(rad), 0.01, (R_cur - 0.10) * math.sin(rad))
        p1 = P(R_cur * math.cos(rad), 0.01, R_cur * math.sin(rad))
        if p0 and p1:
            od_r.line([p0, p1], fill=(*_rgb(ring_col), 160), width=2)

    ax_p0, ax_p1 = P(-R_dry * 1.12, 0.01, 0.0), P(R_dry * 1.12, 0.01, 0.0)
    az_p0, az_p1 = P(0.0, 0.01, -R_dry * 1.12), P(0.0, 0.01, R_dry * 1.12)
    if ax_p0 and ax_p1:
        od_r.line([ax_p0, ax_p1], fill=(*MIST, 95), width=2)
    if az_p0 and az_p1:
        od_r.line([az_p0, az_p1], fill=(*MIST, 95), width=2)

    def _arrow3d(x_t, z_t, col, w=8):
        p_s = P(0.0, 0.02, 0.0)
        p_e = P(x_t, 0.02, z_t)
        if not (p_s and p_e):
            return None
        c_rgb = _rgb(col)
        od_r.line([p_s, p_e], fill=(*c_rgb, 245), width=w)
        L = math.hypot(x_t, z_t)
        if L > 0.12:
            ux, uz = x_t / L, z_t / L
            px, pz = -uz, ux
            a1 = P(x_t - ux * 0.24 + px * 0.12, 0.02, z_t - uz * 0.24 + pz * 0.12)
            a2 = P(x_t - ux * 0.24 - px * 0.12, 0.02, z_t - uz * 0.24 - pz * 0.12)
            if a1 and a2:
                od_r.polygon([p_e, a1, a2], fill=(*c_rgb, 250))
        return p_e

    vx_w = vx_norm * R_dry
    vy_w = -vy_norm * R_dry
    if abs(vx_norm) > 0.05:
        _arrow3d(0.0, vx_w, SKY, w=8)
    if abs(vy_norm) > 0.05:
        _arrow3d(vy_w, 0.0, CORAL if (breach > 0.2 and esp_cut < 0.5) else AMBER, w=8)
    if abs(vx_norm) > 0.05 and abs(vy_norm) > 0.05:
        p_vx = P(0.0, 0.02, vx_w)
        p_vy = P(vy_w, 0.02, 0.0)
        p_res = P(vy_w, 0.02, vx_w)
        if p_vx and p_vy and p_res:
            od_r.line([p_vx, p_res], fill=(*MIST, 140), width=2)
            od_r.line([p_vy, p_res], fill=(*MIST, 140), width=2)
        _arrow3d(vy_w, vx_w, CORAL if breach > 0.15 else ORANGE, w=11)

    im.paste(Image.alpha_composite(im.convert("RGBA"), ov_ring).convert("RGB"))

    # 独立轮胎本体缓冲区（只含 3D 轮胎与轮毂，不覆盖地面，叠在摩擦圆之上实现 100% 真实 3D 遮挡！）
    rgb = np.zeros((rh, rw, 3), dtype=np.float32)
    alpha = np.zeros((rh, rw), dtype=np.float32)
    t_buf = np.full((rh, rw), 1e9, dtype=np.float32)

    # 主光（顶部柔光箱）+ 冷青轮廓补光 + 视线方向
    L1 = np.array([0.38, 0.82, 0.43], dtype=np.float32)
    L1 /= np.linalg.norm(L1)
    L2 = np.array([-0.68, 0.42, -0.58], dtype=np.float32)
    L2 /= np.linalg.norm(L2)
    V_dir = -rd  # 指向相机

    # ---- 2. 3D 轮胎外胎面（圆柱面 + 倒角胎肩 + 4 道排水沟 + 立体 V 型花纹法线起伏） ----
    A = rd_x * rd_x + rd_y * rd_y
    B = 2.0 * (ro_x * rd_x + ro_y * rd_y)
    C = ro_x * ro_x + ro_y * ro_y - R * R
    disc = B * B - 4.0 * A * C
    hit_cyl = disc >= 0.0
    sqrt_d = np.sqrt(np.maximum(disc, 0.0))
    t_c1 = (-B - sqrt_d) / np.where(A > 1e-6, 2.0 * A, 1.0)
    hz = ro_z + t_c1 * rd_z
    valid_cyl = hit_cyl & (t_c1 > 0.1) & (t_c1 < t_buf) & (np.abs(hz) <= half_w)

    if np.any(valid_cyl):
        hx = ro_x + t_c1 * rd_x
        hy = ro_y + t_c1 * rd_y
        # 局部法线
        nx = hx / R
        ny = hy / R
        # 胎肩圆角坡度（靠近 |hz| -> half_w 时法线轻微外倾，营造真实圆润胎肩）
        sh = np.clip((np.abs(hz) / half_w - 0.72) / 0.28, 0.0, 1.0)
        nz = np.sign(hz) * (sh ** 1.6) * 0.58
        # 胎面坐标 (theta, hz)
        theta = np.arctan2(hy, hx) + spin

        # 4 道深纵向排水沟（真实 285 宽胎花纹结构）
        g1 = np.exp(-((np.abs(hz) - 0.105) / 0.024) ** 4)
        g2 = np.exp(-((np.abs(hz) - 0.255) / 0.026) ** 4)
        grooves = np.maximum(g1, g2)

        # 斜向 V 型性能胎块与细刀槽（随 spin 真实转动）
        v_phase = theta * 34.0 + np.abs(hz) * 16.0
        sipe = np.clip((np.sin(v_phase) - 0.72) / 0.28, 0.0, 1.0) * (1.0 - grooves)
        shoulder_block = np.clip((np.sin(theta * 24.0 - np.abs(hz) * 8.0) - 0.65) / 0.35, 0.0, 1.0) * (np.abs(hz) > 0.27)
        tread_cut = np.clip(grooves * 0.95 + sipe * 0.55 + shoulder_block * 0.65, 0.0, 1.0)

        # 法线扰动（让每个胎块边缘吃进顶部柔光箱高光！）
        bump_t = np.cos(v_phase) * 0.14 * (1.0 - grooves)
        # 切向向量 T_theta = (-ny, nx, 0)
        nx = nx - ny * bump_t
        ny = ny + nx * bump_t
        n_len = np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
        nx, ny, nz = nx / n_len, ny / n_len, nz / n_len

        # 局部法线旋回世界坐标系 R_y(+ang_s)
        wnx = nx * cs - nz * sn
        wny = ny
        wnz = nx * sn + nz * cs

        nd1 = np.maximum(0.0, wnx * L1[0] + wny * L1[1] + wnz * L1[2])
        nd2 = np.maximum(0.0, wnx * L2[0] + wny * L2[1] + wnz * L2[2])
        # 半角高光（橡胶微缎面光泽）
        hx_v = L1[0] + V_dir[:, :, 0]
        hy_v = L1[1] + V_dir[:, :, 1]
        hz_v = L1[2] + V_dir[:, :, 2]
        h_len = np.sqrt(hx_v * hx_v + hy_v * hy_v + hz_v * hz_v + 1e-8)
        spec = np.maximum(0.0, (wnx * hx_v + wny * hy_v + wnz * hz_v) / h_len) ** 22.0
        # 菲涅尔轮廓高光（强化 3D 体积感）
        ndv = np.clip(wnx * V_dir[:, :, 0] + wny * V_dir[:, :, 1] + wnz * V_dir[:, :, 2], 0.0, 1.0)
        fresnel = ((1.0 - ndv) ** 3.0) * 0.42

        # 顶部柔光箱 HDRI 镜面带反射（让曲面橡胶胎肩呈现真实摄影棚级立体反光！）
        ref_y = 2.0 * ndv * wny - V_dir[:, :, 1]
        ref_x = 2.0 * ndv * wnx - V_dir[:, :, 0]
        softbox = np.exp(-((ref_y - 0.78) / 0.24) ** 2) * np.exp(-((ref_x - 0.15) / 0.55) ** 2) * (1.0 - grooves * 0.85)

        # 底部接触印迹反光（让胎底自然吃进地面压力光）
        bot_glow = np.clip((0.28 - (hy + R)) / 0.28, 0.0, 1.0) ** 2 * 0.30

        albedo = (1.0 - tread_cut * 0.65) * (1.0 - sh * 0.14)
        # 湿滑工况下，胎面与排水沟呈现冷青湿润水膜高光
        wet_spec = wet * (spec ** 0.65) * 105.0 + wet * grooves * nd1 * 44.0
        c_r = albedo * (22.0 + nd1 * 62.0 + nd2 * 16.0) + spec * 72.0 + softbox * 58.0 + wet_spec * 0.72 + fresnel * 58.0 + bot_glow * p_col[0]
        c_g = albedo * (26.0 + nd1 * 68.0 + nd2 * 28.0) + spec * 80.0 + softbox * 68.0 + wet_spec * 0.95 + fresnel * 92.0 + bot_glow * p_col[1]
        c_b = albedo * (31.0 + nd1 * 74.0 + nd2 * 36.0) + spec * 88.0 + softbox * 76.0 + wet_spec * 1.15 + fresnel * 114.0 + bot_glow * p_col[2]

        m = valid_cyl
        rgb[:, :, 0] = np.where(m, np.clip(c_r, 0, 255), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(m, np.clip(c_g, 0, 255), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(m, np.clip(c_b, 0, 255), rgb[:, :, 2])
        alpha = np.where(m, 1.0, alpha)
        t_buf = np.where(m, t_c1, t_buf)

    # ---- 3. 3D 外侧胎壁（真圆弧胎肩 + 立体胎侧筋条 + 护唇高光） ----
    hit_sw = np.abs(rd_z) > 1e-5
    t_sw = np.where(hit_sw, (half_w - ro_z) / np.where(hit_sw, rd_z, 1.0), 1e9)
    sx = ro_x + t_sw * rd_x
    sy = ro_y + t_sw * rd_y
    sr = np.sqrt(sx * sx + sy * sy)
    valid_sw = hit_sw & (t_sw > 0.1) & (t_sw < t_buf) & (sr <= R) & (sr >= r_rim)

    if np.any(valid_sw):
        u_sw = (sr - r_rim) / max(1e-4, R - r_rim)
        # 真实圆弧鼓包胎壁法线
        bulge = np.cos(u_sw * math.pi) * -0.44
        lnx = (sx / np.maximum(sr, 1e-4)) * bulge
        lny = (sy / np.maximum(sr, 1e-4)) * bulge
        lnz = np.ones_like(sr)
        nl = np.sqrt(lnx * lnx + lny * lny + lnz * lnz)
        lnx, lny, lnz = lnx / nl, lny / nl, lnz / nl
        wnx = lnx * cs - lnz * sn
        wny = lny
        wnz = lnx * sn + lnz * cs

        nd1 = np.maximum(0.0, wnx * L1[0] + wny * L1[1] + wnz * L1[2])
        nd2 = np.maximum(0.0, wnx * L2[0] + wny * L2[1] + wnz * L2[2])
        hx_sw = L1[0] + V_dir[:, :, 0]
        hy_sw = L1[1] + V_dir[:, :, 1]
        hz_sw = L1[2] + V_dir[:, :, 2]
        hl_sw = np.sqrt(hx_sw * hx_sw + hy_sw * hy_sw + hz_sw * hz_sw + 1e-8)
        spec_sw = np.maximum(0.0, (wnx * hx_sw + wny * hy_sw + wnz * hz_sw) / hl_sw) ** 28.0
        # 精细同心胎壁浮雕筋条 + 护唇边微反光 + 米其林式胎侧微刻纹
        rib = np.exp(-((sr - 0.84) / 0.012) ** 2) * 0.28 + np.exp(-((sr - 0.73) / 0.010) ** 2) * 0.22 + np.exp(-((sr - (r_rim + 0.018)) / 0.012) ** 2) * 0.42
        sw_ang = np.arctan2(sy, sx) + spin
        sipe_sw = ((np.abs(sr - 0.785) < 0.028) & (np.sin(sw_ang * 120.0) > 0.3) & (np.sin(sw_ang * 2.0) > 0.45)).astype(np.float32) * 14.0

        c_r = 16.0 + nd1 * 44.0 + nd2 * 14.0 + spec_sw * 52.0 + rib * 42.0 + sipe_sw
        c_g = 20.0 + nd1 * 50.0 + nd2 * 22.0 + spec_sw * 58.0 + rib * 50.0 + sipe_sw
        c_b = 24.0 + nd1 * 56.0 + nd2 * 28.0 + spec_sw * 64.0 + rib * 58.0 + sipe_sw

        m = valid_sw
        rgb[:, :, 0] = np.where(m, np.clip(c_r, 0, 255), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(m, np.clip(c_g, 0, 255), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(m, np.clip(c_b, 0, 255), rgb[:, :, 2])
        alpha = np.where(m, 1.0, alpha)
        t_buf = np.where(m, t_sw, t_buf)

    # ---- 4. 真 3D 多层深凹轮毂系统（三层真实 Z 深度：深凹内腔刹车盘 z-0.22 → 立体红卡钳 z-0.16 → 抛物面深凹 826M 锻造 Y 辐 z-0.05..z-0.15） ----
    # 层 4A：深凹后层——通风拉丝金属刹车盘 + 暗腔（z = half_w - 0.22）
    t_rot = np.where(hit_sw, (half_w - 0.22 - ro_z) / np.where(hit_sw, rd_z, 1.0), 1e9)
    bx = ro_x + t_rot * rd_x
    by = ro_y + t_rot * rd_y
    br = np.sqrt(bx * bx + by * by)
    valid_rot = hit_sw & (t_rot > 0.1) & (t_rot < t_buf) & (br < r_rim + 0.015)
    if np.any(valid_rot):
        ang_b = np.arctan2(by, bx) + spin
        is_rotor = (br > 0.20) & (br < 0.54)
        # 放射状细密通风打孔 + 同心拉丝光泽
        drill = (np.sin(ang_b * 12.0 + br * 6.0) > 0.93) & (np.sin(br * 44.0) > 0.78)
        aniso = 0.84 + 0.16 * np.cos(ang_b * 2.0 - 0.8)
        rot_v = (90.0 + 12.0 * np.sin(br * 85.0)) * aniso * np.where(drill, 0.35, 1.0)
        # 深凹内壁阴影（外圈轮桶暗影）
        barrel_ao = np.clip(1.0 - np.clip((br - 0.44) / 0.20, 0.0, 1.0) * 0.55, 0.35, 1.0)
        cr = np.where(is_rotor, rot_v * 0.90 * barrel_ao, 11.0)
        cg = np.where(is_rotor, rot_v * 0.96 * barrel_ao, 16.0)
        cb = np.where(is_rotor, rot_v * 1.05 * barrel_ao, 22.0)
        m = valid_rot
        rgb[:, :, 0] = np.where(m, np.clip(cr, 0, 255), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(m, np.clip(cg, 0, 255), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(m, np.clip(cb, 0, 255), rgb[:, :, 2])
        alpha = np.where(m, 1.0, alpha)
        t_buf = np.where(m, t_rot, t_buf)

    # 层 4B：中层——固定立体红色 M 刹车卡钳（z = half_w - 0.16，悬浮在刹车盘前方，不随车轮旋转！）
    t_cal = np.where(hit_sw, (half_w - 0.16 - ro_z) / np.where(hit_sw, rd_z, 1.0), 1e9)
    cx_k = ro_x + t_cal * rd_x
    cy_k = ro_y + t_cal * rd_y
    cr_k = np.sqrt(cx_k * cx_k + cy_k * cy_k)
    ang_cal = np.arctan2(cy_k, cx_k)
    valid_cal = hit_sw & (t_cal > 0.1) & (t_cal < t_buf) & (cr_k > 0.35) & (cr_k < 0.57) & (ang_cal > 2.15) & (ang_cal < 3.05)
    if np.any(valid_cal):
        # 立体倒角光泽 + M 卡钳顶面高光
        edge_c = np.clip((cr_k - 0.35) / 0.04, 0.0, 1.0) * np.clip((0.57 - cr_k) / 0.04, 0.0, 1.0)
        cal_hi = (0.78 + 0.32 * np.clip(cy_k / 0.55, 0.0, 1.0)) * (0.75 + 0.25 * edge_c)
        m = valid_cal
        rgb[:, :, 0] = np.where(m, np.clip(232.0 * cal_hi, 0, 255), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(m, np.clip(42.0 * cal_hi, 0, 255), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(m, np.clip(38.0 * cal_hi, 0, 255), rgb[:, :, 2])
        alpha = np.where(m, 1.0, alpha)
        t_buf = np.where(m, t_cal, t_buf)

    # 层 4C：前层——真 3D 抛物面深凹锻造 826M 双五辐 Y 爪（外缘 z-0.04 向中心深凹至 z-0.14，带金属倒角法线高光！）
    t_rim0 = np.where(hit_sw, (half_w - 0.08 - ro_z) / np.where(hit_sw, rd_z, 1.0), 1e9)
    rx0 = ro_x + t_rim0 * rd_x
    ry0 = ro_y + t_rim0 * rd_y
    rr0 = np.sqrt(rx0 * rx0 + ry0 * ry0)
    # 一次抛物面深度精修：外缘靠前、中心深凹，产生真实 3D 轮毂盆形透视！
    z_dish = (half_w - 0.035) - 0.115 * np.clip(1.0 - (rr0 / max(r_rim, 1e-4)) ** 1.4, 0.0, 1.0)
    t_rim = np.where(hit_sw, (z_dish - ro_z) / np.where(hit_sw, rd_z, 1.0), 1e9)
    rx = ro_x + t_rim * rd_x
    ry = ro_y + t_rim * rd_y
    rr = np.sqrt(rx * rx + ry * ry)
    ang_rot = np.arctan2(ry, rx) + spin

    y_split = np.clip((rr - 0.23) / 0.37, 0.0, 1.0) * 0.34
    ang_mod = np.mod(ang_rot, 2.0 * math.pi / 5.0) - math.pi / 5.0
    d_arm1 = np.abs(ang_mod - y_split) * np.maximum(rr, 0.18)
    d_arm2 = np.abs(ang_mod + y_split) * np.maximum(rr, 0.18)
    d_spoke = np.minimum(d_arm1, d_arm2)
    is_spoke = (d_spoke < 0.037) & (rr > 0.14) & (rr < r_rim - 0.018)
    is_spoke_hi = (d_spoke < 0.015) & is_spoke
    is_lip = (rr >= r_rim - 0.044) & (rr <= r_rim + 0.015)
    is_hub = rr <= 0.168
    is_metal = is_spoke | is_lip | is_hub
    valid_rim = hit_sw & (t_rim > 0.1) & (t_rim < t_buf) & (rr <= r_rim + 0.015) & is_metal

    if np.any(valid_rim):
        # 抛物面深凹法线（中心法线向内微倾，边缘金属拉丝高光更立体！）
        dish_slope = 0.28 * (rr / max(r_rim, 1e-4))
        lnx = -(rx / np.maximum(rr, 1e-4)) * dish_slope
        lny = -(ry / np.maximum(rr, 1e-4)) * dish_slope
        lnz = np.ones_like(rr)
        nl = np.sqrt(lnx * lnx + lny * lny + lnz * lnz)
        lnx, lny, lnz = lnx / nl, lny / nl, lnz / nl
        wnx = lnx * cs - lnz * sn
        wny = lny
        wnz = lnx * sn + lnz * cs

        nd1 = np.maximum(0.22, wnx * L1[0] + wny * L1[1] + wnz * L1[2])
        hx_v = L1[0] + V_dir[:, :, 0]
        hy_v = L1[1] + V_dir[:, :, 1]
        hz_v = L1[2] + V_dir[:, :, 2]
        h_len = np.sqrt(hx_v * hx_v + hy_v * hy_v + hz_v * hz_v + 1e-8)
        spec_m = np.maximum(0.0, (wnx * hx_v + wny * hy_v + wnz * hz_v) / h_len) ** 22.0

        rim_shade = (0.68 + 0.36 * (rr / r_rim)) * nd1
        base_m = np.where(is_lip, 206.0, np.where(is_spoke_hi, 186.0, 114.0))
        # 5 颗轮毂螺栓孔凹槽
        lug = (np.abs(rr - 0.125) < 0.022) & (np.cos(ang_rot * 5.0) > 0.92)
        base_m = np.where(lug, 34.0, base_m)

        m_r = base_m * rim_shade + spec_m * 112.0
        m_g = (base_m + 7.0) * rim_shade + spec_m * 122.0
        m_b = (base_m + 16.0) * rim_shade + spec_m * 132.0

        # 中心蓝白徽标
        is_cap = rr < 0.082
        cap_q = (rx * np.cos(spin) - ry * np.sin(spin)) * (rx * np.sin(spin) + ry * np.cos(spin)) > 0
        m_r = np.where(is_cap, np.where(cap_q, 52.0, 224.0), m_r)
        m_g = np.where(is_cap, np.where(cap_q, 162.0, 232.0), m_g)
        m_b = np.where(is_cap, np.where(cap_q, 236.0, 240.0), m_b)

        m = valid_rim
        rgb[:, :, 0] = np.where(m, np.clip(m_r, 0, 255), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(m, np.clip(m_g, 0, 255), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(m, np.clip(m_b, 0, 255), rgb[:, :, 2])
        alpha = np.where(m, 1.0, alpha)
        t_buf = np.where(m, t_rim, t_buf)

    # 将 3D 轮胎本体严密合成在地面摩擦圆与箭头之上（彻底修复“圆圈画在轮胎上面”的遮挡错误！）
    patch_rgba = np.zeros((rh, rw, 4), dtype=np.uint8)
    patch_rgba[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    patch_rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    patch_im = Image.fromarray(patch_rgba, "RGBA").resize((pw, ph), Image.Resampling.LANCZOS)
    im.paste(patch_im, (ox, oy), patch_im)

    return {
        "center": P(0.0, 0.02, 0.0),
        "accel_tip": P(-R_dry * 0.88, 0.02, -0.25),
        "steer_tip": P(0.25, 0.02, R_dry * 0.88),
        "dry_edge": P(R_dry * 0.68, 0.02, -R_dry * 0.62),
        "tire_top": P(0.0, R * 1.98, 0.0),
        "patch": P(0.0, 0.02, half_w * 0.6),
    }


def headlight_beam(im, cx, cy, angle_deg=0.0, length=230, spread=30):
    """顶视夜行车灯光锥 + 尾灯微红湿滑地面倒影（随车头方向实时偏转）。"""
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    # angle_deg 与 VehicleKit.top 一致：0 朝上，逆时针为正
    rad = math.radians(-angle_deg - 90.0)
    fx_d, fy_d = math.cos(rad), math.sin(rad)
    rx_d, ry_d = -fy_d, fx_d
    # 车头双光锥
    for side in (-24, 24):
        sx, sy = cx + fx_d * 68 + rx_d * side, cy + fy_d * 68 + ry_d * side
        ex, ey = sx + fx_d * length, sy + fy_d * length
        p1 = (ex + rx_d * (spread + 18), ey + ry_d * (spread + 18))
        p2 = (ex - rx_d * (spread - 6), ey - ry_d * (spread - 6))
        od.polygon([(sx, sy), p1, p2], fill=(255, 248, 224, 48))
    # 车尾微红地面反光
    tx, ty = cx - fx_d * 86, cy - fy_d * 86
    od.ellipse((tx - 46, ty - 34, tx + 46, ty + 34), fill=(235, 58, 52, 42))
    ov = ov.filter(ImageFilter.GaussianBlur(14))
    im.paste(Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB"))


def rain_streaks(im, f=0, density=24, alpha=34):
    """雨夜极克制斜向细雨丝（低透明，不抢主体）。"""
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for k in range(density):
        rx = (k * 173 + f * 17) % (W + 120) - 60
        ry = (k * 251 + f * 64) % (H + 160) - 80
        ln = 42 + (k % 3) * 18
        od.line([(rx, ry), (rx - ln * 0.28, ry + ln)], fill=(205, 230, 240, alpha), width=2)
    im.paste(ov, (0, 0), ov)


def spotlight(im, focus_box, dim=0.36):
    """舞台聚光灯：轻微压暗焦点区以外的非重点区域，牵引观众视线（非荧光特效）。"""
    x0, y0, x1, y1 = [int(v) for v in focus_box]
    mask = Image.new("L", im.size, int(round(255 * clamp(dim))))
    ImageDraw.Draw(mask).rounded_rectangle((x0, y0, x1, y1), radius=36, fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(28))
    dark = Image.new("RGB", im.size, (3, 10, 16))
    im.paste(Image.composite(dark, im, mask))


SAFE_X = 64  # 左右文字安全边距


def callout(im, ax, ay, tx, ty, title_s, sub_s="", col=AMBER, align=None, progress=1.0, face_w=300):
    """无框工程引出线（rules §20）：锚点 → 折线生长 → 横线展开 → 文字浮出。
    文字块自动锁定在左右 SAFE_X 安全边距内，绝不出画；tx 只用来判断左右（< 540 为左侧）。
    标题 23 px / 副标 17 px，每镜建议 ≤ 2 处。align="left"/"right" 可强制方向。"""
    p = clamp(progress)
    if p <= 0.01:
        return
    left = (align == "left") if align in ("left", "right") else (tx < W // 2)
    edge = SAFE_X if left else W - SAFE_X
    inner = edge + face_w if left else edge - face_w
    c = _rgb(col)
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    u0 = ease_out(clamp(p / 0.25))
    od.ellipse((ax - 10, ay - 10, ax + 10, ay + 10), outline=(*c, int(140 * u0)), width=2)
    od.ellipse((ax - 4, ay - 4, ax + 4, ay + 4), fill=(*c, int(250 * u0)))
    u1 = ease_out(clamp((p - 0.08) / 0.42))
    if u1 > 0:
        od.line([(ax, ay), (mix(ax, inner, u1), mix(ay, ty, u1))], fill=(*c, 220), width=2)
    u2 = ease_out(clamp((p - 0.40) / 0.30))
    if u2 > 0:
        od.line([(inner, ty), (mix(inner, edge, u2), ty)], fill=(*c, 215), width=2)
    u3 = ease_out(clamp((p - 0.52) / 0.48))
    if u3 > 0.02:
        anc_t, anc_s = ("lb", "lt") if left else ("rb", "rt")
        dy = int((1.0 - u3) * 10)
        _draw_mixed(od, edge, ty - 12 + dy, title_s, 23, (*c, int(252 * u3)), max_w=face_w, anchor=anc_t, stroke_alpha=int(190 * u3))
        if sub_s:
            _draw_mixed(od, edge, ty + 12 + dy, sub_s, 17, (*IVORY, int(225 * u3)), max_w=face_w, anchor=anc_s, stroke_alpha=int(170 * u3))
    im.paste(ov, (0, 0), ov)


def hero_metric(im, cx, cy, big, unit="", label_s="", col=AMBER, big_size=96, t=1.0):
    """v3.0 重锤缩放卡位大数字（1.24x → 1.00x 阻尼砸落 + 强调细线展开 + 智能中英混排说明）。"""
    u = clamp(t)
    if u <= 0.01:
        return
    sc = mix(1.24, 1.00, snap_out(u))
    cur_sz = max(32, int(round(big_size * sc)))
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    a = int(round(255 * ease_out(clamp(u / 0.45))))
    c = _rgb(col)
    # 主大数字
    _draw_mixed(od, cx, cy, str(big), cur_sz, (*c, a), cjk_track=1, max_w=860, anchor="mm", stroke_alpha=int(150 * (a / 255.0)))
    if unit:
        bw, _, _ = _measure_mixed(_split_mixed(str(big)), cur_sz, 1)
        _draw_mixed(od, int(cx + bw / 2 + 12), cy + int(cur_sz * 0.16), unit, 30, (*MIST, a), cjk_track=1, max_w=240, anchor="lm", stroke_alpha=int(130 * (a / 255.0)))
    # 强调细线从中心向两侧展开
    lw = int(115 * ease_out(clamp((u - 0.12) / 0.55)))
    if lw > 4:
        od.line([(cx - lw, cy + int(big_size * 0.62)), (cx + lw, cy + int(big_size * 0.62))], fill=(*c, a), width=3)
    if label_s and u > 0.22:
        ul = ease_out(clamp((u - 0.22) / 0.55))
        al = int(round(255 * ul))
        _draw_mixed(od, cx, cy + int(big_size * 0.62) + 34 + int((1.0 - ul) * 12), label_s, 27, (*IVORY, al), cjk_track=1, max_w=820, anchor="mm", stroke_alpha=int(135 * ul))
    im.paste(ov, (0, 0), ov)


def odometer_num(im, cx, cy, val_from: float, val_to: float, t: float, fmt: str = "{:.2f}", suffix: str = "", size: int = 56, col=MINT):
    """机械里程表滚轮数字：数值按位竖向滚动落位（带裁剪窗口，模拟高端仪表盘机械翻滚）。"""
    u = clamp(t)
    val = mix(val_from, val_to, ease_out(u))
    s_cur = fmt.format(val)
    band_h = int(size * 1.45)
    band = Image.new("RGBA", (W, band_h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(band)
    c = _rgb(col)
    # 滚动中的轻微竖向位移与惯性落位
    roll_off = int(math.sin(u * math.pi * 3.0) * (1.0 - u) * (size * 0.24)) if u < 0.98 else 0
    full_s = f"{s_cur}{suffix}"
    _draw_mixed(bd, cx, band_h // 2 + roll_off, full_s, size, (*c, int(255 * ease_out(clamp(u / 0.25)))), cjk_track=1, max_w=520, anchor="mm", stroke_alpha=145)
    im.paste(band, (0, int(cy - band_h // 2)), band)


def split_divider(im, x, y0, y1, col=MIST):
    """极简细竖线分栏，替代笨重双卡片方框。"""
    ImageDraw.Draw(im).line([(x, y0), (x, y1)], fill=_rgb(col), width=2)


def ring_breakdown(im, cx, cy, r, frac, center_big, center_sub="", items=(), col_main=AMBER, col_rest=MINT, u=1.0):
    """v2.0 无底框 365° 精密环形刻度盘（取代大黑框塞 36 个方块），可附带外部场景引出线 items=[(ang_deg, title, sub)]。"""
    d = ImageDraw.Draw(im)
    # 外圈 72 个精密刻度线
    for k in range(72):
        a = math.radians(-90 + k * 5)
        r0 = r + (14 if k % 6 == 0 else 8)
        r1 = r + 24
        d.line([(cx + r0 * math.cos(a), cy + r0 * math.sin(a)),
                (cx + r1 * math.cos(a), cy + r1 * math.sin(a))], fill=SLATE, width=2)
    # 主占比弧段（随 u 平滑生长）与次占比弧段
    sweep_main = 360.0 * clamp(frac) * ease_out(clamp(u))
    d.arc((cx - r, cy - r, cx + r, cy + r), -90, -90 + 360, fill=(32, 62, 74), width=22)
    if sweep_main > 1:
        d.arc((cx - r, cy - r, cx + r, cy + r), -90, -90 + sweep_main, fill=_rgb(col_main), width=22)
    if u > 0.6 and frac < 0.98:
        d.arc((cx - r, cy - r, cx + r, cy + r), -90 + sweep_main + 4, 266, fill=_rgb(col_rest), width=16)
    # 中心无框巨幅数字
    txt(im, cx, cy - 18, center_big, 82, col_main, "mm", r * 1.5, latin=True, stroke=True)
    if center_sub:
        txt(im, cx, cy + 48, center_sub, 27, IVORY, "mm", r * 1.5, stroke=True)
    # 外部场景引出线
    for idx_i, (ang_deg, t_s, s_s) in enumerate(items):
        iu = stagger(u, idx_i, len(items), span=0.4)
        if iu <= 0.05:
            continue
        rad = math.radians(ang_deg)
        ax, ay = int(cx + (r + 24) * math.cos(rad)), int(cy + (r + 24) * math.sin(rad))
        is_right = math.cos(rad) >= 0
        tx = int(cx + (r + 115) * (1 if is_right else -1))
        ty = int(cy + (r + 75) * math.sin(rad))
        callout(im, ax, ay, tx, ty, t_s, s_s, col=col_main if idx_i < len(items) - 1 else col_rest,
                align="right" if is_right else "left")


# ============================================================
# 3D 透视窗：图解为主 + 3D 为辅（visual_mix.md B 类镜头）
# ============================================================
_SEQ_CACHE = {}


def load_seq(seq_dir, sec, fps=FPS, n_frames=None, alpha=True):
    """读 three_render.mjs 输出的序列帧（f_00000.png/jpg），越界自动夹到首尾帧。返回 RGBA。"""
    seq_dir = Path(seq_dir)
    key = str(seq_dir)
    if key not in _SEQ_CACHE:
        files = sorted(seq_dir.glob("f_*.png")) or sorted(seq_dir.glob("f_*.jpg"))
        if not files:
            raise FileNotFoundError(f"序列为空: {seq_dir}")
        _SEQ_CACHE[key] = files
    files = _SEQ_CACHE[key]
    n = min(len(files), n_frames or len(files))
    fi = max(0, min(n - 1, int(round(sec * fps))))
    return Image.open(files[fi]).convert("RGBA")


def _alpha_mul(img, k):
    if k >= 0.995:
        return img
    r, g, b, a = img.split()
    return Image.merge("RGBA", (r, g, b, a.point(lambda v: int(v * max(0.0, k)))))


def xray_window(im, car, part, car_anchor, scr_anchor, zoom=1.0, car_alpha=0.46,
                part_anchor=None, part_scale=1.0, progress=1.0):
    """前轮 X-Ray 透视（rules §26）：真车图以 car_anchor（车图像素，如前轮心）为中心推近到 scr_anchor，
    progress 0→1 时 zoom 从 1 推到目标并把车身淡到 car_alpha，最后把 3D 透明部件 part 叠在同一锚点。
    car / part 为 RGBA。part_anchor 为部件图内对齐点（默认中心）。"""
    u = ease(clamp(progress))
    z = mix(1.0, zoom, u)
    cw, ch = int(car.width * z), int(car.height * z)
    if cw < 4 or ch < 4:
        return
    car_z = car.resize((cw, ch), Image.Resampling.BILINEAR)
    x0 = int(round(scr_anchor[0] - car_anchor[0] * z))
    y0 = int(round(scr_anchor[1] - car_anchor[1] * z))
    im.paste(_alpha_mul(car_z, mix(1.0, car_alpha, u)), (x0, y0), _alpha_mul(car_z, mix(1.0, car_alpha, u)))
    if part is not None and u > 0.35:
        pk = ease_out(clamp((u - 0.35) / 0.65))
        pw, ph = int(part.width * part_scale), int(part.height * part_scale)
        pz = part.resize((pw, ph), Image.Resampling.BILINEAR) if part_scale != 1.0 else part
        pa = part_anchor or (part.width / 2, part.height / 2)
        px = int(round(scr_anchor[0] - pa[0] * part_scale))
        py = int(round(scr_anchor[1] - pa[1] * part_scale))
        pz = _alpha_mul(pz, pk)
        im.paste(pz, (px, py), pz)


def inset_3d(im, part, rect, readouts=(), col=MINT, progress=1.0, side="right", vignette=True):
    """3D 小窗 + 同步 2D 读数（visual_mix.md §3）：part（RGBA 3D 帧）等比放进 rect=(x,y,w,h)，
    readouts=[(标签, 数值文本, 颜色), ...] 竖排在小窗外侧（side="right"/"left"），无大卡片。"""
    u = ease_out(clamp(progress))
    if u <= 0.02:
        return
    x, y, w, h = rect
    sc = min(w / part.width, h / part.height)
    pw, ph = max(2, int(part.width * sc)), max(2, int(part.height * sc))
    pz = part.resize((pw, ph), Image.Resampling.BILINEAR)
    if vignette:
        ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov).rounded_rectangle((x, y, x + w, y + h), 22, fill=(4, 14, 22, int(120 * u)), outline=(*_rgb(col), int(120 * u)), width=2)
        im.paste(ov, (0, 0), ov)
    pz = _alpha_mul(pz, u)
    im.paste(pz, (x + (w - pw) // 2, y + (h - ph) // 2), pz)
    if readouts:
        ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        rx = x + w + 26 if side == "right" else x - 26
        anc = "lm" if side == "right" else "rm"
        for k, (lab_s, val_s, c2) in enumerate(readouts):
            ku = stagger(u, k, max(1, len(readouts)), span=0.6)
            yy = y + 40 + k * 86
            _draw_mixed(od, rx, yy, lab_s, 18, (*MIST, int(230 * ku)), anchor=anc, max_w=W - 2 * SAFE_X, stroke_alpha=150)
            _draw_mixed(od, rx, yy + 34, val_s, 34, (*_rgb(c2), int(252 * ku)), anchor=anc, max_w=W - 2 * SAFE_X, stroke_alpha=180)
        im.paste(ov, (0, 0), ov)


def clean_cutout(src_path, out_path, thresh=236, strip_floor_shadow=True):
    """洁净车图抠图工具：彻底去除纯白棚拍背景与车底残留的灰椭圆棚拍阴影（只留车身与轮胎）。"""
    from collections import deque
    im = Image.open(src_path).convert("RGBA")
    arr = np.array(im)
    h, w, _ = arr.shape
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    neutral = (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) < 20
    bright = (r > thresh) & (g > thresh) & (b > thresh) & neutral
    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if bright[0, x]: bg[0, x] = True; q.append((0, x))
        if bright[h - 1, x]: bg[h - 1, x] = True; q.append((h - 1, x))
    for y in range(h):
        if bright[y, 0]: bg[y, 0] = True; q.append((y, 0))
        if bright[y, w - 1]: bg[y, w - 1] = True; q.append((y, w - 1))
    while q:
        y, x = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and bright[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    if strip_floor_shadow:
        ys_fg = np.where(~bg)[0]
        if len(ys_fg):
            y_top, y_bot = int(ys_fg.min()), int(ys_fg.max())
            # 强力剥离底部 18% 区域内与背景连通的灰色棚拍椭圆阴影（lum > 48 且无彩色，避开深黑橡胶轮胎）
            band = np.zeros((h, w), dtype=bool)
            band[int(y_bot - (y_bot - y_top) * 0.18):, :] = True
            grey = band & neutral & (r > 48) & (g > 48) & (b > 48)
            dil = np.zeros_like(bg)
            dil[1:, :] |= bg[:-1, :]; dil[:-1, :] |= bg[1:, :]
            dil[:, 1:] |= bg[:, :-1]; dil[:, :-1] |= bg[:, 1:]
            q2 = deque()
            for y, x in zip(*np.where(dil & (~bg) & grey)):
                bg[y, x] = True; q2.append((y, x))
            while q2:
                y, x = q2.popleft()
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and grey[ny, nx]:
                        bg[ny, nx] = True
                        q2.append((ny, nx))
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    a_im = Image.fromarray(alpha, "L").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.5))
    arr[:, :, 3] = np.array(a_im)
    res = Image.fromarray(arr, "RGBA")
    bbox = res.getbbox()
    if bbox:
        pad = 8
        res = res.crop((max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(w, bbox[2] + pad), min(h, bbox[3] + pad)))
    res.save(out_path)
    return res.size


class SceneSheet:
    """本期场景世界：一张 2×2（或 cols×rows）拼图，每格一个场景。也可以传入单张图片列表。"""

    def __init__(self, src, cols=2, rows=2):
        if isinstance(src, (list, tuple)):
            self.cells = [Image.open(p).convert("RGB") for p in src]
        else:
            sheet = Image.open(src).convert("RGB")
            cw, ch = sheet.width // cols, sheet.height // rows
            self.cells = [sheet.crop((c * cw + 2, r * ch + 2, (c + 1) * cw - 2, (r + 1) * ch - 2)) for r in range(rows) for c in range(cols)]

    @lru_cache(maxsize=16)
    def plate(self, idx, glow=0.4):
        p = ImageOps.fit(self.cells[idx], (1144, 2020), method=Image.Resampling.LANCZOS)
        return _sink(p, glow)

    def view(self, idx, f=0, drift=True, glow=0.4):
        """取第 idx 个场景，drift=True 时随帧缓慢漂移（N70 做法）。"""
        p = self.plate(idx, glow)
        if drift:
            t = f * 24 / FPS
            dx, dy = round(30 + 28 * math.sin(t * .013)), round(44 + 42 * math.cos(t * .009))
        else:
            dx, dy = 32, 50
        return p.crop((dx, dy, dx + W, dy + H))


@lru_cache(maxsize=6)
def _teal(j):
    y, x = np.mgrid[0:H:4, 0:W:4]
    r = np.exp(-((x - 420 - 210 * j) ** 2 / 480000 + (y - 920) ** 2 / 510000))
    a = np.array([[2, 20, 33], [9, 24, 39], [15, 23, 37]])[j]
    b = np.array([[11, 70, 80], [28, 54, 87], [77, 47, 47]])[j]
    im = Image.fromarray((a + r[:, :, None] * b).astype("uint8")).resize((W, H))
    d = ImageDraw.Draw(im)
    for X in range(30, W, 52):
        for Y0 in range(512, 1410, 52):
            d.ellipse((X, Y0, X + 2, Y0 + 2), fill=(66, 96, 106))
    return im


def teal_bg(j=0):
    """N70 程序暗场：0 青绿 / 1 蓝 / 2 暖红。算账、原理页用。"""
    return _teal(j).copy()


@lru_cache(maxsize=4)
def _lab(kind):
    cw, ch = 1160, 2032
    Y, X = np.mgrid[:ch, :cw]
    rgb = np.array({"wake": [32, 74, 86], "bench": [48, 66, 108], "bay": [46, 87, 75]}[kind])
    light = np.exp(-((X - 580) / 620) ** 2 - ((Y - 1070) / 670) ** 2)
    z = Image.fromarray((np.array([5, 13, 23]) + light[:, :, None] * rgb).astype("uint8"))
    g = ImageDraw.Draw(z)
    if kind == "wake":       # 尾流观察室：两侧导流叶片
        for sign in (-1, 1):
            for j in range(18):
                x, y = 580 + sign * 505, 478 + j * 50
                g.polygon([(x, y), (x + sign * 132, y - 54), (x + sign * 132, y - 33), (x, y + 9)], fill=(30, 53, 65))
                g.line([(x, y), (x + sign * 132, y - 54)], fill=(73, 116, 124), width=2)
            for j in range(5):
                x = 580 + sign * (176 + 69 * j)
                g.line([(x, 461), (580 + sign * 640, 180 - j * 47)], fill=(51, 73, 89), width=3)
            g.line([(580 + sign * 481, 470), (580 + sign * 481, 1360)], fill=(101, 176, 174), width=4)
        for j in range(18):
            g.line((120, 520 + j * 49, 1040, 520 + j * 49), fill=(39, 71, 84), width=1)
    elif kind == "bench":    # 仪表测量台：两侧刻度 + 透视台面
        for j in range(81):
            y = 489 + j * 11
            for x, q in [(74, 1), (1086, -1)]:
                g.line((x, y, x + q * (32 if j % 5 == 0 else 12), y), fill=(101, 134, 158), width=2)
        for j in range(-15, 16):
            g.line((580 + j * 48, 1315, 580 + j * 241, 1980), fill=(37, 57, 89), width=2)
        for j in range(12):
            g.line((0, 1315 + j * j * 5, 1160, 1315 + j * j * 5), fill=(37, 57, 89), width=2)
        g.line((0, 1320, 1160, 1320), fill=(108, 158, 200), width=4)
    else:                    # 正面投影室：同心框 + 地面椭圆
        for j in range(6):
            a = j * 38
            g.rounded_rectangle((20 + a, 496 + a, 1140 - a, 1525 - a), 120, outline=(54, 88, 82), width=3)
        for j in range(3):
            g.ellipse((35 + 63 * j, 1332 + j * 23, 1125 - j * 63, 1594 - j * 23), outline=(91, 150, 130), width=3)
        for x in (117, 1043):
            g.line((x, 677, x, 1320), fill=(160, 232, 205), width=7)
    return z


def lab(kind="bench"):
    """i8 功能空间：wake 尾流观察室 / bench 仪表测量台 / bay 正面投影室。"""
    return _lab(kind).crop((40, 56, 40 + W, 56 + H))


def prep_pano(path):
    """i8 公路全景：上下压暗，供 road() 做两层视差。"""
    plate = ImageOps.fit(Image.open(path).convert("RGB"), (1160, 2032), method=Image.Resampling.LANCZOS)
    mask = Image.fromarray(np.interp(np.arange(2032), [0, 190, 485, 795, 1150, 1400, 1650, 2031],
                                     [220, 208, 185, 25, 10, 87, 188, 224]).astype("uint8")[:, None]).resize(plate.size)
    return Image.composite(Image.new("RGB", plate.size, (7, 17, 27)), plate, mask)


def road(pano, cam, f=0, pole=True):
    """i8 行驶镜头：远景慢、路面快的两层视差 + 车道线 + 路边反光条 + 偶尔掠过的近景杆。
    cam 为相机累计位移（像素），一般 = 车辆行驶距离。返回画布。"""
    im = Image.new("RGB", (W, H))
    for y0, y1, mul in [(0, 1290, .21), (1290, 1920, 1.0)]:
        region = pano.crop((0, 103 + y0, 1160, 103 + y1))
        off = int(cam * mul) % 2320
        panel = Image.new("RGB", (3480, y1 - y0))
        panel.paste(region)
        panel.paste(ImageOps.mirror(region), (1160, 0))
        panel.paste(region, (2320, 0))
        im.paste(panel.crop((off, 0, off + W, y1 - y0)), (0, y0))
    d = ImageDraw.Draw(im)
    for y, speed in [(1344, 1.0), (1420, 1.16)]:
        for x in range(-550, 1550, 530):
            X = x - int(cam * speed % 530)
            d.line([(X, y), (X + 239, y)], fill=(234, 219, 195), width=7 if y < 1400 else 13)
    for k in range(21):
        X = int((k * 323 - cam * (.24 + .024 * k)) % 1320) - 130
        y = 790 + k * 23
        d.line([(X, y), (X + 37 + k * 2, y)], fill=(255, 223, 178) if k % 3 else (255, 247, 240), width=2)
    for j in range(28):
        y = 1460 + j * 16
        X = int((j * 419 - cam * (1.25 + j * .022)) % 1740) - 460
        d.line([(X, y), (X + 105 + j * 7, y)], fill=(101, 81, 71) if j % 2 else (81, 63, 54), width=2)
    if pole:
        X = round(1350 - (cam * 1.48) % 2350)
        if -130 < X < 1230:
            z = Image.new("RGBA", (220, 930))
            g = ImageDraw.Draw(z)
            g.polygon([(94, 6), (138, 6), (107, 930), (36, 930)], fill=(32, 43, 49))
            g.rectangle((91, 24, 136, 155), fill=(255, 174, 81))
            z = z.resize((26, 930)).filter(ImageFilter.GaussianBlur((4, 0))).resize((220, 930))
            im.paste(z, (X - 110, 1105), z)
    return im


def belt(im, ground, travel):
    """i8 测试台履带：车轮原地转，履带往后走。"""
    d = ImageDraw.Draw(im)
    y = ground
    d.polygon([(0, y - 24), (W, y - 24), (W, y + 58), (0, y + 58)], fill=(27, 36, 43))
    for k in range(-2, 23):
        x = round(k * 64 - travel % 64)
        d.line([(x, y - 23), (x - 20, y + 54)], fill=(69, 78, 81), width=4)
        d.line([(x + 3, y + 42), (x + 21, y + 42)], fill=(136, 146, 152), width=3)
    for k in range(-1, 6):
        x = round(k * 272 - travel % 272)
        d.line([(x, y + 50), (x + 84, y + 50)], fill=ORANGE, width=5)
    d.line([(0, y + 60), (W, y + 60)], fill=(126, 138, 144), width=4)
    d.line([(0, y - 25), (W, y - 25)], fill=(144, 154, 159), width=3)


# ============================================================
# 5. 车辆
# ============================================================
@lru_cache(maxsize=24)
def _ellipse_shadow(w, h, alpha=192, blur=25):
    m = Image.new("L", (w + blur * 4, h + blur * 4), 0)
    ImageDraw.Draw(m).ellipse((blur * 2, blur * 2, w + blur * 2, h + blur * 2), fill=alpha)
    return m.filter(ImageFilter.GaussianBlur(blur))


def _shadow(im, cx, cy, w, h, alpha=192, blur=25, col=(3, 12, 17)):
    m = _ellipse_shadow(int(w), int(h), alpha, blur)
    im.paste(col, (int(cx - m.width / 2), int(cy - m.height / 2)), m)


def measure_wheels(path, debug_out=None):
    """从正侧面透明 PNG 估算两个轮心和外半径，结果必须看 debug 图确认。"""
    rgba = Image.open(path).convert("RGBA")
    a = np.array(rgba)[..., 3] > 128
    h, w = a.shape
    yb = int(np.where(a.any(axis=1))[0].max())
    hubs, radii = [], []
    for lo, hi in ((0, w // 2), (w // 2, w)):
        cols = np.where(a[yb - 4:yb + 1, lo:hi].any(axis=0))[0]
        if not len(cols):
            raise ValueError("找不到接地点，请手动填写 hubs")
        cx = lo + (cols.min() + cols.max()) / 2
        rs = []
        for hgt in range(max(6, int(h * .03)), max(12, int(h * .09))):
            row = a[yb - hgt]
            xi = int(cx)
            if not row[xi]:
                continue
            l = r = xi
            while l > 0 and row[l - 1]:
                l -= 1
            while r < w - 1 and row[r + 1]:
                r += 1
            c = r - l
            rs.append((c * c / 4 + hgt * hgt) / (2 * hgt))
        R = float(np.median(rs))
        hubs.append((int(round(cx)), int(round(yb - R))))
        radii.append(R)
    R = int(round(float(np.mean(radii))))
    if debug_out:
        dbg = rgba.copy()
        d = ImageDraw.Draw(dbg)
        for x, y in hubs:
            d.ellipse((x - R, y - R, x + R, y + R), outline=(255, 0, 80, 255), width=3)
            r2 = int(R * .75)
            d.ellipse((x - r2, y - r2, x + r2, y + r2), outline=(0, 220, 255, 255), width=2)
            d.line([(x - 12, y), (x + 12, y)], fill=(255, 0, 80, 255), width=3)
            d.line([(x, y - 12), (x, y + 12)], fill=(255, 0, 80, 255), width=3)
        Image.alpha_composite(Image.new("RGBA", dbg.size, (40, 40, 40, 255)), dbg).convert("RGB").save(debug_out)
    return hubs[0], hubs[1], R


class VehicleKit:
    """side: 正侧面 PNG（车头朝右）；wheel: 独立完整整轮透明 PNG（含完整橡胶胎壁+轮辐，推荐传入）；
    front / top: {"a": 路径, "b": 路径}；hubs 不填则自动测。"""

    def __init__(self, side=None, front=None, top=None, hubs=None, r_out=None, spoke_ratio=.75, wheel=None):
        self.side_img = Image.open(side).convert("RGBA") if side else None
        self.front_imgs = {k: Image.open(v).convert("RGBA") for k, v in (front or {}).items()}
        self.top_imgs = {k: Image.open(v).convert("RGBA") for k, v in (top or {}).items()}
        self._wheel_ext = Image.open(wheel).convert("RGBA") if wheel else None
        if self.side_img is not None:
            if hubs is None:
                h1, h2, r = measure_wheels(side)
                hubs, r_out = (h1, h2), r_out or r
            self.hubs, self.r_out = hubs, int(r_out)
            self.r_sp = int(round(self.r_out * spoke_ratio))
            # 默认优先使用独立完整整轮图（橡胶胎壁+轮辐整体旋转），否则回退为截取完整外径 r_out（绝不留静止橡胶胎圈）
            if self._wheel_ext is not None:
                self._discs = [self._wheel_ext, self._wheel_ext]
                self._wheel = self._wheel_ext
            else:
                self._discs = [self._cut(x, y, self.r_out) for x, y in self.hubs]
                self._wheel = self._discs[1]

    def _cut(self, cx, cy, r, strip_caliper=True):
        c = self.side_img.crop((cx - r, cy - r, cx + r, cy + r)).copy()
        if strip_caliper:
            # 去除旋转整轮层中的红色/彩色卡钳像素，确保卡钳绝不随车轮转动（遵守 D2）
            arr = np.array(c)
            rr, gg, bb = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
            cal = (rr > gg + 26) & (rr > bb + 26) & (rr > 60)
            if cal.any():
                arr[cal, 0] = 36
                arr[cal, 1] = 40
                arr[cal, 2] = 46
                c = Image.fromarray(arr, "RGBA")
        m = Image.new("L", (2 * r, 2 * r), 0)
        ImageDraw.Draw(m).ellipse((1, 1, 2 * r - 1, 2 * r - 1), fill=255)
        c.putalpha(m.filter(ImageFilter.GaussianBlur(.8)))
        return c

    @lru_cache(maxsize=24)
    def _side_pack(self, tw):
        s = tw / self.side_img.width
        body = self.side_img.resize((tw, round(self.side_img.height * s)), Image.Resampling.LANCZOS)
        rout_i = max(10, round(self.r_out * s))
        hubs = [(round(x * s), round(y * s)) for x, y in self.hubs]
        # 构造车身轮拱遮罩层：只保留轮拱上方明亮车身漆面，自然盖住轮胎顶缘，让整轮嵌入轮拱内
        arr = np.array(body)
        lum = arr[:, :, :3].mean(axis=2)
        a = arr[:, :, 3]
        fender_mask = np.zeros_like(a)
        for hx, hy in hubs:
            yy, xx = np.ogrid[:body.height, :body.width]
            dist2 = (xx - hx) ** 2 + (yy - hy) ** 2
            # 只保留轮拱最外缘以外的车身漆面（绝不误取原图轮辋的银色亮边）
            arch_lip = (dist2 >= (rout_i * 0.96) ** 2) & (dist2 <= (rout_i + 6) ** 2)
            upper = yy < (hy - rout_i * 0.35)
            painted = (lum > 125) & (a > 128)
            fender_mask[arch_lip & upper & painted] = a[arch_lip & upper & painted]
        fender = body.copy()
        fender.putalpha(Image.fromarray(fender_mask, "L"))
        return body, fender, hubs, rout_i, self.r_out * s

    def _paste_reflection(self, im, src_rgba, x0, ground_y, reflect=0.16):
        """在光洁地坪/湿滑路面上生成极轻车身底部倒影，消除贴图感。"""
        if reflect <= 0.01:
            return
        w, h = src_rgba.size
        rh = max(18, int(h * 0.28))
        strip = src_rgba.crop((0, h - rh, w, h)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        # 渐变衰减透明通道（贴地处 reflect，向下自然消散至 0）
        a_arr = np.array(strip.getchannel("A"), dtype=np.float32)
        grad = np.linspace(reflect, 0.0, rh, dtype=np.float32)[:, None]
        strip.putalpha(Image.fromarray(np.clip(a_arr * grad, 0, 255).astype(np.uint8), "L"))
        strip = strip.filter(ImageFilter.GaussianBlur(3.2))
        im.paste(strip, (x0, round(ground_y - 3)), strip)

    def cruise_speed(self, tw, mode="cruise", facing="right"):
        """返回与 2D 引擎同源的行驶速度（px/s，默认 6.6 圈/秒）。"""
        _, _, _, _, rout = self._side_pack(int(tw))
        return cruise_speed(rout, mode=mode, facing=facing)

    def wheel_blur(self, speed_px_s, tw):
        """返回与 2D 引擎同源的单向顺时针径向动模糊角度（度）。"""
        _, _, _, _, rout = self._side_pack(int(tw))
        return wheel_blur(speed_px_s, rout, fps=FPS)

    def side(self, im, cx, ground_y, tw, dist=0.0, blur=0.0, sweep=False, pitch=0.0, reflect=0.15):
        """正侧面。按 N70/i8 逻辑：将独立整轮（含完整橡胶胎壁+轮辐）在全分辨率上先旋转再 LANCZOS 缩放，
        整体贴合在轮拱处同步旋转（轮胎与轮毂一起转），并由轮拱上缘自然遮挡 + 柔和地面倒影。"""
        body, fender, hubs, rout_i, rout = self._side_pack(int(tw))
        bw, bh = body.size
        x0, y0 = round(cx - bw / 2), round(ground_y - bh + pitch)
        self._paste_reflection(im, body, x0, ground_y, reflect=reflect)
        _shadow(im, cx, ground_y - 4, bw * .88, 44, 118, 16)
        for hx, _ in hubs:
            _shadow(im, x0 + hx, ground_y, rout * 1.85, 24, 165, 6, (2, 8, 12))
        im.paste(body, (x0, y0), body)
        if sweep:
            phase = int((dist * .52 + 110) % (bw + 360)) - 180
            if -100 < phase < bw + 80:
                g = Image.new("L", body.size)
                gd = ImageDraw.Draw(g)
                for j0 in range(0, 156, 3):
                    xx = phase + j0
                    gd.line([(xx, 0), (xx - 118, round(bh * .69))], fill=int(33 * math.sin(math.pi * j0 / 156) ** 2), width=4)
                from PIL import ImageChops
                im.paste((247, 246, 233), (x0, y0, x0 + bw, y0 + bh), ImageChops.multiply(g, body.getchannel("A")))
        d = ImageDraw.Draw(im)
        ang = -math.degrees(dist / max(1.0, rout))
        sz = (2 * rout_i, 2 * rout_i)
        for full_wheel, (hx, hy) in zip(self._discs, hubs):
            # 先以深色轮腔覆盖原静图轮胎区，再粘贴整轮（含胎壁+轮辐）旋转结果
            d.ellipse((x0 + hx - rout_i + 1, y0 + hy - rout_i + 1, x0 + hx + rout_i - 1, y0 + hy + rout_i - 1), fill=(12, 16, 20))
            rot = full_wheel.rotate(ang % 360, resample=Image.Resampling.BICUBIC).resize(sz, Image.Resampling.LANCZOS)
            if blur > 0:
                # 高速多子步顺时针径向动模糊（支持 1000+ px/s 高速行驶同时彻底消除频闪倒转）
                steps = (1.0, 0.78, 0.56, 0.36, 0.18) if blur >= 16 else (1.0, 0.55, 0.25)
                for k, q in enumerate(steps):
                    tr = full_wheel.rotate((ang + q * blur) % 360, resample=Image.Resampling.BILINEAR).resize(sz, Image.Resampling.BILINEAR)
                    rot = Image.blend(rot, tr, 0.34 / (k + 1.2))
            im.paste(rot, (x0 + hx - rout_i, y0 + hy - rout_i), rot)
        # 轮拱上缘自然叠回，轮胎完美嵌进翼子板内
        im.paste(fender, (x0, y0), fender)
        return x0, y0, bw, bh

    def rim(self, im, x, y, r, angle):
        """单独的旋转车轮（N70 动力路径图）。"""
        r = int(r)
        z = self._wheel.resize((2 * r, 2 * r), Image.Resampling.LANCZOS).rotate(angle % 360, resample=Image.Resampling.BICUBIC)
        ImageDraw.Draw(im).ellipse((x + 3 - r + 4, y + 10 - r + 4, x + 3 + r - 4, y + 10 + r - 4), fill=(3, 19, 28))
        im.paste(z, (int(x - r), int(y - r)), z)

    @lru_cache(maxsize=24)
    def _scaled(self, kind, key, tw):
        src = (self.front_imgs if kind == "front" else self.top_imgs)[key]
        return src.resize((tw, round(src.height * tw / src.width)), Image.Resampling.LANCZOS)

    def front(self, im, cx, ground_y, tw, key="a", area=0.0, reflect=0.16):
        """平视正面（带柔和地面倒影，消除展厅/地库贴图感）。area>0 叠 i8 迎风面积网格。"""
        z = self._scaled("front", key, int(tw))
        cw, ch = z.size
        x0, y0 = round(cx - cw / 2), round(ground_y - ch)
        self._paste_reflection(im, z, x0, ground_y, reflect=reflect)
        _shadow(im, cx, ground_y - 4, cw * .86, 46, 110, 16)
        for a in (-.39, .39):
            _shadow(im, cx + cw * a, ground_y, cw * .20, 26, 155, 7, (2, 8, 12))
        if area > 0:
            q = Image.new("RGBA", z.size, (255, 116, 50, 80))
            g = ImageDraw.Draw(q)
            for a in range(0, max(cw, ch), 49):
                g.line((a, 0, a, ch), fill=(255, 224, 160, 140), width=2)
                g.line((0, a, cw, a), fill=(255, 224, 160, 140), width=2)
            hh = int(ch * area)
            g.rectangle((0, hh, cw, ch), fill=(0, 0, 0, 0))
            g.line((0, hh, cw, hh), fill=(255, 229, 179, 230), width=6)
            im.paste(Image.alpha_composite(z, q), (x0, y0), z.getchannel("A"))
        else:
            im.paste(z, (x0, y0), z)
        return x0, y0, cw, ch

    def top(self, im, cx, cy, tw, angle=0.0, key="a"):
        """90° 顶视，车头朝上，angle 逆时针。"""
        z = self._scaled("top", key, int(tw))
        if abs(angle) > .2:
            z = z.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
        _shadow(im, cx + 6, cy + 10, tw * .86, tw * 1.66, 155, 14)
        im.paste(z, (round(cx - z.width / 2), round(cy - z.height / 2)), z)


# ============================================================
# 6. 信息组件（N70）
# ============================================================
def bolt(im, x, y, r, col=MINT):
    ImageDraw.Draw(im).polygon([(x + r * .18, y - r), (x - r * .65, y + r * .1), (x - r * .05, y + r * .1),
                                (x - r * .23, y + r), (x + r * .65, y - r * .18), (x + r * .06, y - r * .18)], fill=_rgb(col))


def drop(im, x, y, r, col=AMBER):
    d = ImageDraw.Draw(im)
    d.polygon([(x, y - r), (x - .66 * r, y + .02 * r), (x + .66 * r, y + .02 * r)], fill=_rgb(col))
    rr = r * .71
    d.ellipse((x - rr, y + .28 * r - rr, x + rr, y + .28 * r + rr), fill=_rgb(col))
    r2 = r * .48
    d.arc((x - r2, y + .28 * r - r2, x + r2, y + .28 * r + r2), 113, 174, fill=INK, width=max(2, int(r * .07)))


def bat(im, x, y, w, h, v, col=MINT, n=16, f=0):
    """分格电池：端子帽 + 逐格填充 + 白色扫光。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.rounded_rectangle((x + w, y + h * .33, x + w + 15, y + h * .67), 6, fill=c)
    d.rounded_rectangle((x, y, x + w, y + h), 19, fill=(10, 35, 46), outline=c, width=4)
    inc = (w - 30) / n
    for k in range(n):
        lx = x + 15 + k * inc
        v0 = clamp(v * n - k)
        d.rounded_rectangle((lx, y + 15, lx + inc - 5, y + h - 15), 6, fill=(40, 71, 82))
        if v0 > .04:
            d.rounded_rectangle((lx, y + 15, lx + (inc - 5) * v0, y + h - 15), 5, fill=c)
    j = (f * 4 * 24 / FPS) % (w + 130) - 60
    if 20 < j < w * v - 20:
        d.line([(x + j, y + 19), (x + j, y + h - 19)], fill=IVORY, width=3)


def dial(im, x, y, r, v, col=MINT, tag="", digit="", unit=""):
    """65 刻度表盘。"""
    if r < 30:
        return
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.ellipse((x - r - 13, y - r - 13, x + r + 13, y + r + 13), fill=(6, 31, 44), outline=(71, 98, 108), width=3)
    for j in range(65):
        a = math.radians(132 + j * 276 / 64)
        R = r - (22 if j % 8 else 36)
        d.line([(x + R * math.cos(a), y + R * math.sin(a)), (x + r * math.cos(a), y + r * math.sin(a))], fill=c if j / 64 <= v else (60, 89, 100), width=6)
    rr = r - 51
    d.arc((x - rr, y - rr, x + rr, y + rr), 132, 408, fill=(41, 70, 82), width=11)
    if v > 0:
        d.arc((x - rr, y - rr, x + rr, y + rr), 132, 132 + 276 * clamp(v), fill=c, width=11)
    if digit:
        txt(im, x, y - 21, digit, int(r * .49), c, "mm", r * 1.46, latin=True)
    if unit:
        txt(im, x, y + r * .33, unit, max(24, int(r * .154)), IVORY)
    if tag:
        txt(im, x, y + r - 29, tag, max(26, int(r * .205)), c)


def meter(im, x, y, v, col=ORANGE, name="", value="", unit="kWh", r=154):
    """i8 49 刻度仪表。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.ellipse((x - r, y - r, x + r, y + r), fill=(10, 29, 43), outline=(40, 68, 88), width=13)
    for j in range(49):
        a = math.radians(135 + j * 270 / 48)
        d.line([(x + (r - 27) * math.cos(a), y + (r - 27) * math.sin(a)), (x + (r - 17) * math.cos(a), y + (r - 17) * math.sin(a))],
               fill=c if j / 48 <= v else (70, 97, 117), width=3)
    if v > 0:
        d.arc((x - r, y - r, x + r, y + r), 135, 135 + 270 * clamp(v), fill=c, width=13)
    if value:
        txt(im, x, y - 7, value, 62, c, "mm", r * 1.55, latin=True)
    if unit:
        txt(im, x, y + 72, unit, 31, IVORY, "mm", 150)
    if name:
        txt(im, x, y - r - 59, name, 48, c, "mm", 369)


def flow(im, pts, col=MINT, f=0, speed=42):
    """能量流管道：粗底管 + 细亮线 + 移动圆点。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.line(pts, fill=(65, 99, 113), width=10, joint="curve")
    d.line(pts, fill=c, width=3, joint="curve")
    dist = 0.0
    t = f * 24 / FPS
    for (x, y), (X, Z) in zip(pts, pts[1:]):
        l = math.hypot(X - x, Z - y)
        if l < 1:
            continue
        a = (t * speed / 10 - dist) % 67
        while a < l:
            px, py = mix(x, X, a / l), mix(y, Z, a / l)
            d.ellipse((px - 7, py - 7, px + 7, py + 7), fill=c)
            a += 67
        dist += l


def node(im, x, y, r, col=MINT, icon=None, label_text="", f=0, spin=True):
    """圆形节点：深色底 + 彩色描边 + 可旋转弧 + 图标（bolt/drop）+ 下方文字（N70 VS 页）。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.ellipse((x - r, y - r, x + r, y + r), fill=INK, outline=c, width=4)
    if spin:
        R = r + 20
        a0 = 2 * f * 24 / FPS
        d.arc((x - R, y - R, x + R, y + R), a0, a0 + 100, fill=c, width=8)
    if icon == "bolt":
        bolt(im, x, y, r * .64, c)
    elif icon == "drop":
        drop(im, x, y - 2, r * .6, c)
    if label_text:
        txt(im, x, y + r + 92, label_text, 54, c)


def gear(im, cx, cy, r, teeth=8, angle_rad=0.0, col=AMBER, inner_r=None):
    """机械齿轮轮廓（可按角速度旋转或双齿反向啮合）。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    pts = []
    for k in range(teeth * 2):
        a = angle_rad + k * math.pi / teeth
        rr = r + 5 if (k % 2 == 0) else r - 3
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, outline=c, fill=INK)
    ir = inner_r if inner_r is not None else max(6, r // 3)
    d.ellipse((cx - ir, cy - ir, cx + ir, cy + ir), outline=c, width=3)


def engine_pistons(im, cx, cy, f=0, cylinders=6, title_left="3.0T 直六", title_right="8AT 变速箱"):
    """多缸往复活塞发动机 + 啮合双齿轮变速箱（M4 标杆拓扑组件，文字放结构外侧不遮挡图标）。"""
    d = ImageDraw.Draw(im)
    bx0, by0, bx1, by1 = cx - 155, cy - 42, cx + 15, cy + 42
    d.rounded_rectangle((bx0, by0, bx1, by1), radius=12, fill=INK, outline=IVORY, width=3)
    d.line([(bx0 + 12, by1 - 12), (bx1 - 12, by1 - 12)], fill=MIST, width=3)
    phases = [0.0, 2.09, 4.19, 4.19, 2.09, 0.0][:cylinders]
    step = (bx1 - bx0 - 36) / max(1, cylinders - 1)
    for i, ph in enumerate(phases):
        px = int(bx0 + 18 + i * step)
        stroke = math.sin(f * 0.42 + ph) * 14
        py = cy - 6 + stroke
        d.line([(px, by0 + 8), (px, by1 - 14)], fill=SLATE, width=10)
        d.line([(px, py + 8), (px, by1 - 12)], fill=MIST, width=3)
        d.rounded_rectangle((px - 8, py - 9, px + 8, py + 7), radius=3, fill=AMBER if stroke < -5 else IVORY)
    d.line([(bx1, cy), (bx1 + 18, cy)], fill=AMBER, width=6)
    gx0, gy0, gx1, gy1 = bx1 + 18, cy - 38, cx + 155, cy + 38
    d.rounded_rectangle((gx0, gy0, gx1, gy1), radius=12, fill=INK, outline=SKY, width=3)
    ang = f * 0.14
    gear(im, gx0 + 42, cy, 22, 8, ang, SKY, inner_r=7)
    gear(im, gx0 + 86, cy + 4, 17, 7, -ang * 1.15 + 0.3, AMBER, inner_r=5)
    if title_left:
        txt(im, cx - 70, by0 - 20, title_left, size=24, col=IVORY)
    if title_right:
        txt(im, (gx0 + gx1) // 2, gy0 - 20, title_right, size=24, col=SKY)


def clutch_pack(im, cx, cy, engaged=False, label_text="电控多片离合"):
    """电控多片离合器：engaged=False 松开留间隙（MINT/MIST）；engaged=True 摩擦片向中心压紧并亮机械橙。"""
    d = ImageDraw.Draw(im)
    col = AMBER if engaged else MINT
    d.rounded_rectangle((cx - 86, cy - 42, cx + 86, cy + 42), radius=14, fill=INK, outline=col, width=4)
    gap = 12 if engaged else 22
    for idx_p, k in enumerate((-2.5, -1.5, -0.5, 0.5, 1.5, 2.5)):
        px = int(cx + k * gap)
        if idx_p % 2 == 0:
            d.line([(px, cy - 34), (px, cy + 16)], fill=col, width=6)
        else:
            d.line([(px, cy - 16), (px, cy + 34)], fill=ORANGE if engaged else MIST, width=6)
    if engaged:
        for sx, ex in ((cx - 122, cx - 90), (cx + 122, cx + 90)):
            d.line([(sx, cy), (ex, cy)], fill=ORANGE, width=5)
            sgn = -1 if ex > sx else 1
            d.polygon([(ex, cy), (ex + sgn * 12, cy - 7), (ex + sgn * 12, cy + 7)], fill=ORANGE)
    else:
        d.line([(cx - 114, cy), (cx - 92, cy)], fill=SLATE, width=4)
        d.line([(cx + 92, cy), (cx + 114, cy)], fill=SLATE, width=4)
    if label_text:
        card(im, cx + 132, cy - 22, 186, 44, fill=INK, edge=col, r=10, width=2)
        txt(im, cx + 225, cy, label_text, size=24, col=col)


def diff_lock(im, cx, cy, f=0, label_text="主动差速锁"):
    """后轴主动差速锁：旋转行星齿轮 + 左右半轴锁止块 + 下方独立标签。"""
    d = ImageDraw.Draw(im)
    d.ellipse((cx - 52, cy - 52, cx + 52, cy + 52), fill=INK, outline=AMBER, width=4)
    gear(im, cx, cy, 24, 8, f * 0.16, AMBER, inner_r=8)
    d.rounded_rectangle((cx - 64, cy - 12, cx - 44, cy + 12), radius=4, fill=ORANGE)
    d.rounded_rectangle((cx + 44, cy - 12, cx + 64, cy + 12), radius=4, fill=ORANGE)
    if label_text:
        card(im, cx - 102, cy + 60, 204, 42, fill=INK, edge=AMBER, r=10, width=2)
        txt(im, cx, cy + 81, label_text, size=24, col=AMBER)


def axle_unit(im, cx, cy, active=True, col=AMBER, f=0, label_text="车轴总成", wide_tire=False):
    """机械车轴总成：双轮胎（动态滚纹）+ 半轴连杆 + 中心差速器齿轮。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col if active else SLATE)
    tw = 26 if wide_tire else 21
    th = 44
    d.line([(cx, cy - 72), (cx, cy + 72)], fill=c, width=7)
    for wy in (cy - 72, cy + 72):
        d.rounded_rectangle((cx - th, wy - tw, cx + th, wy + tw), radius=10, fill=INK, outline=c, width=4)
        off = int((f * 11) % 18) if active else 0
        for tx in range(-28, 30, 18):
            xx = cx + ((tx + off + 28) % 56) - 28
            d.line([(xx, wy - tw + 6), (xx, wy + tw - 6)], fill=c, width=3)
    d.ellipse((cx - 26, cy - 26, cx + 26, cy + 26), fill=INK, outline=c, width=3)
    gear(im, cx, cy, 14, 7, f * 0.22 if active else 0.0, col if active else MIST, inner_r=5)
    if label_text:
        txt(im, cx, cy + 112, label_text, size=24, col=col if active else MIST)


def slot_bar(im, x, y, w, frac, col=MINT, slots=50, h=87, marker=None):
    """50 格进度条（N70 续航对比）。marker 为 0–1 时显示白色游标点。"""
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((x, y, x + w, y + h), 17, fill=INK)
    step = (w - 24) / slots
    for b in range(slots):
        bx = x + 12 + b * step
        d.rounded_rectangle((bx, y + 13, bx + step * .73, y + h - 13), 4, fill=_rgb(col) if b < round(frac * slots) else SLATE)
    if marker is not None and 0 < marker < 1:
        mx = x + 12 + marker * (w - 24)
        d.ellipse((mx - 14, y + h / 2 - 14, mx + 14, y + h / 2 + 14), fill=IVORY)


def bracket(im, x1, x2, y, label_text, col=AMBER, up=False):
    """差值括号（+24 度、154 km）。"""
    d = ImageDraw.Draw(im)
    s = -1 if up else 1
    d.line([(x1, y), (x1, y + 29 * s), (x2, y + 29 * s), (x2, y)], fill=_rgb(col), width=5)
    txt(im, (x1 + x2) / 2, y + (81 if not up else -48) * (1 if not up else 1), label_text, 45, col, latin=True)


def calendar(im, x, y, active="all", col=MINT, days="一二三四五六日"):
    """一周日历：激活日显示闪电，其余显示小点（N70 通勤）。active="all" 或 {0, 3}。"""
    d = ImageDraw.Draw(im)
    for a, ch in enumerate(days):
        bx = x + a * 100
        on = active == "all" or a in active
        c = _rgb(col) if on else (101, 131, 148)
        d.rounded_rectangle((bx, y, bx + 83, y + 109), 16, fill=INK, outline=c, width=2)
        txt(im, bx + 41, y + 32, ch, 30, c)
        if on:
            bolt(im, bx + 41, y + 78, 19, c)
        else:
            d.ellipse((bx + 37, y + 77, bx + 45, y + 85), fill=c)


def count_grid(im, x, y, cols, n, filled, col=AMBER, cell=(79, 40), gap=(12, 15)):
    """可计数格子（N70 一年 50 周）。filled 为已点亮数量（可为小数做逐格点亮）。"""
    d = ImageDraw.Draw(im)
    cw, ch = cell
    for k in range(n):
        cx, cy = x + (k % cols) * (cw + gap[0]), y + (k // cols) * (ch + gap[1])
        d.rounded_rectangle((cx, cy, cx + cw, cy + ch), 7, fill=_rgb(col) if k < filled else SLATE)


def number_dots(im, x, y, cols, n, filled, col=MINT, r=54, gap=(160, 126)):
    """编号圆点（N70 23 年回本）。"""
    d = ImageDraw.Draw(im)
    for k in range(n):
        cx, cy = x + (k % cols) * gap[0], y + (k // cols) * gap[1]
        on = k + 1 <= filled
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=_rgb(col) if on else SLATE)
        txt(im, cx, cy, k + 1, int(r * .76), INK if on else MIST, latin=True)


def route_map(im, map_img, pts, t, col=MINT, nodes=(), f=0, top=365):
    """通勤地图：俯视城市图 + 路线 + 移动光点 + 端点圆牌（N70）。map_img 为 1080×1080 左右的地图。
    地图会盖住 y≥365 的区域，所以要先画地图，再画 head / title。"""
    if map_img is not None:
        m = map_img.resize((W, W))
        alpha = Image.fromarray(np.clip(np.minimum(np.arange(W), W - 1 - np.arange(W)) * 1.36, 0, 230).astype("uint8")[:, None]).resize((W, W))
        im.paste(m, (0, top), alpha)
    d = ImageDraw.Draw(im)
    d.line(pts, fill=INK, width=38, joint="curve")
    flow(im, pts, col, f)
    a = clamp(t) * (len(pts) - 1)
    k = min(len(pts) - 2, int(a))
    x, y = mix(pts[k][0], pts[k + 1][0], a - k), mix(pts[k][1], pts[k + 1][1], a - k)
    d.ellipse((x - 29, y - 29, x + 29, y + 29), fill=INK, outline=_rgb(col), width=5)
    d.ellipse((x - 13, y - 13, x + 13, y + 13), fill=IVORY)
    for idx, s in nodes:
        nx, ny = pts[idx]
        d.ellipse((nx - 77, ny - 77, nx + 77, ny + 77), fill=INK, outline=_rgb(col), width=4)
        txt(im, nx, ny, s, 42)


def stat_card(im, x, y, w, h, big, small, col=AMBER):
    """大数字信息卡（N70 “40 km / 每日往返”）。"""
    card(im, x, y, w, h, INK, None, 30)
    txt(im, x + w / 2, y + h * .37, big, 83, col, latin=True)
    txt(im, x + w / 2, y + h * .76, small, 35, IVORY)


def formula(im, y, s, col=AMBER, size=78):
    """大字算式（N70：5.7 × 8 = 45.6 元）。"""
    txt(im, W // 2, y, s, size, col, "mm", 980)


def price_tank(im, x, y, top_text, col=AMBER, icon="drop", side=1, f=0):
    """N70 油/电单价页：竖卡 + 顶部数值块 + 图标 + 底座 + 折线流管。side=1 流管向右，-1 向左。"""
    card(im, x - 147, y, 294, 542, INK, col, 41, 5)
    card(im, x - 110, y + 53, 220, 143, col, None, 18)
    txt(im, x, y + 122, top_text, 54, INK, "mm", 200, latin=True)
    (drop if icon == "drop" else bolt)(im, x, y + 343, 86, col)
    card(im, x - 173, y + 528, 346, 39, col, None, 12)
    path = [(x + 148 * side, y + 147), (x + 207 * side, y + 200), (x + 207 * side, y + 475), (x + 298 * side, y + 475), (x + 298 * side, y + 273)]
    ImageDraw.Draw(im).line(path, fill=INK, width=32, joint="curve")
    flow(im, path, col, f)


# ============================================================
# 7. 原理组件（i8 为主）
# ============================================================
def ribbon(im, pts, j=0, col=SKY, f=0, rate=5):
    """气流飘带：底线 + 沿线移动的亮头（白）/ 身（彩）/ 尾（暗）。pts 为点列表。"""
    if len(pts) < 2:
        return
    d = ImageDraw.Draw(im)
    d.line(pts, fill=(84, 129, 154) if _rgb(col) == SKY else (163, 93, 68), width=2)
    t = int(f * 24 / FPS)
    for h in range((j * 37 - t * rate) % 83 - 83, len(pts), 83):
        for a, b, c, w in [(0, 3, IVORY, 5), (3, 12, _rgb(col), 3), (12, 20, (105, 150, 169), 2)]:
            seg = pts[max(h + a, 0):max(h + b + 1, 0)]
            if len(seg) > 1:
                d.line(seg, fill=c, width=w)


def airflow(im, top_profile, n=9, col=SKY, f=0, spread=34, x_range=(-16, 1100)):
    """沿一条轮廓线铺 n 条气流飘带。top_profile(x)->y 为函数（车顶轮廓 + 前后延伸）。"""
    xs = np.arange(x_range[0], x_range[1], 4)
    for j in range(n):
        ys = np.array([top_profile(x) for x in xs]) - 16 - j * spread + np.sin(xs / 125 + f * .09 + j) * 4
        ribbon(im, list(zip(xs.tolist(), ys.tolist())), j, col, f, 6)


def pressure(im, x, y, sign=-1, col=ORANGE, f=0):
    """压力箭头 <<<< 连续移动（i8 前后压力差）。"""
    d = ImageDraw.Draw(im)
    t = f * 24 / FPS
    for i in range(4):
        xx = x + sign * (i * 40 + int(t * 3 % 40))
        d.line([(xx - sign * 17, y - 17), (xx, y), (xx - sign * 17, y + 17)], fill=_rgb(col), width=6)


def graph(im, x0, y0, x1, y1, series, x_labels=("", ""), y_ticks=()):
    """i8 曲线图。series=[(xs 0–1, ys 0–1, 颜色), ...]；y_ticks=[(0–1, "4×"), ...]。"""
    d = ImageDraw.Draw(im)
    for v, s in y_ticks:
        y = y1 - (y1 - y0) * v
        d.line([(x0, y), (x1, y)], fill=(104, 121, 134), width=2)
        txt(im, x0 - 78, y, s, 31, IVORY, "lm", 70)
    for xs, ys, col in series:
        pts = [(x0 + (x1 - x0) * a, y1 - (y1 - y0) * b) for a, b in zip(xs, ys)]
        if len(pts) > 1:
            d.line(pts, fill=INK, width=13, joint="curve")
            d.line(pts, fill=_rgb(col), width=7, joint="curve")
            ex, ey = pts[-1]
            d.ellipse((ex - 13, ey - 13, ex + 13, ey + 13), fill=_rgb(col), outline=INK, width=3)
    txt(im, x0 - 4, y1 + 58, x_labels[0], 36, IVORY, "lm", 300)
    txt(im, x1 + 4, y1 + 58, x_labels[1], 36, IVORY, "rm", 300)


def dimension(im, x1, x2, y, s, col=MINT, tick=18):
    """水平尺寸标尺（星越 L 车宽、车位余量）。"""
    d = ImageDraw.Draw(im)
    c = _rgb(col)
    d.line([(x1, y), (x2, y)], fill=c, width=4)
    for xx in (x1, x2):
        d.line([(xx, y - tick), (xx, y + tick)], fill=c, width=4)
    label(im, (x1 + x2) / 2, y - 62, s, c, 34)


def ticket(im, x0, y0, x1, y1, head_text, rows, col=AMBER):
    """账单票据（小米 SU7 月供账本）。rows=[(左, 右), ...]"""
    card(im, x0, y0, x1 - x0, y1 - y0, (246, 236, 214), None, 22)
    d = ImageDraw.Draw(im)
    d.rectangle((x0, y0, x1, y0 + 96), fill=_rgb(col))
    txt(im, (x0 + x1) / 2, y0 + 48, head_text, 40, INK)
    for k, (a, b) in enumerate(rows):
        yy = y0 + 160 + k * 72
        txt(im, x0 + 44, yy, a, 32, (70, 80, 86), "lm")
        txt(im, x1 - 44, yy, b, 36, INK, "rm")
        if k < len(rows) - 1:
            for xx in range(int(x0) + 40, int(x1) - 40, 20):
                d.line([(xx, yy + 36), (xx + 10, yy + 36)], fill=(190, 180, 160), width=2)


def waveform(im, x, y, w, h, f, col=MIST, n=90):
    """声浪波形（现代 5N）。"""
    d = ImageDraw.Draw(im)
    step = w / n
    t = f * 24 / FPS
    for k in range(n):
        v = abs(math.sin(k * .35 + t * .18) * math.sin(k * .11 + t * .06))
        bh = max(4, h * v)
        xx = x + k * step
        d.rounded_rectangle((xx, y - bh / 2, xx + step * .55, y + bh / 2), 3, fill=_rgb(col))


# ============================================================
# 8. 转场：4 种物体关联转场 + 轻淡化（同片每种特效最多 1 次）
# ============================================================
def fade(prev, cur, u, **_):
    return Image.blend(prev, cur, ease(u))


def trans_wheel_zoom(prev, cur, u, focus=(0.35, 0.64), **_):
    """物体关联转场 1：锁定车轮圆心连续推近穿入，无缝接下镜力学/剖面页。"""
    t = ease(u)
    if t < 0.55:
        z = mix(1.0, 2.2, t / 0.55)
        cw, ch = int(W / z), int(H / z)
        cx, cy = int(W * focus[0]), int(H * focus[1])
        x0, y0 = max(0, min(W - cw, cx - cw // 2)), max(0, min(H - ch, cy - ch // 2))
        p_z = prev.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)
        return Image.blend(p_z, cur, clamp((t - 0.25) / 0.30))
    z2 = mix(1.16, 1.0, (t - 0.55) / 0.45)
    cw, ch = int(W / z2), int(H / z2)
    x0, y0 = (W - cw) // 2, (H - ch) // 2
    return cur.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)


def trans_chassis_reveal(prev, cur, u, **_):
    """物体关联转场 2：车身由外向内缩放淡化展开底盘拓扑（掀盖透视感）。"""
    t = ease(u)
    z = mix(1.0, 1.12, t)
    cw, ch = int(W / z), int(H / z)
    x0, y0 = (W - cw) // 2, (H - ch) // 2
    p_z = prev.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)
    return Image.blend(p_z, cur, t)


def trans_car_wipe(prev, cur, u, direction=1, **_):
    """物体关联转场 3：横向物理擦除（模拟车身或护栏掠过切景）。"""
    t = snap_out(u)
    split = int(W * t) if direction >= 0 else int(W * (1.0 - t))
    out = prev.copy()
    if direction >= 0 and split > 0:
        out.paste(cur.crop((0, 0, split, H)), (0, 0))
        ImageDraw.Draw(out).line([(split, 0), (split, H)], fill=AMBER, width=4)
    elif direction < 0 and split < W:
        out.paste(cur.crop((split, 0, W, H)), (split, 0))
        ImageDraw.Draw(out).line([(split, 0), (split, H)], fill=AMBER, width=4)
    return out


def trans_line_carry(prev, cur, u, **_):
    """物体关联转场 4：竖向轨迹延续扫入，前镜线条自然落位后镜。"""
    t = ease(u)
    split = int(H * (1.0 - t))
    out = prev.copy()
    if split < H:
        out.paste(cur.crop((0, split, W, H)), (0, split))
    return Image.blend(out, cur, t * 0.5)


TRANSITIONS = {
    "fade": fade,
    "wheel_zoom": trans_wheel_zoom,
    "chassis_reveal": trans_chassis_reveal,
    "car_wipe": trans_car_wipe,
    "line_carry": trans_line_carry,
}


# ============================================================
# 9. 渲染器
# ============================================================
@dataclass
class Ctx:
    f: int            # 全片帧号
    sec: float        # 全片秒
    idx: int          # 句号
    u: float          # 本句已过秒数
    p: float          # 本句进度 0–1（线性）
    dur: float        # 本句时长
    beat: int         # 当前分拍序号（text 里 | 切分）
    line: dict = field(default_factory=dict)
    osec: float = 0.0  # 映射到旧时间轴（warp_from）的全片秒，用于读取按旧配音烘焙的 3D 序列
    ou: float = 0.0    # 映射后的本句已过秒数

    def at(self, t0, dur):
        """本句第 t0 秒起、持续 dur 秒的进度 0–1（线性，配 ease 用）。"""
        return clamp((self.u - t0) / max(1e-6, dur))

    def q(self, k=None, dur=.58):
        """第 k 拍（默认当前拍）开始后的平滑进度，N70 的 14 帧入场。没到为 0。"""
        marks = self.line.get("marks_sec") or [self.line.get("start_sec", 0.0)]
        k = self.beat if k is None else k
        if k >= len(marks):
            return 0.0
        return ease((self.sec - marks[k]) / dur)


class Renderer:
    def __init__(self, root, track="track.json", out="成片_v1.mp4", audio="sound.m4a", fps=FPS, crf=16, model="", warp_from=None):
        """warp_from：旧 track 文件名。换配音后 3D 序列不重渲，按句内分拍点分段线性映射回旧时间轴（c.osec / c.ou）。"""
        self.root = Path(root)
        T = json.loads((self.root / track).read_text(encoding="utf-8"))
        self.lines, self.cues = T["lines"], T["cues"]
        self.dur = float(T["duration_sec"])
        self.old = None
        if warp_from and (self.root / warp_from).exists():
            O = json.loads((self.root / warp_from).read_text(encoding="utf-8"))
            if len(O["lines"]) == len(self.lines):
                self.old, self.old_dur = O["lines"], float(O["duration_sec"])
        self.fps, self.crf, self.model = fps, crf, model
        self.out = self.root / out
        self.audio = self.root / audio if audio else None
        self.bounds = [l["start_sec"] for l in self.lines] + [self.dur]
        self.N = int(round(self.dur * fps))
        self.scenes: dict[int, Callable[[Ctx], Image.Image]] = {}
        self.trans: dict[int, int] = {}

    @staticmethod
    def _knots(lines, k, end):
        ln = lines[k]
        nxt = lines[k + 1]["start_sec"] if k + 1 < len(lines) else end
        ks = list(ln.get("marks_sec") or [ln["start_sec"]]) + [ln["end_sec"], nxt]
        out = []
        for v in ks:
            out.append(max(v, out[-1] + 1e-4) if out else v)
        return out

    def old_sec(self, sec):
        """新时间轴秒 → 旧时间轴秒（未设置 warp_from 时原样返回）。"""
        if not self.old or sec < self.lines[0]["start_sec"]:
            return sec
        k = max(0, min(len(self.lines) - 1, bisect.bisect_right(self.bounds, sec) - 1))
        a = self._knots(self.lines, k, self.dur)
        b = self._knots(self.old, k, self.old_dur)
        return float(np.interp(sec, a, b))

    def scene(self, *idxs):
        def deco(fn):
            for i in idxs:
                self.scenes[i] = fn
            return fn
        return deco

    def transition(self, idx, kind="fade", frames=6, **kwargs):
        """注册转场：fade | wheel_zoom | chassis_reveal | car_wipe | line_carry（同片每种特效最多 1 次）。"""
        if kind not in TRANSITIONS:
            raise ValueError(f"未知转场类型 {kind}，可选: {list(TRANSITIONS)}")
        self.trans[idx] = (kind, frames, kwargs)

    def ctx(self, f):
        sec = f / self.fps
        idx = max(0, min(len(self.lines) - 1, bisect.bisect_right(self.bounds, sec) - 1))
        line = self.lines[idx]
        t0, t1 = self.bounds[idx], self.bounds[idx + 1]
        marks = line.get("marks_sec") or [line["start_sec"]]
        b = max(0, bisect.bisect_right(marks, sec) - 1)
        osec = self.old_sec(sec)
        ou = osec - (self.old[idx]["start_sec"] if self.old else t0)
        return Ctx(f, sec, idx, sec - t0, clamp((sec - t0) / max(1e-6, t1 - t0)), t1 - t0, b, line, osec, max(0.0, ou))

    def default_scene(self, c):
        im = teal_bg(0)
        head(im, self.model, "未注册场景")
        title(im, f"第 {c.idx} 句", c.line.get("text", "")[:10], MINT)
        return im

    def base(self, f):
        c = self.ctx(f)
        im = self.scenes.get(c.idx, self.default_scene)(c)
        if im.mode != "RGB":
            im = im.convert("RGB")
        if im.size != (W, H):
            im = im.resize((W, H), Image.Resampling.BILINEAR)
        return im

    def frame(self, f, subs=True):
        im = self.base(f)
        for idx, spec in self.trans.items():
            kind, n, kw = spec if isinstance(spec, tuple) else ("fade", spec, {})
            f0 = round(self.bounds[idx] * self.fps)
            if f0 > 0 and f0 <= f < f0 + n:
                im = TRANSITIONS[kind](self.base(f0 - 1), im, (f - f0 + 1) / n, **kw)
                break
        if subs:
            subtitle(im, self.cues, f / self.fps)
        return im

    def still(self, sec, path=None):
        path = Path(path or (self.root / "qa" / f"still_{sec:06.2f}.jpg"))
        path.parent.mkdir(parents=True, exist_ok=True)
        self.frame(int(round(sec * self.fps))).save(path, quality=92)
        print("still:", path)
        return path

    def keyframes(self, at=.6, out=None, cols=5):
        """每句取一帧拼成关键帧图（N70 关键帧.jpg 的做法）。"""
        w, h = 216, 384
        rows = (len(self.lines) + cols - 1) // cols
        g = Image.new("RGB", (w * cols, h * rows))
        for k, ln in enumerate(self.lines):
            t = ln["start_sec"] + (self.bounds[k + 1] - ln["start_sec"]) * at
            g.paste(self.frame(int(t * self.fps)).resize((w, h)), (w * (k % cols), h * (k // cols)))
        out = Path(out or self.root / "qa" / "关键帧.jpg")
        out.parent.mkdir(parents=True, exist_ok=True)
        g.save(out, quality=92)
        print("keyframes:", out)
        return out

    def run(self, start=0.0, end=None, out=None, with_audio=True):
        f0 = int(round(start * self.fps))
        f1 = self.N if end is None else min(self.N, int(round(end * self.fps)))
        out = Path(out or self.out)
        cmd = [EXE, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(self.fps), "-i", "-"]
        audio_ok = with_audio and self.audio is not None and self.audio.exists()
        if audio_ok:
            cmd += ["-ss", f"{start:.3f}", "-i", str(self.audio)]
        cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", str(self.crf), "-pix_fmt", "yuv420p"]
        cmd += (["-c:a", "aac", "-b:a", "256k", "-shortest"] if audio_ok else ["-an"])
        cmd += ["-movflags", "+faststart", str(out)]
        proc = sp.Popen(cmd, stdin=sp.PIPE)
        total = f1 - f0
        for k, f in enumerate(range(f0, f1)):
            proc.stdin.write(self.frame(f).tobytes())
            if k % 240 == 0 or k == total - 1:
                print(f"render {k + 1}/{total} ({(k + 1) / max(1, total) * 100:.1f}%)", flush=True)
        proc.stdin.close()
        if proc.wait() != 0:
            raise RuntimeError("FFmpeg 编码失败")
        print("exported:", out, f"{out.stat().st_size / 1e6:.2f} MB")
        return out

    def cli(self, argv=None):
        """--still 秒... | --preview 起 止 | --keys | [--out 路径] 渲染全片"""
        a = list(sys.argv[1:] if argv is None else argv)
        out_p = None
        if "--out" in a:
            idx = a.index("--out")
            if idx + 1 < len(a):
                out_p = Path(a[idx + 1])
                del a[idx:idx + 2]
        if a[:1] == ["--still"]:
            for s in a[1:] or ["1"]:
                self.still(float(s))
        elif a[:1] == ["--preview"]:
            s, e = float(a[1]), float(a[2])
            self.run(s, e, out_p or (self.root / "qa" / f"preview_{s:.0f}-{e:.0f}.mp4"))
        elif a[:1] == ["--keys"]:
            self.keyframes()
        else:
            self.run(out=out_p)


def slam_text(im, cx, cy, main_s, sub_s="", col=AMBER, size=114, t=1.0, shockwave=True):
    """v3.3 高侵略性关键词砸屏动效：2.25x 重锤过冲 + 瞬时 RGB 色散撕裂 + 金属光刃横扫 + 冲击波纹。"""
    u = clamp(t)
    if u <= 0.01:
        return
    # 重锤过冲曲线：0->0.32 极速砸下 2.25x->0.94x，0.32->1.0 阻尼弹回 1.0x
    if u < 0.32:
        k = u / 0.32
        sc = 2.25 - 1.31 * (k ** 2.2)
    else:
        k = (u - 0.32) / 0.68
        sc = 0.94 + 0.06 * (1.0 - math.exp(-6.5 * k) * math.cos(k * math.pi * 1.5))

    # 砸屏瞬间微震
    shx, shy = impact_shake(u, amp=9.0) if 0.18 < u < 0.65 else (0, 0)
    px, py = int(cx + shx), int(cy + shy)
    alpha = clamp(u / 0.14)
    c_main = _rgb(col)

    # 渲染在透明图层以便支持瞬时 RGB 色散 + 光刃
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)

    # 1. 砸屏冲击波纹 + 横向高能光刃
    if shockwave and 0.16 < u < 0.85:
        sw_k = (u - 0.16) / 0.69
        r_sw = int(60 + sw_k * 360)
        a_sw = int(170 * ((1.0 - sw_k) ** 1.6))
        if a_sw > 4:
            od.ellipse((px - r_sw, py - int(r_sw * 0.42), px + r_sw, py + int(r_sw * 0.42)),
                       outline=(*c_main, a_sw), width=max(2, int(6 * (1.0 - sw_k))))
        # 横向金属光刃横扫
        if u < 0.58:
            bk = (u - 0.16) / 0.42
            bw = int(480 * math.sin(bk * math.pi))
            a_b = int(210 * math.sin(bk * math.pi))
            if bw > 8 and a_b > 6:
                od.rectangle((px - bw, py - 3, px + bw, py + 3), fill=(255, 245, 225, a_b))
                od.rectangle((px - int(bw * 1.35), py - 1, px + int(bw * 1.35), py + 1), fill=(*c_main, int(a_b * 0.75)))

    cur_sz = max(24, int(round(size * sc)))
    # 2. 撞击瞬间 RGB 色散残影（仅在 0.14–0.52 闪爆，保持克制且极富冲击力）
    if 0.14 < u < 0.52:
        split = int(round(12 * math.sin(((u - 0.14) / 0.38) * math.pi)))
        a_chr = int(145 * math.sin(((u - 0.14) / 0.38) * math.pi))
        if split > 0 and a_chr > 8:
            _draw_mixed(od, px - split, py, main_s, cur_sz, (52, 235, 220, a_chr), max_w=980, anchor="mm", stroke_alpha=0)
            _draw_mixed(od, px + split, py, main_s, cur_sz, (255, 72, 68, a_chr), max_w=980, anchor="mm", stroke_alpha=0)

    # 3. 厚重立体黑影 + 高侵略性主字（自带粗描边与高光）
    a_m = int(round(255 * alpha))
    _draw_mixed(od, px + 5, py + 8, main_s, cur_sz, (4, 10, 16, int(210 * alpha)), max_w=980, anchor="mm", stroke_alpha=0)
    _draw_mixed(od, px, py, main_s, cur_sz, (*c_main, a_m), max_w=980, anchor="mm", stroke_alpha=int(210 * alpha))

    # 4. 锐利切割底线 + 副标题（撞击落地后 0.32 起锐利切入）
    if sub_s and u > 0.28:
        sk = ease_out(clamp((u - 0.28) / 0.38))
        lw = int(260 * sk)
        od.line([(px - lw, py + int(size * 0.62)), (px + lw, py + int(size * 0.62))],
                fill=(*c_main, int(235 * sk)), width=4)
        _draw_mixed(od, px, py + int(size * 0.96) + int((1.0 - sk) * 14), sub_s, 32, (*IVORY, int(255 * sk)),
                    max_w=940, anchor="mm", stroke_alpha=int(180 * sk))

    im.paste(ov, (0, 0), ov)
