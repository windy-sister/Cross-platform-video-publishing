import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1440  # Standard 3:4 Douyin/Bilibili vertical poster cover


def find_font():
    candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ]
    for p in candidates:
        if Path(p).exists():
            return p
    raise SystemExit("No bold CJK font found; pass --font explicitly.")


def draw_mixed(draw, x, y, text, font, fill, cjk_track=2, latin_track=0, gap_ratio=0.20, sw=0, sf=None):
    cur_x = float(x)
    prev_cjk = None
    for ch in text:
        is_cjk = "\u4e00" <= ch <= "\u9fff" or "\uff00" <= ch <= "\uffef"
        if prev_cjk is not None and prev_cjk != is_cjk and ch != " ":
            cur_x += font.size * gap_ratio
        if sw > 0 and sf is not None:
            draw.text((cur_x, y), ch, font=font, fill=fill, stroke_width=sw, stroke_fill=sf)
        else:
            draw.text((cur_x, y), ch, font=font, fill=fill)
        bb = draw.textbbox((0, 0), ch, font=font)
        cur_x += (bb[2] - bb[0]) + (cjk_track if is_cjk else latin_track)
        prev_cjk = is_cjk
    return cur_x - x


def measure_mixed(text, font, cjk_track=2, latin_track=0, gap_ratio=0.20):
    d = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    return draw_mixed(d, 0, 0, text, font, (255, 255, 255, 255), cjk_track, latin_track, gap_ratio)


def make_slanted_headline(font_path: str, tag_txt: str, line1: str, line2: str):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    tmp = Image.new("RGBA", (1300, 600), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)

    f_tag = ImageFont.truetype(font_path, 36)
    tw = measure_mixed(tag_txt, f_tag)
    px, py, pad_x, skew = 74, 48, 24, 18
    d.polygon(
        [(px + skew, py), (px + tw + pad_x * 2 + skew, py), (px + tw + pad_x * 2, py + 56), (px, py + 56)],
        fill=(184, 201, 117, 255),
    )
    draw_mixed(d, px + pad_x + 5, py + 4, tag_txt, f_tag, (8, 16, 36, 255))

    f1 = ImageFont.truetype(font_path, 112)
    draw_mixed(d, 74 + 7, 130 + 9, line1, f1, (4, 10, 24, 225))
    draw_mixed(d, 74 - 3, 130 + 2, line1, f1, (111, 163, 176, 150))
    draw_mixed(d, 74, 130, line1, f1, (255, 255, 255, 255), sw=2, sf=(8, 18, 42, 220))

    f2 = ImageFont.truetype(font_path, 122)
    glow = Image.new("RGBA", tmp.size, (0, 0, 0, 0))
    draw_mixed(ImageDraw.Draw(glow), 72, 258, line2, f2, (184, 201, 117, 195))
    tmp = Image.alpha_composite(tmp, glow.filter(ImageFilter.GaussianBlur(14)))
    d = ImageDraw.Draw(tmp)
    draw_mixed(d, 72 + 8, 258 + 10, line2, f2, (4, 10, 24, 235))
    draw_mixed(d, 72, 258, line2, f2, (184, 201, 117, 255), sw=3, sf=(10, 22, 46, 235))

    d.polygon([(74, 408), (764, 408), (746, 418), (58, 418)], fill=(111, 163, 176, 235))
    rot = tmp.rotate(-5.0, resample=Image.BICUBIC, expand=True)
    layer.alpha_composite(rot, (-18, 86))
    return layer


def main():
    parser = argparse.ArgumentParser(description="Generate a 3:4 (1080x1440) Daxigua-style navy/lime cover poster.")
    parser.add_argument("--car", required=True, help="Hero car image path (dark-studio JPG/PNG)")
    parser.add_argument("--tag", required=True, help="Top lime skew pill text (e.g. '6万多月销 5万+ · 反超 Model Y')")
    parser.add_argument("--line1", required=True, help="Headline line 1 (white, 5-8 chars)")
    parser.add_argument("--line2", required=True, help="Headline line 2 (glowing lime, 5-8 chars)")
    parser.add_argument("--brand", default="3Q智能", help="Top-right brand label ('' to hide)")
    parser.add_argument("--logo", default=None, help="Optional square logo PNG placed left of brand text")
    parser.add_argument("--ai-label", default="画面为AI示意", help="Bottom-right disclaimer text ('' to hide)")
    parser.add_argument("--font", default=None, help="Path to bold CJK font")
    parser.add_argument("--out", default="publish/cover_3x4.jpg", help="Output cover path")
    args = parser.parse_args()

    font_path = args.font or find_font()
    bg = Image.new("RGBA", (W, H), (6, 12, 28, 255))

    raw_car = Image.open(args.car).convert("RGBA")
    rw, rh = raw_car.size
    crop_car = raw_car.crop((int(rw * 0.08), int(rh * 0.06), int(rw * 0.92), int(rh * 0.96)))
    cw = W
    ch = int(crop_car.height * cw / crop_car.width)
    crop_car = crop_car.resize((cw, ch), Image.LANCZOS)

    c_arr = np.array(crop_car)
    mask_y = np.ones((ch, 1), dtype=np.float32)
    fade_top, fade_bot = min(80, ch // 4), min(95, ch // 4)
    mask_y[:fade_top, 0] = np.linspace(0, 1, fade_top)
    mask_y[-fade_bot:, 0] = np.linspace(1, 0, fade_bot)
    c_arr[:, :, 3] = (c_arr[:, :, 3].astype(np.float32) * mask_y).astype(np.uint8)
    crop_car = Image.fromarray(c_arr, "RGBA")

    streaks = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(streaks)
    sd.line([(-60, 440), (1140, 620)], fill=(111, 163, 176, 165), width=12)
    sd.line([(-60, 520), (1140, 595)], fill=(184, 201, 117, 130), width=7)
    bg = Image.alpha_composite(bg, streaks.filter(ImageFilter.GaussianBlur(16)))
    bg = Image.alpha_composite(bg, streaks)

    car_y = max(460, H - ch - 40)
    bg.alpha_composite(crop_car, (0, car_y))
    bg = Image.alpha_composite(bg, make_slanted_headline(font_path, args.tag, args.line1, args.line2))

    d = ImageDraw.Draw(bg)
    if args.brand.strip():
        fb = ImageFont.truetype(font_path, 34)
        bw = measure_mixed(args.brand, fb)
        bx = W - 56 - bw
        by = 48
        if args.logo and Path(args.logo).exists():
            lg = Image.open(args.logo).convert("RGBA").resize((40, 40), Image.LANCZOS)
            bg.alpha_composite(lg, (int(bx - 52), by + 2))
        draw_mixed(d, bx, by, args.brand, fb, (255, 255, 255, 240))

    if args.ai_label.strip():
        fa = ImageFont.truetype(font_path, 22)
        aw = measure_mixed(args.ai_label, fa)
        draw_mixed(d, W - 48 - aw, H - 56, args.ai_label, fa, (255, 255, 255, 132))

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bg.convert("RGB").save(out_path, quality=95)
    print(f"Cover ready -> {out_path} ({W}x{H})")


if __name__ == "__main__":
    main()
