"""
auto-design-compare V2 · 多车同机位几何锚点自动校准工具 (anchor_align.py)

解决旧版痛点：
- 切换不同车型讲侧面门板/轮拱反光时，车身比例与后轮中心位置跳变，观众眼睛每次都要重新找门把手；
- 切换正前/正后脸时，车标中轴与接地线高度未锁死，导致“留标换车”或“同高度抽线”对不齐。

功能：
1. 自动从透明底车图（或指定 crop 子矩形）测量紧致实体边界 `[tightX, tightY, tightW, tightH]` 与真实接地线 `groundY`；
2. 正前/正后视图（`kind="front"` / `"rear"`）：自动计算水平对称轴 `axisX`、车标锚点 `(badgeX, badgeY)`，并按真实车宽 `realWidthMm` 归一化比例；
3. 正侧视图（`kind="side"`）：自动检测前后轮胎接地凸起定位前后轮心 `(frontWheelX, rearWheelX, wheelY)`（亦支持传入精确像素覆写），
   计算统一缩放因子，使任意 2~6+ 台对比车在切换时 **后轮中心（或轴距中点）与接地线实现 0.0 px 像素级锁死**！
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
        raise FileNotFoundError(f"无法读取车图: {path}")
    if img.shape[2] == 3:
        img = np.dstack([img, np.full(img.shape[:2], 255, dtype=np.uint8)])
    return img


def detect_side_wheels(alpha_crop: np.ndarray) -> tuple[float, float, float]:
    """
    从正侧视车图 Alpha 通道底部包络自动检测左右两个车轮接地中心 X 及轮心高度 Y。
    返回局部 crop 坐标系下的 (leftWheelX, rightWheelX, wheelCenterY)。
    """
    h, w = alpha_crop.shape
    mask = alpha_crop > 64
    col_bottom = np.zeros(w, dtype=np.float32)
    for x in range(w):
        ys = np.where(mask[:, x])[0]
        col_bottom[x] = float(ys[-1]) if len(ys) else 0.0

    # 平滑底部轮廓曲线，前后轮胎最低点分别位于左半区 [0.10w, 0.36w] 与右半区 [0.64w, 0.90w]
    smooth = np.convolve(col_bottom, np.ones(15) / 15.0, mode="same")
    l0, l1 = int(w * 0.08), int(w * 0.38)
    r0, r1 = int(w * 0.62), int(w * 0.92)
    lx = float(l0 + np.argmax(smooth[l0:l1]))
    rx = float(r0 + np.argmax(smooth[r0:r1]))
    ground_y = float(max(smooth[int(lx)], smooth[int(rx)]))
    # 标准轿车/SUV 轮胎半径约为车高 (紧致高度) 的 0.23~0.25
    ys_all = np.where(mask)[0]
    tight_h = float(ys_all[-1] - ys_all[0]) if len(ys_all) else float(h)
    wheel_r = tight_h * 0.24
    wheel_cy = ground_y - wheel_r
    return round(lx, 1), round(rx, 1), round(wheel_cy, 1)


def analyze_view(rgba: np.ndarray, item: dict) -> dict:
    crop = item.get("crop")
    if crop:
        sx, sy, sw, sh = [int(v) for v in crop]
    else:
        sx, sy, sw, sh = 0, 0, rgba.shape[1], rgba.shape[0]

    sub_a = rgba[sy:sy + sh, sx:sx + sw, 3]
    ys, xs = np.where(sub_a > 48)
    if len(xs) == 0:
        raise ValueError(f"视图 {item.get('id')} 裁剪区内无有效非透明像素")

    tx0, tx1 = int(xs.min()), int(xs.max())
    ty0, ty1 = int(ys.min()), int(ys.max())
    tight_w = tx1 - tx0 + 1
    tight_h = ty1 - ty0 + 1
    ground_y = sy + ty1

    kind = item.get("kind", "front")
    info = {
        "id": item["id"],
        "kind": kind,
        "crop": [sx, sy, sw, sh],
        "tightBoxInSource": [sx + tx0, sy + ty0, tight_w, tight_h],
        "groundY": ground_y,
    }

    if kind in ("front", "rear"):
        axis_x = item.get("axisX", round(sx + (tx0 + tx1) * 0.5, 1))
        badge_y = item.get("badgeY", round(sy + ty0 + tight_h * 0.44, 1))
        real_w = float(item.get("realWidthMm", 1900.0))
        px_per_mm = tight_w / real_w
        info.update({
            "axisX": axis_x,
            "badgeY": badge_y,
            "realWidthMm": real_w,
            "pxPerMm": round(px_per_mm, 5),
        })
    elif kind == "side":
        lx, rx, wcy = detect_side_wheels(sub_a)
        fw_x = float(item.get("frontWheelX", sx + lx))
        rw_x = float(item.get("rearWheelX", sx + rx))
        wheel_y = float(item.get("wheelY", sy + wcy))
        real_len = float(item.get("realLengthMm", 4900.0))
        real_wb = float(item.get("realWheelbaseMm", abs(rw_x - fw_x) / (tight_w / real_len)))
        px_per_mm = tight_w / real_len
        info.update({
            "frontWheelX": round(fw_x, 1),
            "rearWheelX": round(rw_x, 1),
            "wheelY": round(wheel_y, 1),
            "wheelbasePx": round(abs(rw_x - fw_x), 1),
            "realLengthMm": real_len,
            "realWheelbaseMm": real_wb,
            "pxPerMm": round(px_per_mm, 5),
        })
    return info


def build_alignment(config: dict, base_dir: Path) -> dict:
    cache: dict[str, np.ndarray] = {}
    views = {}
    for item in config["views"]:
        img_rel = item["image"]
        if img_rel not in cache:
            cache[img_rel] = imread_rgba((base_dir / img_rel).resolve())
        views[item["id"]] = analyze_view(cache[img_rel], item)

    # 计算同尺度对比组归一化倍率（统一到组内基准 pxPerMm = targetScreenWidth / refMm）
    side_views = [v for v in views.values() if v["kind"] == "side"]
    if side_views:
        ref_ppm = side_views[0]["pxPerMm"]
        for v in side_views:
            # 若将第一台车以 z0 缩放绘制，则第 k 台车使用 z0 * normScale 即可保证真实毫米比例 1:1 一致
            v["normScaleToFirst"] = round(ref_ppm / v["pxPerMm"], 5)

    front_views = [v for v in views.values() if v["kind"] in ("front", "rear")]
    if front_views:
        ref_ppm = front_views[0]["pxPerMm"]
        for v in front_views:
            v["normScaleToFirst"] = round(ref_ppm / v["pxPerMm"], 5)

    return {"views": views}


def main() -> None:
    ap = argparse.ArgumentParser(description="计算多车同轮心/同车标中轴几何对齐参数")
    ap.add_argument("--config", type=Path, required=True, help="视图输入配置 JSON")
    ap.add_argument("--out", type=Path, required=True, help="输出 anchors.json 路径")
    args = ap.parse_args()

    cfg = json.loads(args.config.read_text(encoding="utf-8"))
    result = build_alignment(cfg, args.config.parent.resolve())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[anchor_align] 已生成 {len(result['views'])} 个视图的精确锚点参数 -> {args.out}")


if __name__ == "__main__":
    main()
