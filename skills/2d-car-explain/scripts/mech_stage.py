"""二维机械立体质感与整车原位联动积木（纯二维，无三维建模）。
供 overlay_module 与 custom 镜头复用：真车原位半透视窗、主副画面同屏联动窗、
精确齿比反向啮合金属齿轮与齿条、液位守恒金属液压缸、压缩螺旋弹簧、同位置无框跳变读数。
"""
from math import sin, cos, pi, hypot
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageChops, ImageFilter, ImageColor
import studio
import layout
from layout import label, draw_mixed, WHITE, MINT, GOLD, SOFT, INK


def clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if x < lo else (hi if x > hi else x)


def smooth(x: float) -> float:
    t = clamp(x)
    return t * t * (3.0 - 2.0 * t)


def xray_window(
    im: Image.Image,
    car_rgba: Image.Image,
    car_box: tuple[int, int, int, int],
    roi: tuple[float, float, float, float] = (0.24, 0.20, 0.76, 0.82),
    reveal: float = 1.0,
    tint: str = "#071B26",
    rim: str | None = None,
    feather: int = 24,
) -> tuple[int, int, int, int]:
    """在真实透明车层指定区域打开羽化半透明透视窗，保留车体轮廓、轮拱与接地参照。
    返回画布上的窗口像素坐标 (wx0, wy0, wx1, wy1)，便于紧接着在窗口内绘制内部机构。
    """
    x0, y0, w, h = car_box
    car = car_rgba.resize((w, h), Image.Resampling.LANCZOS)
    q = smooth(reveal)
    rx0 = round(w * clamp(roi[0]))
    ry0 = round(h * clamp(roi[1]))
    rx1 = round(w * clamp(roi[2]))
    ry1 = round(h * clamp(roi[3]))

    mask = Image.new("L", (w, h), 0)
    rad = max(8, min(26, min(rx1 - rx0, ry1 - ry0) // 6))
    ImageDraw.Draw(mask).rounded_rectangle((rx0, ry0, rx1, ry1), radius=rad, fill=round(228 * q))
    if feather > 0:
        mask = mask.filter(ImageFilter.GaussianBlur(feather))
    car_a = car.getchannel("A")
    win_a = ImageChops.multiply(mask, car_a)
    dark = Image.new("RGBA", (w, h), tint)
    comp = Image.composite(dark, car, win_a)
    comp.putalpha(car_a)
    im.paste(comp, (x0, y0), comp)

    wx0, wy0, wx1, wy1 = x0 + rx0, y0 + ry0, x0 + rx1, y0 + ry1
    if q > 0.12 and rim:
        ImageDraw.Draw(im).rounded_rectangle((wx0, wy0, wx1, wy1), radius=rad, outline=rim, width=3)
    return (wx0, wy0, wx1, wy1)


def pip_card(
    im: Image.Image,
    d: ImageDraw.ImageDraw,
    sub_im: Image.Image,
    box: tuple[int, int, int, int],
    tag: str = "",
    border: str | None = None,
    radius: int = 24,
):
    """无外框主副画面同屏联动区（默认柔和羽化暗底融合，禁用生硬方框包围机械构造）。"""
    x0, y0, x1, y1 = [round(v) for v in box]
    w, h = max(16, x1 - x0), max(16, y1 - y0)
    # 柔和无框径向羽化暗晕托底，避免机械部件被生硬方框包围
    glow = Image.new("RGBA", (w + 72, h + 72), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((10, 10, w + 62, h + 62), fill=(3, 12, 20, 185))
    glow = glow.filter(ImageFilter.GaussianBlur(24))
    im.paste(glow, (x0 - 36, y0 - 36), glow)

    content = sub_im.convert("RGBA").resize((w, h), Image.Resampling.LANCZOS)
    fmask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(fmask).rounded_rectangle((6, 6, w - 7, h - 7), radius=max(18, min(w, h) // 5), fill=255)
    fmask = fmask.filter(ImageFilter.GaussianBlur(10))
    ca = ImageChops.multiply(content.getchannel("A"), fmask)
    content.putalpha(ca)
    im.paste(content, (x0, y0), content)
    if border:
        d.rounded_rectangle((x0, y0, x1, y1), radius=radius, outline=border, width=2)
    if tag:
        label(d, (x0 + x1) * 0.5, y0 - 22, tag, 32, max(160, w + 40), MINT, "mm")


def mesh_pair_angles(teeth_driver: int, teeth_driven: int, driver_rad: float) -> tuple[float, float]:
    """外啮合双齿轮严格节圆无滑移约束：z1 * a1 + z2 * (a2 - pi) = pi（转向相反、齿相位咬合）。"""
    driven_rad = pi + (pi - teeth_driver * driver_rad) / max(1, teeth_driven)
    return driver_rad, driven_rad


def meshed_gear(
    im: Image.Image,
    d: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    pitch_r: float,
    teeth: int,
    angle_rad: float,
    brass: bool = False,
    rim: str = MINT,
    spokes: int = 5,
):
    """带金属拉丝立体高光的二维外啮合齿轮（替代扁平圆圈示意）。"""
    z = max(8, int(teeth))
    mod = pitch_r / z
    add = min(14.0, max(5.0, mod * 2.1))
    ded = min(14.0, max(5.0, mod * 2.3))
    r_out = pitch_r + add
    r_root = max(12.0, pitch_r - ded)
    sz = round((r_out + 8) * 2)
    ox, oy = round(cx - sz / 2), round(cy - sz / 2)
    c = sz / 2.0

    # 齿廓遮罩
    gmask = Image.new("L", (sz, sz), 0)
    gd = ImageDraw.Draw(gmask)
    pts = []
    step = 2.0 * pi / z
    for k in range(z):
        a0 = angle_rad + k * step
        for da, rr in (
            (-0.36 * step, r_root),
            (-0.20 * step, r_out),
            (0.20 * step, r_out),
            (0.36 * step, r_root),
        ):
            pts.append((c + rr * cos(a0 + da), c + rr * sin(a0 + da)))
    gd.polygon(pts, fill=255)

    # 减重辐条孔
    r_web_out = r_root * 0.76
    r_web_in = r_root * 0.34
    if r_web_out - r_web_in > 12 and spokes >= 3:
        sp_step = 2.0 * pi / spokes
        for k in range(spokes):
            sa = angle_rad + k * sp_step
            w_pts = []
            for frac in (0.18, 0.82):
                aa = sa + frac * sp_step
                w_pts.append((c + r_web_out * cos(aa), c + r_web_out * sin(aa)))
            for frac in (0.82, 0.18):
                aa = sa + frac * sp_step
                w_pts.append((c + r_web_in * cos(aa), c + r_web_in * sin(aa)))
            gd.polygon(w_pts, fill=0)
    gd.ellipse((c - r_root * 0.16, c - r_root * 0.16, c + r_root * 0.16, c + r_root * 0.16), fill=0)

    tex = studio.metal(sz, sz, brass=brass)
    im.paste(tex, (ox, oy), gmask)
    d.polygon([(ox + px, oy + py) for px, py in pts], outline=rim, width=2)
    d.ellipse((cx - pitch_r, cy - pitch_r, cx + pitch_r, cy + pitch_r), outline=SOFT, width=1)
    hr = r_root * 0.28
    d.ellipse((cx - hr, cy - hr, cx + hr, cy + hr), outline=WHITE, width=2)


def rack_bar(
    im: Image.Image,
    d: ImageDraw.ImageDraw,
    cx_pinion: float,
    y_pitch: float,
    pitch_r: float,
    teeth_pinion: int,
    driver_rad: float,
    width: float = 460.0,
    height: float = 34.0,
    brass: bool = True,
    rim: str = GOLD,
) -> float:
    """与小齿轮节圆严格同步横移的立体金属齿条（横移量 dx = -pitch_r * driver_rad）。返回当前齿条中心 x。"""
    dx = -pitch_r * driver_rad
    tooth_p = 2.0 * pi * pitch_r / max(8, teeth_pinion)
    tooth_h = min(13.0, max(5.0, pitch_r / max(8, teeth_pinion) * 2.1))
    rx_center = cx_pinion + dx
    x0, x1 = rx_center - width * 0.5, rx_center + width * 0.5
    y_body0 = y_pitch + tooth_h
    studio.rod(im, rx_center, y_body0, round(width), round(height), brass=brass, rounding=6)
    # 齿条啮合齿（相位对准小齿轮底部接触点 pi/2）
    k_min = int((x0 - cx_pinion) / tooth_p) - 1
    k_max = int((x1 - cx_pinion) / tooth_p) + 1
    phase_x = (dx % tooth_p)
    for k in range(k_min, k_max + 1):
        tx = cx_pinion + k * tooth_p + phase_x
        if x0 + 10 <= tx <= x1 - 10:
            t_pts = [
                (tx - tooth_p * 0.34, y_body0 + 1),
                (tx - tooth_p * 0.18, y_pitch - tooth_h * 0.85),
                (tx + tooth_p * 0.18, y_pitch - tooth_h * 0.85),
                (tx + tooth_p * 0.34, y_body0 + 1),
            ]
            d.polygon(t_pts, fill="#D8A25E" if brass else "#AEBEC7", outline=rim, width=2)
    return rx_center


def hydraulic_chamber(
    im: Image.Image,
    d: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    piston_ratio: float,
    upper_press: float = 0.5,
    lower_press: float = 0.5,
    rod_dir: str = "down",
    rod_len: float = 170.0,
) -> tuple[float, float]:
    """液位体积守恒的立体金属液压缸/阻尼缸：金属外壁 + 上下压差油腔 + 活塞杆。返回活塞杆末端坐标。"""
    x0, y0, x1, y1 = [round(v) for v in box]
    w, h = x1 - x0, y1 - y0
    cx = (x0 + x1) * 0.5
    wall = max(8, round(w * 0.09))
    studio.rod(im, cx, y0, w, h, brass=False, rounding=14)

    ix0, iy0, ix1, iy1 = x0 + wall, y0 + wall, x1 - wall, y1 - wall
    p_h = max(16, round(h * 0.08))
    usable = max(20, (iy1 - iy0) - p_h)
    py = iy0 + p_h * 0.5 + clamp(piston_ratio) * usable

    def chamber_col(p: float) -> tuple[int, int, int]:
        t = clamp(p)
        # 低压深青 (#0B2938) -> 高压暖琥珀/亮青 (#1E6C78 / #D98A3C)
        return (
            round(11 + 206 * t),
            round(41 + 97 * t),
            round(56 + 16 * (1.0 - t)),
        )

    d.rectangle((ix0, iy0, ix1, round(py - p_h * 0.5)), fill=chamber_col(upper_press))
    d.rectangle((ix0, round(py + p_h * 0.5), ix1, iy1), fill=chamber_col(lower_press))

    rod_w = max(12, round(w * 0.18))
    if rod_dir == "down":
        tip_y = py + p_h * 0.5 + rod_len
        studio.rod(im, cx, py + p_h * 0.5 - 2, rod_w, round(rod_len + 4), brass=False, rounding=3)
    else:
        tip_y = py - p_h * 0.5 - rod_len
        studio.rod(im, cx, tip_y, rod_w, round(rod_len + 4), brass=False, rounding=3)

    studio.rod(im, cx, py - p_h * 0.5, ix1 - ix0, p_h, brass=True, rounding=5)
    return (cx, tip_y)


def spring_coil(
    d: ImageDraw.ImageDraw,
    cx: float,
    y_top: float,
    y_bot: float,
    width: float = 68.0,
    coils: int = 6,
    color: str = "#C7DAE5",
    thickness: int = 6,
):
    """随悬架行程自然压缩/伸展的二维螺旋弹簧（圈数恒定、螺距随行程变化，不拉伸线径）。"""
    span = max(24.0, y_bot - y_top)
    n_c = max(3, int(coils))
    pts = [(cx, y_top), (cx - width * 0.5, y_top + span * 0.04)]
    usable = span * 0.92
    for k in range(n_c * 2):
        yy = y_top + span * 0.04 + usable * ((k + 0.5) / (n_c * 2))
        xx = cx + (width * 0.5 if k % 2 == 0 else -width * 0.5)
        pts.append((xx, yy))
    pts.extend([(cx + width * 0.5, y_bot - span * 0.04), (cx, y_bot)])
    d.line(pts, fill="#081620", width=thickness + 4, joint="curve")
    d.line(pts, fill=color, width=thickness, joint="curve")


def inplace_delta(
    d: ImageDraw.ImageDraw,
    x: float,
    y: float,
    v_from: float,
    v_to: float,
    unit: str,
    progress: float,
    color_from: str = MINT,
    color_to: str = GOLD,
    size: int = 68,
    max_width: int = 380,
    anchor: str = "mm",
    decimals: int = 0,
):
    """同位置无框数值跳变（如 206 L -> 145 L），避免多圆角框并排堆砌。"""
    t = smooth(progress)
    val = v_from + (v_to - v_from) * t
    col = color_to if t >= 0.5 else color_from
    fmt = f"{val:.{decimals}f}" if decimals > 0 else f"{round(val)}"
    txt = f"{fmt} {unit}".strip()
    label(d, x, y, txt, size, max_width, col, anchor, num=True)


SAFE_X = 64


def callout(
    im: Image.Image,
    ax: float,
    ay: float,
    tx: float,
    ty: float,
    title_s: str,
    sub_s: str = "",
    col: str = GOLD,
    align: str | None = None,
    progress: float = 1.0,
    face_w: int = 300,
):
    """安全边距自锁的四段生长无框工程引出线（吸收自 035 fxkit.callout）：
    圆环锚点锁定 -> 斜向引线生长 -> 水平基线展开 -> 主副双层字微上浮；
    文字外缘自动锁死在左右 SAFE_X=64 安全线内，指任何角落均绝不出画。
    """
    p = clamp(progress)
    if p <= 0.01:
        return
    left = (align == "left") if align in ("left", "right") else (tx < 540)
    edge = SAFE_X if left else 1080 - SAFE_X
    inner = edge + face_w if left else edge - face_w
    c = ImageColor.getrgb(col) if isinstance(col, str) else tuple(int(v) for v in col[:3])

    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)

    u0 = 1.0 - (1.0 - clamp(p / 0.25)) ** 3
    od.ellipse((ax - 10, ay - 10, ax + 10, ay + 10), outline=(*c, int(145 * u0)), width=2)
    od.ellipse((ax - 4, ay - 4, ax + 4, ay + 4), fill=(*c, int(250 * u0)))

    u1 = 1.0 - (1.0 - clamp((p - 0.08) / 0.42)) ** 3
    if u1 > 0:
        od.line([(ax, ay), (ax + (inner - ax) * u1, ay + (ty - ay) * u1)], fill=(*c, 220), width=2)

    u2 = 1.0 - (1.0 - clamp((p - 0.40) / 0.30)) ** 3
    if u2 > 0:
        od.line([(inner, ty), (inner + (edge - inner) * u2, ty)], fill=(*c, 215), width=2)

    u3 = 1.0 - (1.0 - clamp((p - 0.52) / 0.48)) ** 3
    if u3 > 0.02:
        anc_t, anc_s = ("lb", "lt") if left else ("rb", "rt")
        dy = round((1.0 - u3) * 10)
        c_title = (*c, int(252 * u3))
        w_rgb = ImageColor.getrgb(WHITE)
        c_sub = (*w_rgb, int(228 * u3))
        sh_fill = (2, 10, 16, int(185 * u3))
        draw_mixed(od, edge, round(ty - 10 + dy), title_s, 26, face_w, color=c_title, anchor=anc_t, floor=18, stroke_fill=sh_fill, stroke_width=2)
        if sub_s:
            draw_mixed(od, edge, round(ty + 10 + dy), sub_s, 20, face_w, color=c_sub, anchor=anc_s, floor=15, stroke_fill=sh_fill, stroke_width=2)
    im.paste(ov, (0, 0), ov)


def calibrate_side_wheels(
    src_png: str | Path,
    out_clean_png: str | Path | None = None,
    out_wheel_png: str | Path | None = None,
    debug_jpg: str | Path | None = None,
) -> dict:
    """正侧透明车图高精度轮心校准与远侧胎边剥离（吸收自 035 轮辋质心算法）：
    1. 以左右轮区亮银轮辋像素（lum > 128）迭代几何质心定位精确轮心 (hx, hy)，不受远侧车轮微露黑弧干扰；
    2. 测量轮心正下方胎底接地点推算精确轮胎外半径 r_out，并自动剥离车身底槛以下超出 r_out 的远侧轮胎残影；
    3. 可选导出 360° 上下对称胎壁且隐藏辐条后方静止卡钳的独立整轮 wheel.png 及红蓝双圈校验图 debug_jpg；
    4. 返回 036 plan.json 直接可用的归一化 wheels=[[wx0, wy0, wr], [wx1, wy1, wr]]。
    """
    side_im = Image.open(src_png).convert("RGBA")
    arr = np.array(side_im)
    h, w, _ = arr.shape
    rgb = arr[:, :, :3].astype(np.float32)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    alpha = arr[:, :, 3]

    nz_y, nz_x = np.where(alpha > 128)
    if not len(nz_y):
        raise ValueError("正侧车图透明通道为空")
    yb_all = int(nz_y.max())

    hubs, rim_radii, tire_radii = [], [], []
    for lo, hi in ((0, w // 2), (w // 2, w)):
        # 初值：底部接地弦中点
        contact_cols = np.where(alpha[max(0, yb_all - 8):yb_all + 1, lo:hi].any(axis=0))[0]
        gx0 = float(lo + (contact_cols.min() + contact_cols.max()) * 0.5) if len(contact_cols) else float((lo + hi) * 0.5)
        r_est = max(24.0, w * 0.075)
        gy0 = float(yb_all - r_est)

        x0 = max(0, int(round(gx0 - r_est * 1.45)))
        x1 = min(w, int(round(gx0 + r_est * 1.45)))
        y0 = max(0, int(round(gy0 - r_est * 1.35)))
        y1 = min(h, yb_all + 2)
        sub_lum = lum[y0:y1, x0:x1]
        sub_a = alpha[y0:y1, x0:x1] > 128
        yy, xx = np.ogrid[:(y1 - y0), :(x1 - x0)]
        gx, gy = gx0 - x0, gy0 - y0
        disk_r = r_est * 0.78
        for _ in range(6):
            in_disk = ((xx - gx) ** 2 + (yy - gy) ** 2) <= (disk_r ** 2)
            silver = in_disk & sub_a & (sub_lum > 128)
            if silver.sum() < 25:
                silver = in_disk & sub_a & (sub_lum > np.percentile(sub_lum[sub_a], 65) if sub_a.any() else 80)
            if silver.sum() >= 10:
                ys_s, xs_s = np.where(silver)
                gx, gy = float(np.mean(xs_s)), float(np.mean(ys_s))
        cx, cy = x0 + gx, y0 + gy

        in_disk = ((xx - gx) ** 2 + (yy - gy) ** 2) <= ((r_est * 0.85) ** 2)
        silver = in_disk & sub_a & (sub_lum > 128)
        if silver.sum() >= 10:
            ys_s, xs_s = np.where(silver)
            r_rim = float(np.percentile(np.sqrt((xs_s - gx) ** 2 + (ys_s - gy) ** 2), 98.5))
        else:
            r_rim = r_est * 0.72

        x_ci = int(round(cx))
        bot_ys = []
        for dx_c in range(-8, 9):
            xc_i = max(0, min(w - 1, x_ci + dx_c))
            ca = np.where(alpha[:, xc_i] > 128)[0]
            if len(ca):
                bot_ys.append(int(ca.max()))
        y_bot = float(np.median(bot_ys)) if bot_ys else float(yb_all)
        r_tire = max(r_rim + 6.0, y_bot - cy)
        hubs.append((int(round(cx)), int(round(cy))))
        rim_radii.append(r_rim)
        tire_radii.append(r_tire)

    r_out = int(round(float(np.mean(tire_radii))))
    r_rim_avg = float(np.mean(rim_radii))

    # 剥离车身底槛以下超出 r_out 的远侧轮胎微露黑弧
    mid_lo = min(hubs[0][0], hubs[1][0]) + r_out + 12
    mid_hi = max(hubs[0][0], hubs[1][0]) - r_out - 12
    if mid_hi > mid_lo + 20:
        sill_ys = np.where(alpha[:, mid_lo:mid_hi] > 128)[0]
        sill_bot = int(np.percentile(sill_ys, 99)) if len(sill_ys) else int(min(hubs[0][1], hubs[1][1]) + 8)
    else:
        sill_bot = int(min(hubs[0][1], hubs[1][1]) + 8)

    yy_all, xx_all = np.ogrid[:h, :w]
    d_min = np.minimum(
        np.sqrt((xx_all - hubs[0][0]) ** 2 + (yy_all - hubs[0][1]) ** 2),
        np.sqrt((xx_all - hubs[1][0]) ** 2 + (yy_all - hubs[1][1]) ** 2),
    )
    far_peek = (yy_all > sill_bot + 3) & (d_min > r_out + 1.0) & (d_min < r_out + 42.0) & (lum < 88)
    cleaned_pixels = int(far_peek.sum())
    if cleaned_pixels > 0:
        arr[:, :, 3] = np.where(far_peek, 0, alpha).astype(np.uint8)
    clean_im = Image.fromarray(arr, "RGBA")
    if out_clean_png:
        clean_im.save(out_clean_png)

    if out_wheel_png:
        wx, wy = hubs[1]
        R = r_out
        pad_b = max(0, (wy + R + 4) - h)
        pad_im = Image.new("RGBA", (w, h + pad_b), (0, 0, 0, 0)) if pad_b > 0 else clean_im
        if pad_b > 0:
            pad_im.paste(clean_im, (0, 0))
        crop = pad_im.crop((max(0, wx - R), max(0, wy - R), min(w, wx + R), min(pad_im.height, wy + R))).resize((2 * R, 2 * R), Image.Resampling.LANCZOS)
        carr = np.array(crop, dtype=np.float32)
        yc, xc = np.ogrid[:2 * R, :2 * R]
        dx_w, dy_w = xc - R + 0.5, yc - R + 0.5
        rr = np.sqrt(dx_w * dx_w + dy_w * dy_w)
        empty_rub = (rr > r_rim_avg + 1.5) & (rr <= R) & (carr[:, :, 3] < 180)
        if np.any(empty_rub):
            carr[:, :, 0] = np.where(empty_rub, 26.0, carr[:, :, 0])
            carr[:, :, 1] = np.where(empty_rub, 30.0, carr[:, :, 1])
            carr[:, :, 2] = np.where(empty_rub, 34.0, carr[:, :, 2])
        rub_up = (rr > r_rim_avg + 2.0) & (rr <= R) & (dy_w < 0)
        if np.any(rub_up):
            mir_y = np.clip((2 * R - 1) - yc, 0, 2 * R - 1)
            w_m = np.clip(-dy_w / 14.0, 0.0, 1.0)[:, :, None]
            carr[:, :, :3] = np.where(rub_up[:, :, None], carr[:, :, :3] * (1.0 - w_m) + carr[mir_y, xc, :3] * w_m, carr[:, :, :3])
        clum = 0.299 * carr[:, :, 0] + 0.587 * carr[:, :, 1] + 0.114 * carr[:, :, 2]
        gap = (rr > R * 0.21) & (rr < r_rim_avg - 3.0) & (clum < 112)
        carr[:, :, :3] = np.where(gap[:, :, None], carr[:, :, :3] * 0.26 + np.array([8.0, 10.0, 13.0])[None, None, :], carr[:, :, :3])
        m_wh = Image.new("L", (2 * R, 2 * R), 0)
        ImageDraw.Draw(m_wh).ellipse((1, 1, 2 * R - 1, 2 * R - 1), fill=255)
        m_wh = m_wh.filter(ImageFilter.GaussianBlur(0.8))
        w_rgba = np.zeros((2 * R, 2 * R, 4), dtype=np.uint8)
        w_rgba[:, :, :3] = np.clip(carr[:, :, :3], 0, 255).astype(np.uint8)
        w_rgba[:, :, 3] = np.array(m_wh)
        Image.fromarray(w_rgba, "RGBA").save(out_wheel_png)

    if debug_jpg:
        dbg = clean_im.copy()
        dd = ImageDraw.Draw(dbg)
        r_in = int(round(r_rim_avg))
        for hx, hy in hubs:
            dd.ellipse((hx - r_out, hy - r_out, hx + r_out, hy + r_out), outline=(255, 0, 80, 255), width=3)
            dd.ellipse((hx - r_in, hy - r_in, hx + r_in, hy + r_in), outline=(0, 220, 255, 255), width=2)
            dd.line([(hx - 12, hy), (hx + 12, hy)], fill=(255, 0, 80, 255), width=3)
            dd.line([(hx, hy - 12), (hx, hy + 12)], fill=(255, 0, 80, 255), width=3)
        Image.alpha_composite(Image.new("RGBA", dbg.size, (36, 42, 48, 255)), dbg).convert("RGB").save(debug_jpg, quality=93)

    wheels_norm = [
        [round(hubs[0][0] / w, 4), round(hubs[0][1] / h, 4), round(r_out / w, 4)],
        [round(hubs[1][0] / w, 4), round(hubs[1][1] / h, 4), round(r_out / w, 4)],
    ]
    return {
        "hubs_px": hubs,
        "r_out_px": r_out,
        "r_rim_px": round(r_rim_avg, 2),
        "far_tire_pixels_stripped": cleaned_pixels,
        "wheels": wheels_norm,
    }
