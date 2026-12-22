"""2D & 3D 通用运动与速度核心模块（2d-car-explain 与 3d-car-explain 唯一单一真相源）。

统一管理：
1. 汽车行驶速度与车轮转速换算（默认 6.6 圈/秒，杜绝 0 速不动轮或 1 圈/秒龟速爬行）；
2. 机械运动节拍常量（活塞往复、齿轮角速度、油液/电流脉冲速度、离合/阀门落锁时长）；
3. 3D 透明序列零掉帧采样器（强制 1:1 原生 24fps 播放/循环或子帧平滑插值，严禁把 36 帧拉长到 360 帧导致 2~6fps 卡顿掉帧）；
4. 成片时长与发布文案硬限校验（< 180s、标题 8–16 字符、发布文案 ≤ 55 字符含标点）。
"""
from __future__ import annotations

import math
from functools import lru_cache
from pathlib import Path
from typing import Iterable

from PIL import Image

FPS = 24

# 统一车辆行驶转速档位（单位：圈/秒 rps）
WHEEL_RPS = {
    "slow": 2.4,      # 仅限泊车、挪车、低速越野爬行
    "city": 5.4,      # 城市主干道 / 雨夜湿滑稳行
    "cruise": 6.6,    # 默认常规快速跟拍（约 0.15s 一圈）
    "highway": 8.0,   # 高速巡航 / 超车 / 爆胎高速演示
}

# 统一 2D & 3D 机械运动速度参数（告别拖沓慢动作）
MECH_SPEED = {
    "piston_hz": 2.2,         # 活塞往复频率（次/秒）
    "gear_dps": 168.0,        # 齿轮基准角速度（度/秒）
    "flow_px_s": 220.0,       # 液压油路 / 电流脉冲流动速度（px/s）
    "clutch_snap_s": 0.28,    # 离合压紧 / 爪齿落锁动作耗时（秒）
    "valve_snap_s": 0.22,     # 电磁阀 / 油路切换耗时（秒）
    "metric_ramp_s": 0.52,    # 仪表 / 读数攀升耗时（秒）
}


def vehicle_cruise_speed(r_px: float, mode: str = "cruise", facing: str = "right") -> float:
    """按车轮屏幕半径 r_px（像素）和速度档位计算统一的行驶速度（px/s）。"""
    rps = float(WHEEL_RPS.get(mode, WHEEL_RPS["cruise"]))
    sign = -1.0 if facing == "left" else 1.0
    return sign * round(rps * 2.0 * math.pi * max(8.0, float(r_px)))


def wheel_blur_deg(speed_px_s: float, r_px: float, fps: int = FPS) -> float:
    """按当前线速度与轮径计算单向顺时针径向动模糊角度（度），消除高速频闪倒转。"""
    step_deg = abs(math.degrees((abs(float(speed_px_s)) / max(1, fps)) / max(8.0, float(r_px))))
    return min(26.0, max(0.0, step_deg * 0.26))


@lru_cache(maxsize=32)
def _sorted_seq_files(seq_dir_str: str) -> tuple[Path, ...]:
    p = Path(seq_dir_str)
    files = sorted(p.glob("f_*.png"))
    if not files:
        files = sorted(p.glob("*.png"))
    return tuple(files)


@lru_cache(maxsize=256)
def _open_rgba_cached(path_str: str) -> Image.Image:
    return Image.open(path_str).convert("RGBA")


def sample_seq_frame(
    seq_dir: str | Path,
    frame_idx: float,
    mode: str = "loop",
    subframe_blend: bool = True,
) -> Image.Image:
    """零掉帧 3D 透明序列采样器。

    - mode="loop": 以原生 1:1 24fps 连续循环播放（如 `frame_idx = c.f`），绝不拉长静帧导致掉帧；
    - mode="pingpong": 以原生 1:1 24fps 往返循环；
    - mode="once": 单次播放并在末端停稳（要求序列帧数匹配场景时长，避免有效帧率 < 20fps）。
    """
    files = _sorted_seq_files(str(Path(seq_dir).resolve()))
    if not files:
        raise FileNotFoundError(f"3D 序列目录为空: {seq_dir}")
    n = len(files)
    if n == 1:
        return _open_rgba_cached(str(files[0])).copy()

    if mode == "loop":
        pos = float(frame_idx) % n
    elif mode == "pingpong":
        span = 2 * (n - 1)
        m = float(frame_idx) % span
        pos = m if m <= (n - 1) else (span - m)
    else:
        pos = max(0.0, min(float(n - 1), float(frame_idx)))

    i0 = int(math.floor(pos)) % n
    frac = pos - math.floor(pos)
    img0 = _open_rgba_cached(str(files[i0]))
    if not subframe_blend or frac < 0.04 or frac > 0.96:
        idx_near = (i0 + (1 if frac >= 0.5 else 0)) % n
        return _open_rgba_cached(str(files[idx_near])).copy()

    i1 = (i0 + 1) % n if mode == "loop" else min(n - 1, i0 + 1)
    img1 = _open_rgba_cached(str(files[i1]))
    return Image.blend(img0, img1, frac)


def check_seq_smoothness(baked_frames: int, scene_duration_sec: float, fps: int = FPS, min_eff_fps: float = 20.0) -> float:
    """检查单次播放的 3D 序列有效帧率；低于 20fps 立即告警，杜绝肉眼掉帧。"""
    eff_fps = float(baked_frames) / max(0.1, float(scene_duration_sec))
    if eff_fps < min_eff_fps:
        raise ValueError(
            f"3D 序列有效帧率过低（{eff_fps:.1f} fps < {min_eff_fps:.0f} fps）："
            f"仅有 {baked_frames} 帧却拉长到 {scene_duration_sec:.2f}s，请改用原生 1:1 循环或按实长烘焙！"
        )
    return eff_fps


def validate_delivery_limits(
    title: str,
    description: str,
    duration_sec: float | None = None,
    hashtags: Iterable[str] | None = None,
) -> list[str]:
    """统一校验 2D/3D 发布硬约束：标题 8–16 字符、发布文案 ≤ 55 字符含标点、全片 < 180 秒。"""
    errs: list[str] = []
    if not (8 <= len(title) <= 16):
        errs.append(f"标题长度 {len(title)} 字符，超出 8–16 字符硬限：{title}")
    if len(description) > 55:
        errs.append(f"发布文案长度 {len(description)} 字符，超过 55 字符（含标点）硬限：{description}")
    if duration_sec is not None and duration_sec > 180.0:
        errs.append(f"成片时长 {duration_sec:.1f}s 超过 3 分钟（180s）上限")
    if hashtags is not None:
        tags = list(hashtags)
        if len(tags) != 5:
            errs.append(f"话题数量为 {len(tags)} 个，需恰好 5 个")
        elif "#3Q" not in tags[1:3]:
            errs.append(f"#3Q 须放在第 2 或第 3 位，当前：{tags}")
    return errs
