"""Read the required portrait and optional landscape cover for each work."""
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from threading import Lock

from PIL import Image

RATIOS = {"34": (3, 4), "43": (4, 3)}
TITLES = {"34": "3:4 竖封面", "43": "4:3 横封面"}
EXTENSIONS = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG"}
IMPORT_LOCK = Lock()


def inspect_bytes(data):
    try:
        with Image.open(BytesIO(data), formats=("JPEG", "PNG")) as im:
            if im.width * im.height > 40_000_000 or getattr(im, "is_animated", False):
                raise ValueError("请使用不超过 4000 万像素的静态图片")
            size = im.size
            fmt = im.format
            im.verify()
        with Image.open(BytesIO(data)) as im:
            if im.getexif().get(274) in (5, 6, 7, 8):
                size = size[::-1]
            im.load()
    except (OSError, SyntaxError, Image.DecompressionBombError, EOFError) as exc:
        raise ValueError("图片损坏或格式不支持，请使用 JPG 或 PNG") from exc
    width, height = size
    slot = next((k for k, (w, h) in RATIOS.items() if width * h == height * w), None)
    if not slot:
        raise ValueError(f"实际尺寸 {width}×{height}，请使用 3:4 或 4:3")
    return slot, fmt, {"width": width, "height": height, "sha256": sha256(data).hexdigest()}


@lru_cache(maxsize=512)
def inspect_path(path, modified, size, inode):
    # 缓存只保留尺寸和摘要。替换文件后或正式提交前会重新读取。
    return inspect_bytes(path.read_bytes())


def scan_covers(files, *, fresh=False, importing=None):
    groups = {key: [] for key in RATIOS}
    problems = []
    required = {"34"}
    for path in sorted(files, key=lambda p: p.name):
        ext = path.suffix.lower()
        if ext not in (*EXTENSIONS, ".webp"):
            continue
        stem = path.stem.lower()
        vertical = re.search(r"(?<!\d)3[比x×：:_ -]4(?!\d)|1080[x×]1440|竖(?:版|图|屏|封面)", stem)
        horizontal = re.search(r"(?<!\d)4[比x×：:_ -]3(?!\d)|1440[x×]1080|横(?:版|图|屏|封面)", stem)
        if not (vertical or horizontal or "封面" in stem or "cover" in stem):
            continue
        if horizontal:
            required.add("43")
        try:
            stat = path.stat()
            if fresh:
                slot, fmt, meta = inspect_bytes(path.read_bytes())
            else:
                slot, fmt, meta = inspect_path(path, stat.st_mtime_ns, stat.st_size, stat.st_ino)
            required.add(slot)
            if EXTENSIONS.get(ext) != fmt:
                raise ValueError("请使用扩展名与图片格式一致的 JPG 或 PNG")
            if (vertical and slot != "34") or (horizontal and slot != "43"):
                raise ValueError(f"文件名与实际比例不符，实际为 {TITLES[slot]}")
            groups[slot].append((path, meta))
        except (OSError, ValueError) as exc:
            problems.append(f"{path.name} · {exc}")
    found = {}
    for key, items in groups.items():
        if items and key == importing:
            raise ValueError(f"{TITLES[key]} 已存在，请在素材目录中核对")
        if len(items) == 1:
            found[key] = items[0]
        elif items:
            problems.append(f"{TITLES[key]} 有多张，请只保留一张候选图（" +
                            "、".join(path.name for path, _ in items) + "）")
    missing = [title for key, title in TITLES.items() if key in required and key not in found]
    return found, problems, missing


def require_covers(files):
    found, problems, missing = scan_covers(files, fresh=True)
    if missing:
        raise ValueError("待补齐 " + "、".join(missing) + "。" + "；".join(problems))
    return found


def import_cover(folder: Path, key, data, *, overwrite=False):
    if key not in RATIOS:
        raise ValueError("请选择有效的封面比例")
    actual, fmt, meta = inspect_bytes(data)
    if key != actual:
        raise ValueError(f"需要 {TITLES[key]}，所选图片为 {meta['width']}×{meta['height']}")
    with IMPORT_LOCK:
        existing_files = [p for p in folder.iterdir() if p.is_file() and not p.is_symlink()]
        if not overwrite:
            scan_covers(existing_files, importing=key)
        suffix = ".jpg" if fmt == "JPEG" else ".png"
        target = folder / f"封面_{key[0]}比{key[1]}{suffix}"
        if not overwrite and target.exists():
            raise ValueError(f"已存在同名文件 {target.name}，请先在素材目录中核对")
        old_same_slot = []
        if overwrite:
            found, _, _ = scan_covers(existing_files, fresh=True)
            if key in found:
                old_same_slot.append(found[key][0])
            for p in existing_files:
                if p.stem.lower() == f"封面_{key[0]}比{key[1]}" and p not in old_same_slot:
                    old_same_slot.append(p)
        stream = NamedTemporaryFile(dir=folder, delete=False)
        tmp = Path(stream.name)
        try:
            with stream:
                stream.write(data)
            if overwrite:
                os.replace(tmp, target)
                for old_path in old_same_slot:
                    if old_path != target:
                        old_path.unlink(missing_ok=True)
                inspect_path.cache_clear()
            else:
                target.hardlink_to(tmp)
        finally:
            tmp.unlink(missing_ok=True)
        return target.name
