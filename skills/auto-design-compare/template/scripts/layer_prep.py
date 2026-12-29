"""
auto-design-compare V2 · 同机位受控光影分层预处理工具 (layer_prep.py)

支持两种输入模式：
1. 成对状态图模式（推荐，最高画质）：传入同机位 `dark`（熄灯灰棚图）+ `lit`（亮灯图）+ 可选 `clay`（素模图），
   自动做 ECC 亚像素对齐、差分提取独立灯具发光层、分割纯漆面受光蒙版。
2. 单张 RGBA 车图拆解模式（兼容已有单图/雪碧图）：从单张透明底车图自动拆出：
   - `<name>_dark.png`：熄灯压暗素车底图（压低烤死高光、熄灭灯芯白光、风挡压暗至 <24 亮度）
   - `<name>_clay.png`：1:1 像素对齐工业设计哑光灰白泥模层（保留曲面明暗与门缝，讲造型规律时先白模再扫光变真漆）
   - `<name>_mask.png`：纯车漆受光蒙版（Alpha=255 仅限真实车漆，自动剔除风挡/侧窗玻璃、黑灯腔、轮胎轮毂与门缝黑线）
   - `<name>_lamp.png`：独立灯具自发光透明层（可单独开关、渐进点亮或叠加过曝抢戏效果）

用法：
  python scripts/layer_prep.py --input public/assets/mhead.png --out-dir public/assets/layers --prefix mhead --lamp-boxes "0,180,1132,310;0,850,1132,190"
  python scripts/layer_prep.py --manifest src/layer_jobs.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import cv2
import numpy as np


def imread_rgba(path: Path) -> np.ndarray:
    raw = np.fromfile(str(path), dtype=np.uint8)
    img = cv2.imdecode(raw, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(f"无法读取图像: {path}")
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGRA)
    elif img.shape[2] == 3:
        a = np.full(img.shape[:2], 255, dtype=np.uint8)
        img = np.dstack([img, a])
    return img


def imwrite_png(path: Path, img: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise RuntimeError(f"PNG 编码失败: {path}")
    buf.tofile(str(path))


def align_paired_rgba(ref_rgba: np.ndarray, mov_rgba: np.ndarray) -> np.ndarray:
    """亚像素级对齐成对生成的亮灯图/素模图，消除 AI 图生图微弱位移。"""
    if ref_rgba.shape[:2] != mov_rgba.shape[:2]:
        mov_rgba = cv2.resize(mov_rgba, (ref_rgba.shape[1], ref_rgba.shape[0]), interpolation=cv2.INTER_LANCZOS4)
    g1 = cv2.cvtColor(ref_rgba[:, :, :3], cv2.COLOR_BGR2GRAY)
    g2 = cv2.cvtColor(mov_rgba[:, :, :3], cv2.COLOR_BGR2GRAY)
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 60, 1e-4)
        cv2.findTransformECC(g1, g2, warp, cv2.MOTION_EUCLIDEAN, criteria)
        aligned = cv2.warpAffine(
            mov_rgba,
            warp,
            (ref_rgba.shape[1], ref_rgba.shape[0]),
            flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(0, 0, 0, 0),
        )
        return aligned
    except cv2.error:
        return mov_rgba


def compute_paint_mask(rgba: np.ndarray, exclude_boxes: list[tuple[int, int, int, int]] | None = None) -> np.ndarray:
    """
    分割纯车漆受光蒙版（排除风挡/侧窗、黑灯腔、LED亮芯、轮胎轮毂及钣金接缝黑线）。
    输出 4 通道 RGBA PNG（RGB=255，Alpha=车漆受光权重 0..255）。
    """
    bgr = rgba[:, :, :3]
    alpha = rgba[:, :, 3]
    body = alpha > 32
    if not np.any(body):
        out = np.zeros_like(rgba)
        out[:, :, :3] = 255
        return out

    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[:, :, 0].astype(np.float32), hsv[:, :, 1].astype(np.float32), hsv[:, :, 2].astype(np.float32)

    # 判断车身主色调是否具有明显彩度（如紫、红、酒红、蓝、黄、绿）
    valid_paint_sample = body & (v > 36) & (v < 232) & (s > 24)
    chromatic_ratio = float(np.sum(valid_paint_sample)) / max(1.0, float(np.sum(body)))

    if chromatic_ratio > 0.16:
        # 统计主车漆色相（环形直方图峰值）
        h_vals = h[valid_paint_sample].astype(np.int32)
        hist = np.bincount(h_vals, minlength=180)
        # 平滑环形直方图
        pad_hist = np.concatenate([hist[-8:], hist, hist[:8]])
        smooth_hist = np.convolve(pad_hist, np.ones(9) / 9.0, mode="valid")[:180]
        dom_h = float(np.argmax(smooth_hist))

        dh = np.abs(h - dom_h)
        dh = np.minimum(dh, 180.0 - dh)

        # 彩漆判定：色相接近主漆色 + 容忍高光区低彩度 + 非死黑灯腔/轮胎 + 非纯白灯珠过曝核
        hue_w = np.clip((34.0 - dh) / 14.0, 0.0, 1.0)
        sat_w = np.clip((s - 9.0) / 16.0, 0.0, 1.0)
        val_low_w = np.clip((v - 28.0) / 22.0, 0.0, 1.0)
        val_hi_w = np.clip((248.0 - v) / 14.0, 0.0, 1.0)  # 排除 LED 纯白发光芯
        paint_w = hue_w * sat_w * val_low_w * val_hi_w
    else:
        # 黑/白/银灰无彩度车漆：依靠平滑度 + 中高明度区间排除深暗玻璃窗带、轮胎孔洞与极亮灯芯
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        local_std = cv2.GaussianBlur((gray - cv2.GaussianBlur(gray, (9, 9), 0)) ** 2, (9, 9), 0) ** 0.5
        val_w = np.clip((v - 58.0) / 28.0, 0.0, 1.0) * np.clip((240.0 - v) / 16.0, 0.0, 1.0)
        smooth_w = np.clip((26.0 - local_std) / 14.0, 0.0, 1.0)
        paint_w = val_w * smooth_w

    paint_u8 = (paint_w * 255.0).astype(np.uint8)
    # 形态学闭运算填补机盖/车门宽幅高光引起的彩度下降空洞，开运算去掉散碎噪点
    k13 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
    k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    paint_u8 = cv2.morphologyEx(paint_u8, cv2.MORPH_CLOSE, k13)
    paint_u8 = cv2.morphologyEx(paint_u8, cv2.MORPH_OPEN, k5)

    # 提取真实钣金黑缝（门缝、机盖断缝、保险杠接缝），在蒙版上刻出自然断缝
    gray_u8 = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    k_seam = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    blackhat = cv2.morphologyEx(gray_u8, cv2.MORPH_BLACKHAT, k_seam).astype(np.float32)
    seam_cut = np.clip((blackhat - 16.0) / 28.0, 0.0, 0.92)

    final_w = (paint_u8.astype(np.float32) / 255.0) * (1.0 - seam_cut) * (alpha.astype(np.float32) / 255.0)

    if exclude_boxes:
        for (x, y, w, bh) in exclude_boxes:
            final_w[max(0, y):y + bh, max(0, x):x + w] *= 0.0

    # 柔和羽化边缘，防止扫光出现硬锯齿，但绝不外溢到车外
    final_u8 = cv2.GaussianBlur((final_w * 255.0).astype(np.uint8), (7, 7), 2.0)
    final_u8 = np.minimum(final_u8, alpha)

    mask_rgba = np.full_like(rgba, 255)
    mask_rgba[:, :, 3] = final_u8
    return mask_rgba


def extract_lamp_layer_single(
    rgba: np.ndarray,
    paint_mask_rgba: np.ndarray,
    lamp_boxes: list[tuple[int, int, int, int]] | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """
    单图模式下提取独立灯具自发光层，并同步生成“熄灯压暗且风挡控暗”的素车底图。
    返回: (dark_base_rgba, lamp_emit_rgba)
    """
    bgr = rgba[:, :, :3].astype(np.float32)
    alpha = rgba[:, :, 3]
    paint_a = paint_mask_rgba[:, :, 3].astype(np.float32) / 255.0

    hsv = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_BGR2HSV)
    s = hsv[:, :, 1].astype(np.float32)
    v = hsv[:, :, 2].astype(np.float32)
    b_ch, g_ch, r_ch = bgr[:, :, 0], bgr[:, :, 1], bgr[:, :, 2]

    # 限定灯区候选范围（若未传 lamp_boxes，则对全车非纯漆面高光与尾灯红光区检索）
    region_mask = np.zeros(alpha.shape, dtype=np.float32)
    if lamp_boxes:
        for (x, y, w, bh) in lamp_boxes:
            region_mask[max(0, y):y + bh, max(0, x):x + w] = 1.0
        region_mask = cv2.GaussianBlur(region_mask, (15, 15), 4.0)
    else:
        region_mask[:, :] = 1.0

    # 1) 白色/冰蓝前灯与日行灯发光芯 (高明度 + 低彩度 + 非主体彩漆)
    white_led = np.clip((v - 196.0) / 42.0, 0.0, 1.0) * np.clip((62.0 - s) / 38.0, 0.0, 1.0) * (1.0 - 0.82 * paint_a)
    # 2) 贯穿红尾灯发光芯 (红通道显著高于蓝绿 + 高明度)
    red_dom = r_ch - np.maximum(g_ch, b_ch)
    red_led = np.clip((red_dom - 68.0) / 55.0, 0.0, 1.0) * np.clip((r_ch - 168.0) / 52.0, 0.0, 1.0) * (1.0 - 0.55 * paint_a)

    emit_core = np.clip(np.maximum(white_led, red_led) * region_mask, 0.0, 1.0) * (alpha.astype(np.float32) / 255.0)
    # 生成柔和外辉光使独立灯层点亮时具有真实光学散射感
    emit_glow = cv2.GaussianBlur(emit_core, (25, 25), 7.5)
    emit_alpha = np.clip(emit_core * 0.95 + emit_glow * 0.55, 0.0, 1.0)

    lamp_rgba = np.zeros_like(rgba)
    # 保留原灯色倾向并提亮灯芯
    boost_bgr = np.clip(bgr * 1.18 + 26.0, 0.0, 255.0)
    lamp_rgba[:, :, :3] = boost_bgr.astype(np.uint8)
    lamp_rgba[:, :, 3] = (emit_alpha * 255.0).astype(np.uint8)

    # 构造熄灯暗调素车底图 (dark_base):
    # - 车漆区压暗烤死高光，把基础漆面明度控制在 ~38..105，留出充足的动态扫光动态范围
    # - 非车漆且非灯芯的暗部（风挡玻璃、黑灯腔、格栅）进步一压沉至 <24 影棚暗度（对齐原片风挡 ~23 亮度！）
    # - 原亮灯芯位置压回熏黑灯腔材质 (#141820)
    dark_bgr = bgr.copy()
    # 软膝高光压缩曲线
    luma = 0.114 * b_ch + 0.587 * g_ch + 0.299 * r_ch + 1e-4
    compressed_luma = np.where(luma > 95.0, 95.0 + (luma - 95.0) * 0.34, luma * 0.86)
    ratio = (compressed_luma / luma)[:, :, None]
    paint_dark = dark_bgr * ratio * 0.78

    # 风挡/玻璃/灯腔非漆面区压沉（先用宽高斯平滑融合权重，彻底杜绝漆面高光边界颗粒感）
    smooth_paint_a = cv2.GaussianBlur(paint_a, (19, 19), 6.0)
    non_paint_dark = dark_bgr * 0.44
    blended_dark = paint_dark * smooth_paint_a[:, :, None] + non_paint_dark * (1.0 - smooth_paint_a[:, :, None])

    # 熄灭灯芯白斑，还原深色灯腔内构细节
    housing_tint = np.array([28.0, 23.0, 20.0], dtype=np.float32)  # BGR 熏黑冷灰灯腔
    suppress = np.clip(emit_core * 1.15, 0.0, 0.93)[:, :, None]
    blended_dark = blended_dark * (1.0 - suppress) + (housing_tint + blended_dark * 0.12) * suppress

    dark_rgba = np.zeros_like(rgba)
    dark_rgba[:, :, :3] = np.clip(blended_dark, 0.0, 255.0).astype(np.uint8)
    dark_rgba[:, :, 3] = alpha
    return dark_rgba, lamp_rgba


def make_clay_pass(dark_rgba: np.ndarray, paint_mask_rgba: np.ndarray) -> np.ndarray:
    """
    生成 1:1 像素对齐的工业设计哑光泥模/素模图（复刻原片 00:44 / 01:26 先白模讲形体规则、后扫光变真漆）。
    车漆区呈细腻中灰雕塑感 (#868c95)，玻璃/轮胎呈深灰哑光件 (#343942)，门缝与折线清晰可辨。
    """
    bgr = dark_rgba[:, :, :3]
    alpha = dark_rgba[:, :, 3]
    paint_a = paint_mask_rgba[:, :, 3].astype(np.float32) / 255.0

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    # 柔和双边滤波呈细腻工业油泥雕塑质感，避免局部颗粒放大
    sculpt = cv2.bilateralFilter(gray, d=9, sigmaColor=24, sigmaSpace=14).astype(np.float32) / 255.0
    sculpt = np.clip((sculpt - 0.08) / 0.72, 0.0, 1.0)
    smooth_pa = cv2.GaussianBlur(paint_a, (15, 15), 4.5)

    # 油泥车漆区映射至 [80, 186] 冷暖中性雕塑灰，非车漆件（窗/轮/格栅）映射至 [28, 72] 哑光炭灰
    clay_body_val = 80.0 + (sculpt ** 0.88) * 106.0
    clay_trim_val = 28.0 + sculpt * 44.0
    val = clay_body_val * smooth_pa + clay_trim_val * (1.0 - smooth_pa)

    clay = np.zeros_like(dark_rgba)
    # 略带高级灰棚微冷调 (B+4, G+1, R-1)
    clay[:, :, 0] = np.clip(val * 1.03, 0, 255).astype(np.uint8)
    clay[:, :, 1] = np.clip(val * 1.00, 0, 255).astype(np.uint8)
    clay[:, :, 2] = np.clip(val * 0.98, 0, 255).astype(np.uint8)
    clay[:, :, 3] = alpha
    return clay


def make_silhouette(rgba: np.ndarray, bgr_color: tuple[int, int, int], fill_opacity: float = 0.86) -> np.ndarray:
    """生成干净的抗锯齿剪影层（用于原片 00:21 双车橙/青剪影同轮心叠合对比车顶与车尾轮廓）。"""
    alpha = rgba[:, :, 3].astype(np.float32)
    out = np.zeros_like(rgba)
    out[:, :, 0] = bgr_color[0]
    out[:, :, 1] = bgr_color[1]
    out[:, :, 2] = bgr_color[2]
    # 边缘微亮描边感 + 内部半透明体积填充
    edge = cv2.Canny(rgba[:, :, 3], 60, 160)
    edge_glow = cv2.GaussianBlur(edge.astype(np.float32), (5, 5), 1.4) / 255.0
    out[:, :, :3] = np.clip(out[:, :, :3].astype(np.float32) + edge_glow[:, :, None] * 55.0, 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(alpha * fill_opacity + edge_glow * 90.0, 0, 255).astype(np.uint8)
    return out


def process_single_or_paired(
    input_path: Path,
    out_dir: Path,
    prefix: str,
    lit_path: Path | None = None,
    clay_input_path: Path | None = None,
    lamp_boxes: list[tuple[int, int, int, int]] | None = None,
    exclude_paint_boxes: list[tuple[int, int, int, int]] | None = None,
    mask_only: bool = False,
) -> dict[str, str]:
    base_rgba = imread_rgba(input_path)
    paint_mask = compute_paint_mask(base_rgba, exclude_boxes=exclude_paint_boxes)
    imwrite_png(out_dir / f"{prefix}_mask.png", paint_mask)
    if mask_only:
        print(f"[layer_prep] {prefix}: mask-only 模式完成 -> {prefix}_mask.png ({base_rgba.shape[1]}x{base_rgba.shape[0]})")
        return {f"{prefix}_mask": f"{prefix}_mask.png"}

    if lit_path and lit_path.exists():
        # 成对状态图模式：input_path 为熄灯底图，lit_path 为亮灯图
        dark_rgba = base_rgba
        lit_rgba = align_paired_rgba(dark_rgba, imread_rgba(lit_path))
        diff = np.maximum(0.0, lit_rgba[:, :, :3].astype(np.float32) - dark_rgba[:, :, :3].astype(np.float32))
        amp = np.max(diff, axis=2)
        lamp_rgba = np.zeros_like(dark_rgba)
        lamp_rgba[:, :, :3] = np.clip(diff * 1.35, 0, 255).astype(np.uint8)
        lamp_rgba[:, :, 3] = np.clip(amp * 1.6, 0, 255).astype(np.uint8)
    else:
        dark_rgba, lamp_rgba = extract_lamp_layer_single(base_rgba, paint_mask, lamp_boxes=lamp_boxes)

    if clay_input_path and clay_input_path.exists():
        clay_rgba = align_paired_rgba(dark_rgba, imread_rgba(clay_input_path))
    else:
        clay_rgba = make_clay_pass(dark_rgba, paint_mask)

    sil_warm = make_silhouette(dark_rgba, (68, 146, 255))   # BGR 暖橙 (#ff9244)
    sil_cool = make_silhouette(dark_rgba, (255, 212, 76))   # BGR 冷青 (#4cd4ff)

    outputs = {
        f"{prefix}_dark": f"{prefix}_dark.png",
        f"{prefix}_clay": f"{prefix}_clay.png",
        f"{prefix}_mask": f"{prefix}_mask.png",
        f"{prefix}_lamp": f"{prefix}_lamp.png",
        f"{prefix}_sil_warm": f"{prefix}_sil_warm.png",
        f"{prefix}_sil_cool": f"{prefix}_sil_cool.png",
    }
    imwrite_png(out_dir / f"{prefix}_dark.png", dark_rgba)
    imwrite_png(out_dir / f"{prefix}_clay.png", clay_rgba)
    imwrite_png(out_dir / f"{prefix}_mask.png", paint_mask)
    imwrite_png(out_dir / f"{prefix}_lamp.png", lamp_rgba)
    imwrite_png(out_dir / f"{prefix}_sil_warm.png", sil_warm)
    imwrite_png(out_dir / f"{prefix}_sil_cool.png", sil_cool)

    # 计算光学诊断指标（验证风挡/非漆面暗度 vs 漆面动态区间）
    body_m = dark_rgba[:, :, 3] > 128
    paint_m = body_m & (paint_mask[:, :, 3] > 140)
    glass_m = body_m & (paint_mask[:, :, 3] < 30)
    gray_dark = cv2.cvtColor(dark_rgba[:, :, :3], cv2.COLOR_BGR2GRAY)
    p_mean = float(gray_dark[paint_m].mean()) if np.any(paint_m) else 0.0
    g_mean = float(gray_dark[glass_m].mean()) if np.any(glass_m) else 0.0
    print(
        f"[layer_prep] {prefix}: shape={base_rgba.shape[1]}x{base_rgba.shape[0]} | "
        f"dark_paint_mean={p_mean:.1f}, non_paint_glass_mean={g_mean:.1f}, "
        f"lamp_pixels={int(np.sum(lamp_rgba[:, :, 3] > 40))}"
    )
    return outputs


def parse_boxes(spec: str | None) -> list[tuple[int, int, int, int]] | None:
    if not spec:
        return None
    res = []
    for item in spec.split(";"):
        item = item.strip()
        if not item:
            continue
        vals = [int(v) for v in item.split(",")]
        if len(vals) == 4:
            res.append((vals[0], vals[1], vals[2], vals[3]))
    return res or None


def main() -> None:
    ap = argparse.ArgumentParser(description="生成同机位暗底/泥模/纯漆面蒙版/独立发光层/双色剪影")
    ap.add_argument("--input", type=Path, help="输入车图 RGBA PNG（或成对模式下的熄灯底图）")
    ap.add_argument("--lit", type=Path, default=None, help="可选：同机位亮灯图 PNG")
    ap.add_argument("--clay", type=Path, default=None, help="可选：同机位原生泥模图 PNG")
    ap.add_argument("--out-dir", type=Path, default=Path("public/assets/layers"), help="输出分层目录")
    ap.add_argument("--prefix", type=str, default="car", help="输出文件名前缀")
    ap.add_argument("--lamp-boxes", type=str, default=None, help="灯区矩形 x,y,w,h;x2,y2,w2,h2")
    ap.add_argument("--manifest", type=Path, default=None, help="批量处理配置 JSON")
    ap.add_argument("--mask-only", action="store_true", help="仅生成纯车漆防漏光蒙版 _mask.png 与剪影，不改动原车图明度与灯腔质感")
    args = ap.parse_args()

    if args.manifest:
        cfg = json.loads(args.manifest.read_text(encoding="utf-8"))
        base_dir = args.manifest.parent
        merged = {}
        for job in cfg.get("jobs", []):
            inp = (base_dir / job["input"]).resolve()
            out_d = (base_dir / job.get("outDir", "../public/assets/layers")).resolve()
            lit = (base_dir / job["lit"]).resolve() if job.get("lit") else None
            clay = (base_dir / job["clay"]).resolve() if job.get("clay") else None
            boxes = [tuple(b) for b in job["lampBoxes"]] if job.get("lampBoxes") else None
            ex_boxes = [tuple(b) for b in job["excludePaintBoxes"]] if job.get("excludePaintBoxes") else None
            res = process_single_or_paired(inp, out_d, job["prefix"], lit, clay, boxes, ex_boxes, bool(job.get("maskOnly", args.mask_only)))
            merged.update(res)
        if cfg.get("outputManifest"):
            out_m = (base_dir / cfg["outputManifest"]).resolve()
            out_m.write_text(json.dumps(merged, indent=2, ensure_ascii=False), encoding="utf-8")
    elif args.input:
        process_single_or_paired(
            args.input.resolve(),
            args.out_dir.resolve(),
            args.prefix,
            args.lit.resolve() if args.lit else None,
            args.clay.resolve() if args.clay else None,
            parse_boxes(args.lamp_boxes),
            mask_only=args.mask_only,
        )
    else:
        ap.error("请提供 --input 或 --manifest")


if __name__ == "__main__":
    main()
